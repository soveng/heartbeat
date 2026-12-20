import type { Event } from '../types';

export type EventFilters = {
  matchingRepos: ReadonlySet<string> | null;
  repoSelection: ReadonlySet<string> | null;
  typeSelection: ReadonlySet<string> | null;
  actorSelection: ReadonlySet<string> | null;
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

export function matchRepoNames(
  repos: Iterable<string>,
  groupRepos: ReadonlySet<string> | null,
  query: string,
  aliases: Record<string, string> | undefined,
): ReadonlySet<string> | null {
  if (!query) return groupRepos;

  const matches = new Set<string>();
  const addMatch = (name: string, repo: string) => {
    if ((!groupRepos || groupRepos.has(repo)) && name.toLowerCase().includes(query)) {
      matches.add(repo);
    }
  };
  for (const repo of repos) addMatch(repo, repo);
  for (const [alias, repo] of Object.entries(aliases ?? {})) addMatch(alias, repo);
  return matches;
}

export function filterEvents(events: Event[], filters: EventFilters): Event[] {
  if (
    !filters.matchingRepos &&
    !filters.repoSelection &&
    !filters.typeSelection &&
    !filters.actorSelection
  ) {
    return events;
  }

  return events.filter(
    (event) =>
      (!filters.matchingRepos || filters.matchingRepos.has(event.repo)) &&
      (!filters.repoSelection || filters.repoSelection.has(event.repo)) &&
      (!filters.typeSelection || filters.typeSelection.has(event.type)) &&
      (!filters.actorSelection || filters.actorSelection.has(event.actor)),
  );
}

export const shortRepoName = (repo: string) => repo.split('/').pop() ?? repo;

export function findDuplicateRepoNames(repos: Iterable<string>): Set<string> {
  const seen = new Set<string>();
  const duplicates = new Set<string>();
  for (const repo of repos) {
    const name = shortRepoName(repo).toLowerCase();
    if (seen.has(name)) duplicates.add(name);
    seen.add(name);
  }
  return duplicates;
}
