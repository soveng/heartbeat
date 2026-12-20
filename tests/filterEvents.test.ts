import { describe, expect, test } from 'bun:test';
import {
  filterEvents,
  matchRepoNames,
  reposInGroups,
  resolveRepoSelection,
  toggleRepoSelection,
} from '../src/lib/filterEvents';
import type { Event } from '../src/types';

const events: Event[] = [
  {
    id: 'soveng/heartbeat:commit:1',
    repo: 'soveng/heartbeat',
    type: 'commit',
    timestamp: '2026-05-09T00:00:00Z',
    actor: 'alice',
    title: 'update heartbeat',
    url: 'https://github.com/soveng/heartbeat/commit/1',
    shortId: 'abc1234',
  },
  {
    id: 'soveng/website:issue_opened:2',
    repo: 'soveng/website',
    type: 'issue_opened',
    timestamp: '2026-05-08T00:00:00Z',
    actor: 'bob',
    title: 'update website',
    url: 'https://github.com/soveng/website/issues/2',
    shortId: '#2',
  },
];

const repoNames = events.map(({ repo }) => repo);

describe('filterEvents', () => {
  test('filters by repo query without requiring serialized repo selections', () => {
    expect(
      filterEvents(events, {
        matchingRepos: matchRepoNames(repoNames, null, 'heart', undefined),
        repoSelection: null,
        typeSelection: null,
        actorSelection: null,
      }).map((event) => event.repo),
    ).toEqual(['soveng/heartbeat']);
  });

  test('keeps explicit repo selections independent from repo query', () => {
    expect(
      filterEvents(events, {
        matchingRepos: null,
        repoSelection: new Set(['soveng/website']),
        typeSelection: null,
        actorSelection: null,
      }).map((event) => event.repo),
    ).toEqual(['soveng/website']);
  });

  test('combines query and group filters', () => {
    expect(
      filterEvents(events, {
        matchingRepos: matchRepoNames(
          repoNames,
          new Set(['soveng/heartbeat']),
          'soveng',
          undefined,
        ),
        repoSelection: null,
        typeSelection: null,
        actorSelection: null,
      }).map((event) => event.repo),
    ).toEqual(['soveng/heartbeat']);
  });
});

test('unions groups safely, then intersects selections while retaining event order', () => {
  const groupRepos = reposInGroups(
    { first: ['soveng/heartbeat'], second: ['soveng/website', 'soveng/heartbeat'] },
    new Set(['second', 'first', 'constructor']),
  );
  expect(groupRepos).toEqual(new Set(['soveng/heartbeat', 'soveng/website']));

  expect(
    filterEvents(events, {
      matchingRepos: groupRepos,
      repoSelection: new Set(['soveng/heartbeat', 'soveng/website']),
      typeSelection: null,
      actorSelection: null,
    }).map((event) => event.id),
  ).toEqual(['soveng/heartbeat:commit:1', 'soveng/website:issue_opened:2']);

  const unknown = reposInGroups({}, new Set(['constructor']));
  expect(
    filterEvents(events, {
      matchingRepos: unknown,
      repoSelection: null,
      typeSelection: null,
      actorSelection: null,
    }),
  ).toEqual([]);
});

test('matches old repo links through published aliases and keeps unknown values', () => {
  expect(
    resolveRepoSelection(new Set(['old/heartbeat', 'constructor', 'NEW/Repo']), {
      'old/heartbeat': 'soveng/heartbeat',
    }),
  ).toEqual(new Set(['soveng/heartbeat', 'constructor', 'NEW/Repo']));
});

test('deselects canonical and aliased spellings using the same repo chip', () => {
  const aliases = { 'old/heartbeat': 'soveng/heartbeat' };
  const selected = new Set(['old/heartbeat', 'soveng/heartbeat', 'soveng/website']);
  expect(toggleRepoSelection(selected, 'soveng/heartbeat', aliases)).toEqual(
    new Set(['soveng/website']),
  );
  expect(toggleRepoSelection(new Set(['old/heartbeat']), 'soveng/heartbeat', aliases)).toBeNull();
  expect(toggleRepoSelection(null, 'soveng/heartbeat', aliases)).toEqual(
    new Set(['soveng/heartbeat']),
  );
});

test('old repo query names match canonical chips and rows within selected groups', () => {
  const aliases = { 'old/Heartbeat': 'soveng/heartbeat' };
  const groups = { active: ['soveng/heartbeat', 'soveng/website'], website: ['soveng/website'] };
  const groupRepos = reposInGroups(groups, new Set(['active']));
  const matchingRepos = matchRepoNames(repoNames, groupRepos, 'old/heart', aliases);
  const repoSelection = resolveRepoSelection(new Set(['old/Heartbeat']), aliases);

  expect(matchingRepos).toEqual(new Set(['soveng/heartbeat']));
  expect(
    filterEvents(events, {
      matchingRepos,
      repoSelection,
      typeSelection: null,
      actorSelection: null,
    }).map(({ id }) => id),
  ).toEqual(['soveng/heartbeat:commit:1']);
  expect(
    matchRepoNames(repoNames, reposInGroups(groups, new Set(['website'])), 'old/heart', aliases),
  ).toEqual(new Set());
});
