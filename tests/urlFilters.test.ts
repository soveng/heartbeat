import { expect, test } from 'bun:test';
import { emptyFilters, parseUrlFilters, serializeUrlFilters } from '../src/lib/urlFilters';

test('reads legacy comma lists and escaped values', () => {
  const filters = parseUrlFilters(
    '?groups=SEC-01,,unknown,SEC-01&repos=org%2Fone,other%2Ftwo&types=commit&devs=A%2BB&q=+FIPS+',
  );

  expect(filters).toEqual({
    ...emptyFilters,
    groups: new Set(['SEC-01', 'unknown']),
    repos: new Set(['org/one', 'other/two']),
    types: new Set(['commit']),
    devs: new Set(['A+B']),
    q: ' FIPS ',
  });
  expect(parseUrlFilters('?groups=&repos=,,')).toEqual(emptyFilters);
  expect(parseUrlFilters('?v=1&groups=one,two&groups=ignored,duplicate').groups).toEqual(
    new Set(['one', 'two']),
  );
});

test('writes comma and literal selection values with versioned keys', () => {
  const url = serializeUrlFilters(
    'https://example.test/b/?groups=One,Two&repos=Org%2FRepo&x=one&x=two&v=1#day',
    { groups: new Set(['One, Two', ' Space ', '']), devs: new Set(['A+B', 'Example, Alex']) },
  );

  expect(url.searchParams.has('groups')).toBe(false);
  expect(url.searchParams.getAll('groups-v1')).toEqual(['One, Two', ' Space ', '']);
  expect(url.searchParams.getAll('devs-v1')).toEqual(['A+B', 'Example, Alex']);
  expect(url.searchParams.getAll('x')).toEqual(['one', 'two']);
  expect(url.hash).toBe('#day');
  expect(parseUrlFilters(url.search)).toEqual({
    ...emptyFilters,
    groups: new Set(['One, Two', ' Space ', '']),
    repos: new Set(['Org/Repo']),
    devs: new Set(['A+B', 'Example, Alex']),
  });

  const edited = serializeUrlFilters(url.href, { groups: new Set(['One', 'Two']) });
  expect(edited.searchParams.has('groups-v1')).toBe(false);
  expect(edited.searchParams.get('groups')).toBe('One,Two');
  expect(edited.searchParams.getAll('devs-v1')).toEqual(['A+B', 'Example, Alex']);
  expect(serializeUrlFilters(edited.href, emptyFilters).href).toBe(
    'https://example.test/b/?x=one&x=two&v=1#day',
  );
});

test('edits one filter without dropping other URL state', () => {
  const url = serializeUrlFilters('https://example.test/b/?repos=Org%2FRepo&x=one&x=two#day', {
    devs: new Set(['A+B', 'New Name']),
  });

  expect(url.pathname).toBe('/b/');
  expect(url.searchParams.getAll('x')).toEqual(['one', 'two']);
  expect(url.hash).toBe('#day');
  expect(parseUrlFilters(url.search).devs).toEqual(new Set(['A+B', 'New Name']));
  expect(parseUrlFilters(url.search).repos).toEqual(new Set(['Org/Repo']));
});

test('drops empty selections and resets only filter parameters', () => {
  const href =
    'https://example.test/?groups=missing&repos=known&devs=a&types=commit&q=abc&day=2026-04-01&x=1#day';
  const deselected = serializeUrlFilters(href, { groups: new Set() });
  expect(deselected.searchParams.has('groups')).toBe(false);
  expect(deselected.searchParams.get('repos')).toBe('known');

  const reset = serializeUrlFilters(href, emptyFilters);
  expect(reset.href).toBe('https://example.test/?x=1#day');
});

test('round-trips a valid UTC day without changing other URL state', () => {
  const href =
    'https://example.test/b/?groups=SEC-01&repos=Org%2FRepo&types=commit&devs-v1=Example%2C+Alex&q=org&x=one&x=two#day';
  const selected = serializeUrlFilters(href, { day: '2024-02-29' });
  expect(parseUrlFilters(selected.search)).toEqual({
    ...parseUrlFilters(new URL(href).search),
    day: '2024-02-29',
  });
  expect(serializeUrlFilters(selected.href, { day: null }).href).toBe(href);
  for (const day of ['2026-02-29', '2026-04-31', '2026-2-01', '2026-02-01T00:00:00Z', '']) {
    expect(parseUrlFilters(`?day=${day}`).day).toBeNull();
  }
});
