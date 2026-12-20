import type { Event } from '../types';

export type EventFilters = {
  groupRepos: ReadonlySet<string> | null;
  repoSelection: ReadonlySet<string> | null;
  typeSelection: ReadonlySet<string> | null;
  actorSelection: ReadonlySet<string> | null;
  repoQuery: string;
};

export function reposInGroups(
  groups: Record<string, string[]>,
  selected: ReadonlySet<string> | null,
): Set<string> | null {
  if (!selected?.size) return null;
  const repos = new Set<string>();
  for (const group of selected) {
    if (!Object.hasOwn(groups, group)) continue;
    for (const repo of groups[group]) repos.add(repo);
  }
  return repos;
}

function resolveRepoAlias(repo: string, aliases: Record<string, string> | undefined): string {
  return aliases && Object.hasOwn(aliases, repo) ? aliases[repo] : repo;
}

export function resolveRepoSelection(
  selected: ReadonlySet<string> | null,
  aliases: Record<string, string> | undefined,
): ReadonlySet<string> | null {
  if (!selected || !aliases) return selected;
  return new Set([...selected].map((repo) => resolveRepoAlias(repo, aliases)));
}

export function toggleRepoSelection(
  selected: ReadonlySet<string> | null,
  repo: string,
  aliases: Record<string, string> | undefined,
): Set<string> | null {
  const next = new Set(
    [...(selected ?? [])].filter((value) => resolveRepoAlias(value, aliases) !== repo),
  );
  if (next.size === (selected?.size ?? 0)) next.add(repo);
  return next.size ? next : null;
}

export function matchesRepo(
  repo: string,
  groupRepos: ReadonlySet<string> | null,
  query: string,
): boolean {
  return (!groupRepos || groupRepos.has(repo)) && (!query || repo.toLowerCase().includes(query));
}

export function filterEvents(events: Event[], filters: EventFilters): Event[] {
  if (
    !filters.groupRepos &&
    !filters.repoQuery &&
    !filters.repoSelection &&
    !filters.typeSelection &&
    !filters.actorSelection
  ) {
    return events;
  }

  return events.filter(
    (event) =>
      matchesRepo(event.repo, filters.groupRepos, filters.repoQuery) &&
      (!filters.repoSelection || filters.repoSelection.has(event.repo)) &&
      (!filters.typeSelection || filters.typeSelection.has(event.type)) &&
      (!filters.actorSelection || filters.actorSelection.has(event.actor)),
  );
}
