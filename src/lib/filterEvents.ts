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

export function indexRepoNames(
  repos: Iterable<string>,
  aliases?: Record<string, string>,
  canonicalNames?: Record<string, string>,
): ReadonlyMap<string, string> {
  const spellings = new Map([
    ...Object.entries(canonicalNames ?? {}),
    ...Object.entries(aliases ?? {}),
  ]);
  for (const repo of repos) spellings.set(repo, repo);

  const names = new Map<string, string>();
  for (const [name, repo] of spellings) names.set(name.toLowerCase(), repo);
  for (const [name, repo] of spellings) names.set(name, repo);
  return names;
}

function resolveRepoName(repo: string, names: ReadonlyMap<string, string>): string {
  return names.get(repo) ?? names.get(repo.toLowerCase()) ?? repo;
}

export function resolveRepoSelection(
  selected: ReadonlySet<string> | null,
  names: ReadonlyMap<string, string>,
): ReadonlySet<string> | null {
  if (!selected) return null;
  return new Set([...selected].map((repo) => resolveRepoName(repo, names)));
}

export function toggleRepoSelection(
  selected: ReadonlySet<string> | null,
  repo: string,
  names: ReadonlyMap<string, string>,
): Set<string> | null {
  const next = new Set(
    [...(selected ?? [])].filter((value) => resolveRepoName(value, names) !== repo),
  );
  if (next.size === (selected?.size ?? 0)) next.add(repo);
  return next.size ? next : null;
}

export function matchRepoNames(
  names: ReadonlyMap<string, string>,
  groupRepos: ReadonlySet<string> | null,
  query: string,
): ReadonlySet<string> | null {
  if (!query) return groupRepos;

  const matches = new Set<string>();
  for (const [name, repo] of names) {
    if ((!groupRepos || groupRepos.has(repo)) && name.toLowerCase().includes(query)) {
      matches.add(repo);
    }
  }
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
