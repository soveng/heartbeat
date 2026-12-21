import { isDeepStrictEqual } from 'node:util';
import { link, mkdir, open, readdir, rename, unlink } from 'node:fs/promises';
import { basename, dirname, join, resolve } from 'node:path';
import {
  CurrentDatasetSchema,
  GITLAB_REPO_PREFIX,
  REQUEST_LIMITS,
  type CatalogCoverage,
  type Event,
} from '../src/types';
import { fetchRepoActivity, githubToken } from './github';
import { fetchGitLabActivity } from './gitlab';
import {
  repoActivityToEvents,
  withRepo,
  type RepoFetchLimits,
  type FetchedActivity,
  type Connection,
} from './events';
import { loadRepoConfig, type RepoGroupConfig } from './repoSources';
import { failureReason, RefreshError, requestBudget, StopRefresh } from './refreshError';

const WINDOW_DAYS = 90;
const FULL_PATH = resolve(import.meta.dir, '../public/data/events-v2.json');
const GITHUB_PATH = resolve(import.meta.dir, '../public/data/events.json');

type FetchDatasetOptions = {
  fetchActivity: (repo: string, limits: RepoFetchLimits) => Promise<FetchedActivity | null>;
  generatedAt: Date;
  signal?: AbortSignal;
};

type FetchHealth = {
  requested: number;
  successful: number;
  missing: number;
  failed: number;
  unattempted: number;
  ownersRequested: number;
  ownersResolved: number;
};

export class UnhealthyFetchError extends RefreshError {
  constructor(
    readonly health: FetchHealth,
    reason: string,
  ) {
    const { requested, successful, missing, failed, unattempted } = health;
    super(
      `Incomplete refresh (${successful}/${requested} successful, ${missing} missing, ${failed} failed, ${unattempted} unattempted). ${reason}`,
    );
  }
}

export function getToken(env: Record<string, string | undefined> = process.env): string {
  const token = githubToken(env);
  if (!token) throw new RefreshError('GITHUB_TOKEN (or GH_TOKEN) is required to run the fetcher.');
  return token;
}

function catalogCoverage(config: RepoGroupConfig): CatalogCoverage {
  const groupCounts = Object.fromEntries(
    [...Object.keys(config.groups), ...config.emptyGroups]
      .sort()
      .map((group) => [group, config.groups[group]?.length ?? 0]),
  );
  return {
    source: config.source,
    projectCount: config.projectCount,
    skippedLinkCount: config.skippedLinkCount,
    emptyGroups: config.emptyGroups,
    groupCounts,
  };
}

type Repository = {
  name: string;
  requests: string[];
  capped: Set<Connection>;
  events: Map<string, Event>;
};

function mergeActivity(
  repositories: Map<string, Repository>,
  request: string,
  activity: FetchedActivity,
) {
  const canonical = activity.repo.toLowerCase();
  const source: Repository = repositories.get(canonical) ?? {
    name: activity.repo,
    requests: [],
    capped: new Set(),
    events: new Map(),
  };
  const converted = repoActivityToEvents({ ...activity, repo: canonical });
  for (const event of converted) {
    const previous = source.events.get(event.id);
    if (previous && !isDeepStrictEqual(previous, event))
      throw new RefreshError('Conflicting records for one event');
    source.events.set(event.id, event);
  }
  source.requests.push(request);
  for (const key of activity.capped) source.capped.add(key);
  repositories.set(canonical, source);
}

