import { z } from 'zod/mini';

z.config(z.locales.en());

export const EVENT_TYPES = [
  'commit',
  'pr_opened',
  'pr_merged',
  'pr_closed',
  'issue_opened',
  'issue_closed',
  'release',
] as const;

export const EventTypeSchema = z.enum(EVENT_TYPES);
export type EventType = z.infer<typeof EventTypeSchema>;

export const STALE_AFTER_MS = 12 * 60 * 60 * 1000;
export const REQUEST_LIMITS = { commits: 100, prs: 50, issues: 50, releases: 20 };
export const GITHUB_EVENT_URL = /^https:\/\/github\.com\/[a-z0-9-]+\/[a-z0-9._-]+\/\S+$/i;
export const GITLAB_REPO_PREFIX = 'gitlab.com/';
export const GITLAB_PROJECT_PATH = /^(?:[a-z0-9_][a-z0-9._-]*\/)+[a-z0-9_][a-z0-9._-]*$/i;
const GITHUB_REPO = /^[a-z0-9-]+\/[a-z0-9._-]+$/i;
const GITLAB_EVENT_URL =
  /^https:\/\/gitlab\.com\/((?:[a-zA-Z0-9_][a-zA-Z0-9._-]*\/)+[a-zA-Z0-9_][a-zA-Z0-9._-]*)\/-\/(commit|merge_requests|issues|releases)\/([^\s/?#\\]+)$/;

function validRepo(repo: string) {
  return repo.startsWith(GITLAB_REPO_PREFIX)
    ? GITLAB_PROJECT_PATH.test(repo.slice(GITLAB_REPO_PREFIX.length))
    : GITHUB_REPO.test(repo);
}

function validEventUrl(
  repo: string,
  type: EventType,
  url: string,
  repoByName: Map<string, string>,
) {
  if (!repo.startsWith(GITLAB_REPO_PREFIX)) return GITHUB_EVENT_URL.test(url);
  const match = GITLAB_EVENT_URL.exec(url);
  if (!match) return false;
  const [, path, category, id] = match;
  if (repoByName.get(GITLAB_REPO_PREFIX + path.toLowerCase()) !== repo) return false;
  if (type === 'commit') return category === 'commit' && /^[0-9a-f]{40}$/i.test(id);
  if (type.startsWith('pr_')) return category === 'merge_requests' && /^[1-9][0-9]*$/.test(id);
  if (type.startsWith('issue_')) return category === 'issues' && /^[1-9][0-9]*$/.test(id);
  return category === 'releases' && !/^(?:\.|%2e){1,2}$/i.test(id);
}
const instant = z.iso.datetime({ offset: true });

export function snapshotAge(generatedAt: string, nowMs: number) {
  if (!instant.safeParse(generatedAt).success) return 'invalid';
  const age = nowMs - Date.parse(generatedAt);
  if (!Number.isFinite(age)) return 'invalid';
  if (age < 0) return 'future';
  return age > STALE_AFTER_MS ? 'stale' : 'fresh';
}

export const EventSchema = z.object({
  id: z.string(),
  repo: z.string(),
  type: EventTypeSchema,
  timestamp: instant,
  actor: z.string(),
  title: z.string(),
  url: z.string(),
  shortId: z.string(),
});
export type Event = z.infer<typeof EventSchema>;

const count = z.int().check(z.nonnegative());

export const CatalogCoverageSchema = z.object({
  source: z.string(),
  projectCount: count,
  skippedLinkCount: count,
  emptyGroups: z.array(z.string()),
  groupCounts: z.record(z.string(), count),
});
export type CatalogCoverage = z.infer<typeof CatalogCoverageSchema>;

const CoverageSchema = z.object({
  requested: z.int().check(z.positive()),
  successful: count,
  missing: z.literal(0),
  failed: z.literal(0),
  unattempted: z.literal(0),
  ownersRequested: count,
  ownersResolved: count,
  sampled: z.literal(true),
  omittedFuture: count,
  capped: z.object({ commits: count, pullRequests: count, issues: count, releases: count }),
});

function validEvents(
  events: Event[],
  names: Set<string>,
  repoByName: Map<string, string>,
  generatedAt: string,
  windowDays: number,
) {
  const ids = new Set<string>();
  const end = Date.parse(generatedAt);
  const cutoff = end - windowDays * 86_400_000;
  let previous = end;
  let previousId = '';
  for (const { repo, type, id, timestamp, url } of events) {
    if (!names.has(repo) || ids.has(id) || !validEventUrl(repo, type, url, repoByName))
      return false;
    ids.add(id);
    const prefix = repo + ':' + type + ':';
    if (!id.startsWith(prefix) || id.length === prefix.length) return false;
    const time = Date.parse(timestamp);
    if (time < cutoff || time > previous || (time === previous && id <= previousId)) return false;
    previous = time;
    previousId = id;
  }
  return true;
}

export const DatasetSchema = z
  .object({
    generatedAt: instant,
    windowDays: z.int().check(z.positive()),
    repos: z.array(z.string()),
    groups: z._default(z.record(z.string(), z.array(z.string())), {}),
    catalog: z.optional(CatalogCoverageSchema),
    coverage: z.optional(CoverageSchema),
    aliases: z.optional(z.record(z.string(), z.string())),
    canonicalNames: z.optional(z.record(z.string(), z.string())),
    events: z.array(EventSchema),
  })
  .check(
    z.refine((data) => {
      const { coverage, catalog, groups, repos, events, aliases = {}, canonicalNames } = data;
      if (!coverage) return !Object.keys(aliases).length && !canonicalNames;
      if (!catalog || !catalog.projectCount) return false;
      const names = new Set(repos);
      if (!repos.every(validRepo)) return false;
      const repoByName = new Map(repos.map((repo) => [repo.toLowerCase(), repo]));
      if (repoByName.size !== repos.length) return false;
      for (const [alias, repo] of Object.entries(aliases)) {
        const mapped = repoByName.get(alias.toLowerCase());
        if (
          !validRepo(alias) ||
          !names.has(repo) ||
          names.has(alias) ||
          (mapped !== undefined && mapped !== repo) ||
          alias.startsWith(GITLAB_REPO_PREFIX) !== repo.startsWith(GITLAB_REPO_PREFIX)
        )
          return false;
        repoByName.set(alias.toLowerCase(), repo);
      }
      // Canonical names only add search terms. They cannot replace a requested spelling.
      if (canonicalNames) {
        for (const [name, repo] of Object.entries(canonicalNames)) {
          if (
            !validRepo(name) ||
            repoByName.has(name.toLowerCase()) ||
            !names.has(repo) ||
            name.startsWith(GITLAB_REPO_PREFIX) !== repo.startsWith(GITLAB_REPO_PREFIX)
          )
            return false;
          repoByName.set(name.toLowerCase(), repo);
        }
      }
      const membership = Object.values(groups);
      const groupNames = [...Object.keys(groups), ...catalog.emptyGroups];
      return (
        coverage.successful === coverage.requested &&
        coverage.ownersResolved === coverage.ownersRequested &&
        names.size === repos.length &&
        coverage.requested === names.size + Object.keys(aliases).length &&
        Object.values(coverage.capped).every((n) => n <= names.size) &&
        Object.keys(catalog.groupCounts).length === groupNames.length &&
        new Set(groupNames).size === groupNames.length &&
        groupNames.every((group) => catalog.groupCounts[group] === (groups[group]?.length ?? 0)) &&
        new Set(membership.flat()).size === names.size &&
        membership.every(
          (members) =>
            new Set(members).size === members.length && members.every((repo) => names.has(repo)),
        ) &&
        validEvents(events, names, repoByName, data.generatedAt, data.windowDays)
      );
    }, 'Inconsistent snapshot coverage'),
  );

export const CurrentDatasetSchema = z.safeExtend(DatasetSchema, {
  coverage: CoverageSchema,
  catalog: CatalogCoverageSchema,
});
export type Dataset = z.infer<typeof DatasetSchema>;
