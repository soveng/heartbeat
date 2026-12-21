import { describe, expect, test } from 'bun:test';
import { CurrentDatasetSchema, DatasetSchema, snapshotAge } from '../src/types';

const generatedAt = '2026-01-01T00:00:00.000Z';
const legacy = { generatedAt, windowDays: 90, repos: ['a/b'], events: [] };
const catalog = {
  source: 'local',
  projectCount: 1,
  skippedLinkCount: 0,
  emptyGroups: [],
  groupCounts: { SEC: 1 },
};
const coverage = {
  requested: 1,
  successful: 1,
  missing: 0,
  failed: 0,
  unattempted: 0,
  ownersRequested: 1,
  ownersResolved: 1,
  sampled: true,
  capped: { commits: 0, pullRequests: 0, issues: 0, releases: 0 },
  omittedFuture: 0,
} as const;
const current = { ...legacy, groups: { SEC: legacy.repos }, catalog, coverage };

describe('snapshot coverage', () => {
  test('accepts legacy snapshots for reading and complete quiet snapshots for publication', () => {
    expect(DatasetSchema.parse(legacy).coverage).toBeUndefined();
    expect(CurrentDatasetSchema.safeParse(legacy).success).toBeFalse();
    expect(CurrentDatasetSchema.parse(current)).toEqual(current);
  });

  test('rejects inconsistent counts, unknown repos and missing sampling', () => {
    for (const change of [
      { requested: 2 },
      { successful: 0 },
      { missing: 1 },
      { failed: 1 },
      { unattempted: 1 },
      { ownersResolved: 0 },
      { sampled: undefined },
      { capped: { commits: 2, pullRequests: 0, releases: 0, issues: 0 } },
      { requested: 0, successful: 0 },
    ]) {
      expect(
        DatasetSchema.safeParse({ ...current, coverage: { ...coverage, ...change } }).success,
      ).toBeFalse();
    }
    for (const change of [
      { repos: ['other/repo'] },
      { aliases: { 'x/y': 'absent/repo' }, coverage: { ...coverage, requested: 2, successful: 2 } },
      { canonicalNames: { 'x/y': 'absent/repo' } },
      { canonicalNames: { 'A/B': 'a/b' } },
      { canonicalNames: { invalid: 'a/b' } },
      { repos: [] },
      { catalog: undefined },
      { groups: {} },
      { generatedAt: '2026-02-30T00:00:00Z' },
    ]) {
      expect(CurrentDatasetSchema.safeParse({ ...current, ...change }).success).toBeFalse();
    }
  });
});

test('freshness includes twelve hours but rejects future or invalid generation', () => {
  const now = Date.parse('2026-01-01T12:00:00Z');
  expect(snapshotAge(generatedAt, now)).toBe('fresh');
  expect(snapshotAge(generatedAt, now + 1)).toBe('stale');
  expect(snapshotAge('2026-01-01T12:00:00.001Z', now)).toBe('future');
  expect(snapshotAge('2026-02-30T00:00:00Z', now)).toBe('invalid');
});

test('publication requires complete group membership and connection counts', () => {
  for (const change of [
    { groups: {}, catalog: { ...catalog, groupCounts: {} } },
    { groups: { SEC: ['a/b', 'a/b'] }, catalog: { ...catalog, groupCounts: { SEC: 2 } } },
    { coverage: { ...coverage, capped: undefined } },
    { coverage: { ...coverage, omittedFuture: undefined } },
  ]) {
    expect(CurrentDatasetSchema.safeParse({ ...current, ...change }).success).toBeFalse();
    expect(DatasetSchema.safeParse({ ...current, ...change }).success).toBeFalse();
  }
});

test('reader and publication agree on identities, links, dates and order', () => {
  const event = {
    repo: 'a/b',
    type: 'commit',
    id: 'a/b:commit:1',
    timestamp: generatedAt,
    actor: 'u',
    title: 'x',
    url: 'https://github.com/a/b/commit/1',
    shortId: '1',
  };
  const second = { ...event, id: 'a/b:commit:2', url: 'https://github.com/new/name/commit/2' };
  expect(DatasetSchema.safeParse({ ...current, events: [event, second] }).success).toBeTrue();
  expect(
    CurrentDatasetSchema.safeParse({ ...current, events: [event, second] }).success,
  ).toBeTrue();
  for (const events of [
    [{ ...event, id: 'wrong' }],
    [{ ...event, id: 'a/b:commit:' }],
    [{ ...event, url: '' }],
    [{ ...event, url: 'https://github.com.example.test/a/b/commit/1' }],
    [{ ...event, url: 'http://github.com/a/b/commit/1' }],
    [{ ...event, timestamp: '2026-01-01T00:00:00.001Z' }],
    [{ ...event, timestamp: '2025-01-01T00:00:00Z' }],
    [second, event],
    [event, event],
    [{ ...event, timestamp: '2025-12-31T23:59:59Z' }, second],
  ]) {
    expect(CurrentDatasetSchema.safeParse({ ...current, events }).success).toBeFalse();
    expect(DatasetSchema.safeParse({ ...current, events }).success).toBeFalse();
  }
});
