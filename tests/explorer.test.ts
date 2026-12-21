import { expect, test } from 'bun:test';
import { buildActivityDays, countActorActivity, selectActivityEvents } from '../src/lib/explorer';
import {
  filterEvents,
  indexRepoNames,
  matchRepoNames,
  reposInGroups,
} from '../src/lib/filterEvents';
import type { Dataset, Event } from '../src/types';

const snapshot: Pick<Dataset, 'generatedAt' | 'windowDays' | 'coverage'> = {
  generatedAt: '2026-04-01T08:00:00-04:00',
  windowDays: 90,
  coverage: {
    requested: 1,
    successful: 1,
    missing: 0,
    failed: 0,
    unattempted: 0,
    ownersRequested: 0,
    ownersResolved: 0,
    sampled: true,
    omittedFuture: 1,
    capped: { commits: 1, pullRequests: 0, issues: 0, releases: 0 },
  },
};

function eventAt(timestamp: string, overrides: Partial<Event> = {}): Event {
  return {
    id: `org/repo:commit:${timestamp}`,
    repo: 'org/repo',
    type: 'commit',
    timestamp,
    actor: 'Example, Alex',
    title: 'update repo',
    url: 'https://github.com/org/repo/commit/abc',
    shortId: 'abc',
    ...overrides,
  };
}

test('counts UTC dates within both inclusive snapshot endpoints', () => {
  const before = eventAt('2026-01-01T11:59:59.999Z');
  const cutoff = eventAt('2026-01-01T12:00:00Z');
  const offset = eventAt('2026-03-31T23:00:00-01:00');
  const end = eventAt('2026-04-01T12:00:00Z');
  const future = eventAt('2026-04-01T12:00:00.001Z');
  const events = [future, end, offset, cutoff, before];
  const days = buildActivityDays(snapshot, events);

  expect(days).toHaveLength(91);
  expect(days[0]).toEqual({ date: '2026-01-01', count: 1, partial: true });
  expect(days[1]).toEqual({ date: '2026-01-02', count: 0, partial: false });
  expect(days.at(-2)).toEqual({ date: '2026-03-31', count: 0, partial: false });
  expect(days.at(-1)).toEqual({ date: '2026-04-01', count: 2, partial: true });
  expect(selectActivityEvents(snapshot, events, '2026-01-01')).toEqual([cutoff]);
  expect(selectActivityEvents(snapshot, events, '2026-04-01')).toEqual([end, offset]);
  expect(selectActivityEvents(snapshot, events, '2026-04-02')).toEqual([]);
  expect(selectActivityEvents(snapshot, events, '2025-12-31')).toEqual([]);
  expect(selectActivityEvents(snapshot, events, null)).toBe(events);
});

test('keeps unknown legacy days distinct from zero observed in a quiet snapshot', () => {
  const short = { ...snapshot, windowDays: 1 };
  expect(buildActivityDays(short, [])).toEqual([
    { date: '2026-03-31', count: 0, partial: true },
    { date: '2026-04-01', count: 0, partial: true },
  ]);
  expect(
    buildActivityDays({ ...short, coverage: undefined }, [eventAt('2026-04-01T00:00:00Z')]),
  ).toEqual([
    { date: '2026-03-31', count: null, partial: true },
    { date: '2026-04-01', count: 1, partial: true },
  ]);
  expect(buildActivityDays({ ...snapshot, windowDays: 365 }, [])).toHaveLength(91);
});

test('counts all matching rows before paging and keeps group and query filters', () => {
  const repo = 'org/repo';
  const events = Array.from({ length: 501 }, (_, index) =>
    eventAt('2026-03-31T21:00:00Z', { id: `${repo}:commit:${index}` }),
  );
  const names = indexRepoNames([repo, 'other/repo']);
  const group = reposInGroups({ sec: [repo] }, new Set(['sec']));
  const filtered = filterEvents(
    [...events, eventAt('2026-03-31T12:00:00Z', { repo: 'other/repo' })],
    {
      matchingRepos: matchRepoNames(names, group, 'repo'),
      repoSelection: new Set([repo, 'other/repo']),
      typeSelection: new Set(['commit']),
      actorSelection: new Set(['Example, Alex']),
    },
  );
  expect(buildActivityDays(snapshot, filtered).at(-2)?.count).toBe(501);
  expect(selectActivityEvents(snapshot, filtered, '2026-03-31')).toEqual(events);
});

test('counts actor labels per source and counts each recorded transition', () => {
  const opened = eventAt('2026-03-31T12:00:00Z', { type: 'issue_opened', id: 'opened' });
  const closed = { ...opened, type: 'issue_closed', id: 'closed' } as const;
  const gitlab = { ...opened, repo: 'gitlab.com/org/sub/repo', id: 'gitlab' };
  expect(countActorActivity([opened, closed, gitlab])).toEqual([
    { source: 'GitHub', actor: 'Example, Alex', count: 2 },
    { source: 'GitLab', actor: 'Example, Alex', count: 1 },
  ]);
});
