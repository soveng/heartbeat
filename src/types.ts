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
  omittedFuture: z.optional(count),
  capped: z.optional(
    z.object({ commits: count, pullRequests: count, issues: count, releases: count }),
  ),
});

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
    z.refine(({ coverage, catalog, groups, repos, events, aliases = {}, canonicalNames }) => {
      if (!coverage) return !Object.keys(aliases).length && !canonicalNames;
      if (!catalog || !catalog.projectCount) return false;
      const names = new Set(repos);
      // Canonical names only add search terms. They cannot replace a requested spelling.
      if (canonicalNames) {
        const known = new Set(
          [...repos, ...Object.keys(aliases)].map((name) => name.toLowerCase()),
        );
        for (const [name, repo] of Object.entries(canonicalNames)) {
          if (
            !/^[a-z0-9-]+\/[a-z0-9._-]+$/i.test(name) ||
            known.has(name.toLowerCase()) ||
            !names.has(repo)
          )
            return false;
          known.add(name.toLowerCase());
        }
      }
      const membership = Object.values(groups);
      const groupNames = [...Object.keys(groups), ...catalog.emptyGroups];
      return (
        coverage.successful === coverage.requested &&
        coverage.ownersResolved === coverage.ownersRequested &&
        names.size === repos.length &&
        coverage.requested === names.size + Object.keys(aliases).length &&
        Object.entries(aliases).every(([alias, repo]) => !names.has(alias) && names.has(repo)) &&
        Object.values(coverage.capped ?? {}).every((n) => n <= names.size) &&
        new Set(events.map((event) => event.id)).size === events.length &&
        Object.keys(catalog.groupCounts).length === groupNames.length &&
        new Set(groupNames).size === groupNames.length &&
        groupNames.every((group) => catalog.groupCounts[group] === (groups[group]?.length ?? 0)) &&
        new Set(membership.flat()).size === names.size &&
        membership.every(
          (members) =>
            new Set(members).size === members.length && members.every((repo) => names.has(repo)),
        ) &&
        events.every((event) => names.has(event.repo))
      );
    }, 'Inconsistent snapshot coverage'),
  );

export const CurrentDatasetSchema = z
  .safeExtend(DatasetSchema, {
    coverage: z.required(CoverageSchema),
    catalog: CatalogCoverageSchema,
  })
  .check(
    z.refine(({ events, generatedAt, windowDays }) => {
      const end = Date.parse(generatedAt);
      const cutoff = end - windowDays * 86_400_000;
      let previous = end;
      let previousId = '';
      for (const { repo, type, id, timestamp } of events) {
        const prefix = repo + ':' + type + ':';
        if (!id.startsWith(prefix) || id.length === prefix.length) return false;
        const time = Date.parse(timestamp);
        if (time < cutoff || time > previous || (time === previous && id <= previousId))
          return false;
        previous = time;
        previousId = id;
      }
      return true;
    }, 'Invalid event identity, window or order'),
  );
export type Dataset = z.infer<typeof DatasetSchema>;