async function collectActivity(config: RepoGroupConfig, options: FetchDatasetOptions) {
  const { signal } = options;
  const repositories = new Map<string, Repository>();
  const health: FetchHealth = {
    requested: config.repos.length,
    successful: 0,
    missing: 0,
    failed: 0,
    unattempted: config.repos.length,
    // Discovery rejects any unresolved owner before requesting activity.
    ownersRequested: config.ownerCount,
    ownersResolved: config.ownerCount,
  };
  // Keep one location per cause and always include the reason collection stopped.
  const failures = new Map<string, number>();
  function record(position: number, reason: string, stopped = false) {
    if ((failures.size < 3 || stopped) && !failures.has(reason)) failures.set(reason, position);
  }
  for (const [index, repo] of config.repos.entries()) {
    if (signal?.aborted) {
      record(index + 1, 'Refresh cancelled or timed out before request', true);
      break;
    }
    health.unattempted--;
    try {
      const activity = await options.fetchActivity(repo, REQUEST_LIMITS);
      if (!activity) {
        health.missing++;
        record(index + 1, 'Repository not found or inaccessible');
        continue;
      }
      if (isGitHubRepo(repo) !== isGitHubRepo(activity.repo))
        throw new RefreshError('Repository provider mismatch');
      mergeActivity(repositories, repo, activity);
      health.successful++;
    } catch (error) {
      health.failed++;
      record(index + 1, failureReason(error), error instanceof StopRefresh);
      if (error instanceof StopRefresh) break;
    }
  }
  if (!health.requested || health.successful !== health.requested) {
    const details = [...failures].map(([reason, position]) => `Activity #${position}: ${reason}`);
    throw new UnhealthyFetchError(health, details.join('. ') || 'No repositories requested');
  }
  return { repositories, health };
}

function assembleDataset(
  config: RepoGroupConfig,
  repositories: Map<string, Repository>,
  health: FetchHealth,
  generatedAt: Date,
) {
  const end = generatedAt.toISOString();
  const cutoff = new Date(generatedAt.getTime() - WINDOW_DAYS * 86_400_000).toISOString();
  const events: Event[] = [];
  const aliases: Record<string, string> = {};
  const canonicalNames: Record<string, string> = {};
  const capped = { commits: 0, pullRequests: 0, issues: 0, releases: 0 };
  let omittedFuture = 0;
  for (const [canonical, source] of repositories) {
    // A transferred project keeps its catalog spelling, even if discovery also found the new name.
    const repo =
      source.requests.find((name) => name.toLowerCase() !== canonical) ?? source.requests[0];
    for (const name of source.requests) if (name !== repo) aliases[name] = repo;
    if (!source.requests.some((name) => name.toLowerCase() === canonical))
      canonicalNames[source.name] = repo;
    for (const key of source.capped) capped[key]++;
    // All timestamps use UTC with millisecond precision.
    for (const event of source.events.values()) {
      if (event.timestamp > end) omittedFuture++;
      else if (event.timestamp >= cutoff) events.push(withRepo(event, repo));
    }
  }
  const repos = config.repos.filter((name) => !aliases[name]);
  const groups = Object.fromEntries(
    Object.entries(config.groups).map(([group, names]) => [
      group,
      [...new Set(names.map((name) => aliases[name] ?? name))],
    ]),
  );
  events.sort((a, b) => {
    if (a.timestamp !== b.timestamp) return a.timestamp < b.timestamp ? 1 : -1;
    return a.id === b.id ? 0 : a.id < b.id ? -1 : 1;
  });
  return CurrentDatasetSchema.parse({
    generatedAt: end,
    windowDays: WINDOW_DAYS,
    repos,
    groups,
    ...(Object.keys(aliases).length ? { aliases } : {}),
    ...(Object.keys(canonicalNames).length ? { canonicalNames } : {}),
    catalog: catalogCoverage({ ...config, groups }),
    coverage: { ...health, sampled: true, omittedFuture, capped },
    events,
  });
}

function isGitHubRepo(repo: string) {
  return !repo.startsWith(GITLAB_REPO_PREFIX);
}

export async function buildDatasetFromConfig(
  config: RepoGroupConfig,
  options: FetchDatasetOptions,
) {
  const { repositories, health } = await collectActivity(config, options);
  return assembleDataset(config, repositories, health, options.generatedAt);
}

