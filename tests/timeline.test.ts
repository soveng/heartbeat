import { describe, expect, test } from 'bun:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { INITIAL_VISIBLE_EVENTS, Timeline } from '../src/components/Timeline';
import { countEventsByDay, filterKey, timelinePage } from '../src/lib/timelinePage';
import type { Event } from '../src/types';

function eventAt(index: number): Event {
  return {
    id: `soveng/heartbeat:commit:${index}`,
    repo: 'soveng/heartbeat',
    type: 'commit',
    timestamp: '2026-05-09T00:00:00Z',
    actor: 'alice',
    title: `event ${index}`,
    url: `https://github.com/soveng/heartbeat/commit/${index}`,
    shortId: String(index),
  };
}

describe('Timeline', () => {
  test('caps the initial rendered event rows and exposes a show more control', () => {
    const events = Array.from({ length: INITIAL_VISIBLE_EVENTS + 1 }, (_, index) => eventAt(index));

    const html = renderToStaticMarkup(React.createElement(Timeline, { events, filterKey: '' }));

    expect(html).toContain(`event ${INITIAL_VISIBLE_EVENTS - 1}`);
    expect(html).not.toContain(`event ${INITIAL_VISIBLE_EVENTS}`);
    expect(html).toContain('Show 1 more');
    expect(html.indexOf('Skip to load more')).toBeLessThan(html.indexOf('data-event-title'));
    expect(html).toContain('Skip to load more');
    expect(html).toContain(`${INITIAL_VISIBLE_EVENTS.toLocaleString()} of ${events.length}`);
    expect(html).toContain(`>${INITIAL_VISIBLE_EVENTS}/${events.length}</span>`);
    expect(html.match(/role="status"/g)).toHaveLength(1);
  });

  test('does not show the control when all rows are visible', () => {
    const html = renderToStaticMarkup(
      React.createElement(Timeline, { events: [eventAt(0)], filterKey: '' }),
    );

    expect(html).toContain('event 0');
    expect(html).not.toContain('Show 1 more');
    expect(html).not.toContain('Skip to load more');
  });
});

test('keeps full UTC day totals when a page ends mid-day', () => {
  const events = [
    eventAt(1),
    { ...eventAt(2), timestamp: '2026-05-08T20:00:00-04:00' },
    { ...eventAt(3), timestamp: '2026-05-08T12:00:00Z' },
  ];
  const totals = countEventsByDay(events);
  const firstPage = timelinePage(events, totals, 1);
  const expanded = timelinePage(events, totals, 3);

  expect(firstPage).toMatchObject([{ date: '2026-05-09', shown: 1, total: 2 }]);
  expect(expanded).toMatchObject([
    { date: '2026-05-09', shown: 2, total: 2 },
    { date: '2026-05-08', shown: 1, total: 1 },
  ]);
  expect(expanded.flatMap((day) => day.events.map((event) => event.id))).toEqual([
    'soveng/heartbeat:commit:1',
    'soveng/heartbeat:commit:2',
    'soveng/heartbeat:commit:3',
  ]);
});

test('paging identity ignores selection order and preserves active empty group unions', () => {
  const base = {
    matchingRepos: null,
    repoSelection: null,
    typeSelection: null,
    actorSelection: null,
  };
  expect(filterKey({ ...base, actorSelection: new Set(['alice', 'bob']) })).toBe(
    filterKey({ ...base, actorSelection: new Set(['bob', 'alice']) }),
  );
  expect(filterKey({ ...base, matchingRepos: new Set() })).not.toBe(filterKey(base));
  expect(filterKey(base, '2026-05-09')).not.toBe(filterKey(base, '2026-05-08'));
  expect(filterKey(base, '2026-05-09')).not.toBe(filterKey(base));
});

test('uses the short ID and describes an unknown developer when activity has no title or actor', () => {
  const event = { ...eventAt(0), title: ' ', actor: '', shortId: 'abc0123' };
  const html = renderToStaticMarkup(
    React.createElement(Timeline, { events: [event], filterKey: '' }),
  );
  expect(html).toContain('aria-label="commit: abc0123"');
  expect(html).toContain('>unknown</span>');
  expect(html).not.toContain('aria-label="Filter by developer ');
});

test('labels GitLab merge-request rows with their provider terminology', () => {
  const event = {
    ...eventAt(0),
    type: 'pr_merged',
    repo: 'gitlab.com/team/subgroup/repo',
  } as const;
  const html = renderToStaticMarkup(
    React.createElement(Timeline, { events: [event], filterKey: '' }),
  );
  expect(html).toContain('aria-label="MR merged: event 0"');
});
