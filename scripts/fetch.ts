import { isDeepStrictEqual } from 'node:util';
import { mkdir, open, readdir, rename, unlink } from 'node:fs/promises';
import { basename, dirname, join, resolve } from 'node:path';
import {
  CurrentDatasetSchema,
  REQUEST_LIMITS,
  type CatalogCoverage,
  type Event,
} from '../src/types';
import {
  fetchRepoActivity,
  githubToken,
  type RepoFetchLimits,
  type FetchedActivity,
  type Connection,
} from './github';
import { repoActivityToEvents, withRepo } from './events';
import { loadRepoConfig, type RepoGroupConfig } from './repoSources';
import { failureReason, RefreshError, StopRefresh } from './refreshError';

const WINDOW_DAYS = 90;
const OUT_PATH = resolve(import.meta.dir, '../public/data/events.json');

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

export async function buildDatasetFromConfig(
  config: RepoGroupConfig,
  options: FetchDatasetOptions,
) {
  const { generatedAt, signal } = options;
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

export async function writeSnapshot(
  path: string,
  dataset: Awaited<ReturnType<typeof buildDatasetFromConfig>>,
  signal?: AbortSignal,
) {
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
    signal?.throwIfAborted();
    await rename(temp, path);
  } catch (error) {
    await unlink(temp);
    throw error;
  }
}

async function main() {
  const generatedAt = new Date();
  const signal = AbortSignal.timeout(10 * 60_000);
  const token = getToken();
  const config = await loadRepoConfig({ signal });
  console.log(
    `Fetching ${config.repos.length} repo(s) from ${config.projectCount} project(s), source=${config.source}`,
  );
  const dataset = await buildDatasetFromConfig(config, {
    generatedAt,
    signal,
    fetchActivity: (repo, limits) => fetchRepoActivity(token, repo, limits, signal),
  });
  await writeSnapshot(OUT_PATH, dataset, signal);
  console.log(
    `Wrote ${dataset.events.length} events, ${dataset.coverage.successful} successful requests`,
  );
}

if (import.meta.main) {
  main().catch((error) => {
    console.error(failureReason(error));
    process.exit(1);
  });
}
