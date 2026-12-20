import { mkdir, open, readdir, rename, unlink } from 'node:fs/promises';
import { basename, dirname, join, resolve } from 'node:path';
import { CurrentDatasetSchema, type CatalogCoverage, type Event } from '../src/types';
import { fetchRepoActivity, type RepoFetchLimits } from './github';
import { repoActivityToEvents, type GitHubRepoActivity } from './events';
import { loadRepoConfig, type RepoGroupConfig } from './repoSources';
import { failureReason, RefreshError, StopRefresh } from './refreshError';

const WINDOW_DAYS = 90;
const LIMITS = { commits: 100, prs: 50, issues: 50, releases: 20 };
const OUT_PATH = resolve(import.meta.dir, '../public/data/events.json');

type FetchDatasetOptions = {
  fetchActivity: (repo: string, limits: RepoFetchLimits) => Promise<GitHubRepoActivity | null>;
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
  const token = env.GITHUB_TOKEN ?? env.GH_TOKEN;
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
    skippedLinkCount: config.skipped.length,
    emptyGroups: config.emptyGroups,
    groupCounts,
  };
}

export async function buildDatasetFromConfig(
  config: RepoGroupConfig,
  options: FetchDatasetOptions,
) {
  const { generatedAt, signal } = options;
  const end = generatedAt.toISOString();
  const cutoff = new Date(generatedAt.getTime() - WINDOW_DAYS * 86_400_000).toISOString();
  let omittedFuture = 0;
  const events: Event[] = [];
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
  let reason = 'No repositories requested';
  for (const repo of config.repos) {
    if (signal?.aborted) {
      reason = 'Refresh cancelled or timed out';
      break;
    }
    health.unattempted--;
    try {
      const activity = await options.fetchActivity(repo, LIMITS);
      if (!activity) {
        health.missing++;
        reason = 'Repository not found or inaccessible';
        continue;
      }
      // All three timestamps use UTC with millisecond precision.
      for (const event of repoActivityToEvents(activity)) {
        if (event.timestamp > end) omittedFuture++;
        else if (event.timestamp >= cutoff) events.push(event);
      }
      health.successful++;
    } catch (error) {
      health.failed++;
      reason = failureReason(error);
      if (error instanceof StopRefresh) break;
    }
  }
  if (!health.requested || health.successful !== health.requested)
    throw new UnhealthyFetchError(health, reason);

  events.sort((a, b) => {
    if (a.timestamp !== b.timestamp) return a.timestamp < b.timestamp ? 1 : -1;
    return a.id === b.id ? 0 : a.id < b.id ? -1 : 1;
  });
  return CurrentDatasetSchema.parse({
    generatedAt: end,
    windowDays: WINDOW_DAYS,
    repos: config.repos,
    groups: config.groups,
    catalog: catalogCoverage(config),
    coverage: { ...health, sampled: true, omittedFuture },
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
