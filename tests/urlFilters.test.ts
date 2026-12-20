import { expect, test } from 'bun:test';
import { emptyFilters, parseUrlFilters, serializeUrlFilters } from '../src/lib/urlFilters';

test('reads legacy comma lists and escaped values', () => {
  const filters = parseUrlFilters(
    '?groups=SEC-01,,unknown,SEC-01&repos=org%2Fone,other%2Ftwo&types=commit&devs=A%2BB&q=+FIPS+',
  );

  expect(filters).toEqual({
    groups: new Set(['SEC-01', 'unknown']),
    repos: new Set(['org/one', 'other/two']),
    types: new Set(['commit']),
    devs: new Set(['A+B']),
    q: ' FIPS ',
  });
  expect(parseUrlFilters('?groups=&repos=,,')).toEqual(emptyFilters);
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
  const href = 'https://example.test/?groups=missing&repos=known&devs=a&types=commit&q=abc&x=1#day';
  const deselected = serializeUrlFilters(href, { groups: new Set() });
  expect(deselected.searchParams.has('groups')).toBe(false);
  expect(deselected.searchParams.get('repos')).toBe('known');

  const reset = serializeUrlFilters(href, emptyFilters);
  expect(reset.href).toBe('https://example.test/?x=1#day');
});
