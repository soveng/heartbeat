import { z } from 'zod';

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

const count = z.int().nonnegative();

export const CatalogCoverageSchema = z.object({
  source: z.string(),
  projectCount: count,
  skippedLinkCount: count,
  emptyGroups: z.array(z.string()),
  groupCounts: z.record(z.string(), count),
});
export type CatalogCoverage = z.infer<typeof CatalogCoverageSchema>;

const CoverageSchema = z.object({
  requested: z.int().positive(),
  successful: count,
  missing: z.literal(0),
  failed: z.literal(0),
  unattempted: z.literal(0),
  ownersRequested: count,
  ownersResolved: count,
  sampled: z.literal(true),
  omittedFuture: count.optional(),
  capped: z
    .object({ commits: count, pullRequests: count, issues: count, releases: count })
    .optional(),
});

export const DatasetSchema = z
  .object({
    generatedAt: instant,
    windowDays: z.int().positive(),
    repos: z.array(z.string()),
    groups: z.record(z.string(), z.array(z.string())).default({}),
    catalog: CatalogCoverageSchema.optional(),
    coverage: CoverageSchema.optional(),
    aliases: z.record(z.string(), z.string()).optional(),
    events: z.array(EventSchema),
  })
  .refine(({ coverage, catalog, groups, repos, events, aliases = {} }) => {
    if (!coverage) return !Object.keys(aliases).length; // Older snapshots cannot establish completeness.
    if (!catalog || !catalog.projectCount) return false;
    const names = new Set(repos);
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
      Object.values(groups).every((members) => members.every((repo) => names.has(repo))) &&
      events.every((event) => names.has(event.repo))
    );
  }, 'Inconsistent snapshot coverage');

export const CurrentDatasetSchema = DatasetSchema.safeExtend({
  coverage: CoverageSchema,
  catalog: CatalogCoverageSchema,
});
export type Dataset = z.infer<typeof DatasetSchema>;
