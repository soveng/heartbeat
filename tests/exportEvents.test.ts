import { expect, test } from 'bun:test';
import { createFilteredExport, filteredExportFilename } from '../src/lib/exportEvents';
import {
  filterEvents,
  indexRepoNames,
  matchRepoNames,
  reposInGroups,
  resolveRepoSelection,
} from '../src/lib/filterEvents';
import { selectActivityEvents } from '../src/lib/explorer';
import { timelinePage, countEventsByDay } from '../src/lib/timelinePage';
import { emptyFilters, parseUrlFilters } from '../src/lib/urlFilters';
import type { Dataset, Event } from '../src/types';

const github = 'org/project';
const gitlab = 'gitlab.com/team/project';
const actor = 'Álex, 山田';
const exportedAt = new Date('2026-12-21T08:09:10.120Z');

function event(repo: string, number: number, type: Event['type'] = 'commit'): Event {
  const url =
    repo === github
      ? `https://github.com/${repo}/${type === 'commit' ? 'commit' : 'issues'}/${number}`
      : `https://${repo}/-/commit/${number.toString(16).padStart(40, '0')}`;
  return {
    id: `${repo}:${type}:${number}`,
    repo,
    type,
    timestamp: '2026-12-20T00:00:00Z',
    actor,
    title: 'fix "🛠"\n測試',
    url,
    shortId: String(number),
  };
}

test('exports all filtered rows in timeline order, including rows beyond one page', () => {
  const matches = Array.from({ length: 501 }, (_, index) => event(github, 100 + index));
  const otherProvider = event(gitlab, 1);
  const data = {
    generatedAt: '2026-12-20T05:00:00Z',
    windowDays: 90,
    repos: [github, gitlab, 'org/quiet'],
    groups: { core: [github, gitlab], community: [github, 'org/quiet'], other: [gitlab] },
    catalog: {
      source: 'https://example.test/catalog.json',
      projectCount: 3,
      skippedLinkCount: 0,
      emptyGroups: [],
      groupCounts: { core: 2, community: 2, other: 1 },
    },
    coverage: {
      requested: 5,
      successful: 5,
      missing: 0,
      failed: 0,
      unattempted: 0,
      ownersRequested: 0,
      ownersResolved: 0,
      sampled: true,
      omittedFuture: 0,
      capped: { commits: 1, pullRequests: 0, issues: 0, releases: 0 },
    },
    aliases: { 'old/project': github, 'old/quiet': 'org/quiet' },
    canonicalNames: { 'new/project': github, 'new/quiet': 'org/quiet' },
    events: [
      otherProvider,
      ...matches,
      event(github, 701, 'issue_opened'),
      { ...event(github, 702), timestamp: '2026-12-19T00:00:00Z' },
    ],
  } satisfies Dataset;
  const filters = {
    ...parseUrlFilters(
      '?groups=core,community&repos=old%2Fproject&types=commit&devs-v1=%C3%81lex%2C+%E5%B1%B1%E7%94%B0&q=NEW&outside=private',
    ),
    day: '2026-12-20',
  };
  const repoNames = indexRepoNames(data.repos, data.aliases, data.canonicalNames);
  const baseMatches = filterEvents(data.events, {
    matchingRepos: matchRepoNames(repoNames, reposInGroups(data.groups, filters.groups), 'new'),
    repoSelection: resolveRepoSelection(filters.repos, repoNames),
    typeSelection: filters.types,
    actorSelection: filters.devs,
  });
  const filtered = selectActivityEvents(data, baseMatches, filters.day);
  expect(timelinePage(filtered, countEventsByDay(filtered), 500)[0].shown).toBe(500);
  const output = createFilteredExport(data, filtered, filters, exportedAt);
  const json = JSON.stringify(output);
  expect(JSON.parse(json)).toEqual(output);
  expect(json).not.toContain('outside');
  expect(output.events).toBe(filtered);
  expect(output.events.map(({ id }) => id)).toEqual(matches.map(({ id }) => id));
  expect(output.filters).toEqual({
    groups: ['community', 'core'],
    repos: ['old/project'],
    types: ['commit'],
    devs: [actor],
    q: 'NEW',
    day: '2026-12-20',
  });
  expect(output.snapshot).toEqual({
    generatedAt: '2026-12-20T05:00:00Z',
    windowDays: 90,
    eventCount: 504,
    repoCount: 3,
    catalog: data.catalog,
    coverage: { status: 'known', ...data.coverage },
  });
  expect(output.matches).toEqual({
    eventCount: 501,
    repoCount: 1,
    repos: [github],
    groups: { core: [github], community: [github] },
    aliases: { 'old/project': github },
    canonicalNames: { 'new/project': github },
  });
  const mixed = createFilteredExport(data, data.events, emptyFilters, exportedAt);
  expect(mixed.events).toEqual(data.events);
  expect(mixed.matches.repos).toEqual([gitlab, github]);
  expect(mixed.events[0].url).toBe(otherProvider.url);
});

test('keeps empty matches distinct from legacy snapshot totals and unknown coverage', () => {
  const data: Dataset = {
    generatedAt: '2026-12-20T05:00:00Z',
    windowDays: 30,
    repos: [github],
    groups: { core: [github] },
    events: [event(github, 1)],
  };
  expect(createFilteredExport(data, [], emptyFilters, exportedAt)).toEqual({
    format: 'heartbeat-filtered-events',
    version: 1,
    exportedAt: '2026-12-21T08:09:10.120Z',
    filters: { groups: null, repos: null, types: null, devs: null, q: '', day: null },
    snapshot: {
      generatedAt: '2026-12-20T05:00:00Z',
      windowDays: 30,
      eventCount: 1,
      repoCount: 1,
      catalog: null,
      coverage: { status: 'unknown' },
    },
    matches: {
      eventCount: 0,
      repoCount: 0,
      repos: [],
      groups: {},
      aliases: {},
      canonicalNames: {},
    },
    events: [],
  });
  expect(filteredExportFilename(exportedAt)).toBe(
    'heartbeat-filtered-2026-12-21T08-09-10.120Z.json',
  );
});