export async function buildSnapshotPair(config: RepoGroupConfig, options: FetchDatasetOptions) {
  const { repositories, health } = await collectActivity(config, options);
  const full = assembleDataset(config, repositories, health, options.generatedAt);

  const repos = config.repos.filter(isGitHubRepo);
  const groups = new Map<string, string[]>();
  const emptyGroups = [...config.emptyGroups];
  for (const [group, members] of Object.entries(config.groups)) {
    const githubMembers = members.filter(isGitHubRepo);
    if (githubMembers.length) groups.set(group, githubMembers);
    else emptyGroups.push(group);
  }
  const githubConfig = {
    ...config,
    repos,
    groups: Object.fromEntries(groups),
    emptyGroups: emptyGroups.sort(),
    skippedLinkCount: config.skippedLinkCount + config.gitlabLinkCount,
  };
  const githubRepositories = new Map([...repositories].filter(([repo]) => isGitHubRepo(repo)));
  const githubHealth = { ...health, requested: repos.length, successful: repos.length };
  const github = assembleDataset(
    githubConfig,
    githubRepositories,
    githubHealth,
    options.generatedAt,
  );
  return { full, github };
}

type CurrentDataset = ReturnType<typeof assembleDataset>;

async function stageSnapshot(path: string, dataset: CurrentDataset, signal?: AbortSignal) {
  const dir = dirname(path);
  await mkdir(dir, { recursive: true });
  const prefix = '.' + basename(path) + '.';
  if ((await readdir(dir)).some((file) => file.startsWith(prefix) && file.endsWith('.tmp')))
    throw new RefreshError('Unfinished snapshot in output directory');
  const temp = join(dir, prefix + crypto.randomUUID() + '.tmp');
  const file = await open(temp, 'wx');
  try {
    try {
      await file.writeFile(JSON.stringify(dataset, null, 2) + '\n', { signal });
    } finally {
      await file.close();
    }
    return temp;
  } catch (error) {
    await unlink(temp);
    throw error;
  }
}

export async function writeSnapshots(
  snapshots: { path: string; dataset: CurrentDataset }[],
  signal?: AbortSignal,
) {
  const staged = new Map<string, string>();
  const backups = new Map<string, string>();
  const replaced: string[] = [];
  try {
    for (const { path, dataset } of snapshots) {
      staged.set(await stageSnapshot(path, dataset, signal), path);
    }
    // Only files replaced before the final rename may need restoration.
    for (const [temp, path] of [...staged].slice(0, -1)) {
      const backup = temp.replace(/\.tmp$/, '.previous.tmp');
      try {
        await link(path, backup);
        backups.set(path, backup);
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
      }
    }
    signal?.throwIfAborted();
    for (const [temp, path] of staged) {
      await rename(temp, path);
      replaced.push(path);
      staged.delete(temp);
    }
  } catch (error) {
    // A process kill between renames bypasses rollback. Publish only the complete build.
    for (const path of replaced.reverse()) {
      const backup = backups.get(path);
      // Leave the backup available if the filesystem also rejects restoration.
      backups.delete(path);
      if (backup) await rename(backup, path);
      else await unlink(path);
    }
    throw error;
  } finally {
    for (const temp of staged.keys()) await unlink(temp);
    for (const backup of backups.values()) await unlink(backup);
  }
}

export function writeSnapshot(path: string, dataset: CurrentDataset, signal?: AbortSignal) {
  return writeSnapshots([{ path, dataset }], signal);
}

async function main() {
  const generatedAt = new Date();
  const signal = AbortSignal.timeout(10 * 60_000);
  const takeRequest = requestBudget();
  const token = getToken();
  const config = await loadRepoConfig({ signal, takeRequest });
  console.log(
    `Fetching ${config.repos.length} repo(s) from ${config.projectCount} project(s), source=${config.source}`,
  );
  const { full, github } = await buildSnapshotPair(config, {
    generatedAt,
    signal,
    fetchActivity: (repo, limits) =>
      repo.startsWith(GITLAB_REPO_PREFIX)
        ? fetchGitLabActivity(repo, limits, { signal, takeRequest })
        : fetchRepoActivity(token, repo, limits, signal, takeRequest),
  });
  await writeSnapshots(
    [
      { path: FULL_PATH, dataset: full },
      { path: GITHUB_PATH, dataset: github },
    ],
    signal,
  );
  console.log(
    `Wrote ${full.events.length} events (${github.events.length} GitHub), ${full.coverage.successful} successful requests`,
  );
}

if (import.meta.main) {
  main().catch((error) => {
    console.error(failureReason(error));
    process.exit(1);
  });
}
