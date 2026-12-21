import type { Dataset, Event } from '../types';
import type { UrlFilters } from './urlFilters';

function serializeSelection(selection: ReadonlySet<string> | null) {
  return selection && [...selection].sort();
}

export function createFilteredExport(
  data: Dataset,
  events: readonly Event[],
  filters: UrlFilters,
  exportedAt: Date,
) {
  const repos = [...new Set(events.map(({ repo }) => repo))].sort();
  const repoSet = new Set(repos);
  const matchingNames = (names: Record<string, string> | undefined) =>
    Object.fromEntries(Object.entries(names ?? {}).filter(([, repo]) => repoSet.has(repo)));
  const groups = Object.fromEntries(
    Object.entries(data.groups)
      .map(([group, members]) => [group, members.filter((repo) => repoSet.has(repo))] as const)
      .filter(([, members]) => members.length > 0),
  );
  return {
    format: 'heartbeat-filtered-events',
    version: 1,
    exportedAt: exportedAt.toISOString(),
    filters: {
      groups: serializeSelection(filters.groups),
      repos: serializeSelection(filters.repos),
      types: serializeSelection(filters.types),
      devs: serializeSelection(filters.devs),
      q: filters.q,
      day: filters.day,
    },
    snapshot: {
      generatedAt: data.generatedAt,
      windowDays: data.windowDays,
      eventCount: data.events.length,
      repoCount: data.repos.length,
      catalog: data.catalog ?? null,
      coverage: data.coverage ? { status: 'known', ...data.coverage } : { status: 'unknown' },
    },
    matches: {
      eventCount: events.length,
      repoCount: repos.length,
      repos,
      groups,
      aliases: matchingNames(data.aliases),
      canonicalNames: matchingNames(data.canonicalNames),
    },
    events,
  };
}

export function filteredExportFilename(exportedAt: Date) {
  return `heartbeat-filtered-${exportedAt.toISOString().replaceAll(':', '-')}.json`;
}
