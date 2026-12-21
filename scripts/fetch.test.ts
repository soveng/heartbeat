import { describe, expect, test } from 'bun:test';
import { UnhealthyFetchError, writeSnapshot, buildDatasetFromConfig, getToken } from './fetch';
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { CurrentDatasetSchema } from '../src/types';
import { RefreshError, StopRefresh } from './refreshError';
import type { FetchedActivity } from './events';
import type { RepoGroupConfig } from './repoSources';

const generatedAt = new Date('2026-05-10T00:00:00Z');

const config: RepoGroupConfig = {
  repos: ['owner/a', 'owner/b'],
  groups: { 'SEC-01': ['owner/a', 'owner/b'] },
  emptyGroups: ['SEC-00'],
  skippedLinkCount: 0,
  gitlabLinkCount: 0,
  source: 'test',
  ownerCount: 0,
  projectCount: 2,
};

function activity(repo: string, timestamp: string): FetchedActivity {
  return {
    repo,
    capped: [],
    commits: [
      {
        oid: `${repo}-commit`,
        abbreviatedOid: 'abc1234',
        committedDate: timestamp,
        messageHeadline: `commit for ${repo}`,
        url: `https://github.com/${repo}/commit/abc1234`,
        author: { user: { login: 'alice' }, name: 'Alice' },
      },
    ],
    pullRequests: [],
    issues: [],
    releases: [],
  };
}

describe('getToken', () => {
  test('requires a GitHub token and accepts GH_TOKEN fallback', () => {
    expect(() => getToken({})).toThrow('GITHUB_TOKEN (or GH_TOKEN) is required');
    expect(getToken({ GH_TOKEN: 'fallback' })).toBe('fallback');
    expect(getToken({ GITHUB_TOKEN: ' ', GH_TOKEN: 'fallback' })).toBe('fallback');
    expect(getToken({ GITHUB_TOKEN: 'primary', GH_TOKEN: 'fallback' })).toBe('primary');
  });
});

const active = (repo: string) => activity(repo, '2026-05-09T00:00:00Z');

describe('buildDatasetFromConfig', () => {
  test('reports distinct request positions without logging repo names or raw errors', async () => {
    for (const [index, missing] of config.repos.entries()) {
      await expect(
        buildDatasetFromConfig(config, {
          generatedAt,
          fetchActivity: async (repo) => (repo === missing ? null : active(repo)),
        }),
      ).rejects.toThrow(`Activity #${index + 1}: Repository not found or inaccessible`);
    }
    const repos = Array.from({ length: 8 }, (_, i) => 'marker/project' + i);
    await expect(
      buildDatasetFromConfig(
        { ...config, repos },
        {
          generatedAt,
          fetchActivity: async (repo) => {
            switch (repos.indexOf(repo)) {
              case 0:
                throw new RefreshError('GitHub GraphQL error');
              case 3:
                throw new Error('marker');
              case 4:
                throw new RefreshError('GitHub HTTP 502');
              case 5:
                throw new StopRefresh('GitHub rate limit retry after 60s');
              default:
                return null;
            }
          },
        },
      ),
    ).rejects.toMatchObject({
      message:
        'Incomplete refresh (0/8 successful, 2 missing, 4 failed, 2 unattempted). ' +
        'Activity #1: GitHub GraphQL error. Activity #2: Repository not found or inaccessible. ' +
        'Activity #4: Refresh failed. Activity #6: GitHub rate limit retry after 60s',
    });
  });

  test('requires complete coverage for all sixteen pairs', async () => {
    const states = ['active', 'quiet', 'missing', 'error'];
    for (const a of states)
      for (const b of states) {
        const answers = [a, b];
        const run = buildDatasetFromConfig(config, {
          generatedAt,
          fetchActivity: async (repo) => {
            switch (answers[config.repos.indexOf(repo)]) {
              case 'missing':
                return null;
              case 'error':
                throw new Error('private marker');
              case 'quiet':
                return activity(repo, '2025-01-01T00:00:00Z');
              default:
                return active(repo);
            }
          },
        });
        const missing = answers.filter((s) => s === 'missing').length;
        const failed = answers.filter((s) => s === 'error').length;
        if (missing || failed) {
          await expect(run).rejects.toBeInstanceOf(UnhealthyFetchError);
          await expect(run).rejects.toMatchObject({
            health: {
              requested: 2,
              successful: 2 - missing - failed,
              missing,
              failed,
              unattempted: 0,
            },
          });
        } else {
          const dataset = await run;
          expect(dataset.events.map((e) => e.repo)).toEqual(
            config.repos.filter((_, i) => answers[i] === 'active'),
          );
          expect(dataset.coverage).toMatchObject({ requested: 2, successful: 2, sampled: true });
          expect(dataset.catalog.groupCounts).toEqual({ 'SEC-00': 0, 'SEC-01': 2 });
        }
      }
  });

  test('includes exact window boundaries and excludes outside timestamps', async () => {
    const dataset = await buildDatasetFromConfig(config, {
      generatedAt,
      fetchActivity: async (repo) => {
        const response = active(repo);
        const commit = response.commits[0];
        response.commits =
          repo === 'owner/b'
            ? []
            : [
                ['old', '2026-02-08T23:59:59.999Z'],
                ['lower', '2026-02-09T00:00:00Z'],
                ['upper', '2026-05-10T00:00:00Z'],
                ['future', '2026-05-10T00:00:00.001Z'],
                ['b', '2026-05-09T00:00:00Z'],
                ['a', '2026-05-09T01:00:00+01:00'],
                ['fractional', '2026-05-09T00:00:00.123Z'],
              ].map(([oid, committedDate]) => ({ ...commit, oid, committedDate }));
        return response;
      },
    });
    expect(dataset.events.map((e) => e.id)).toEqual(
      ['upper', 'fractional', 'a', 'b', 'lower'].map((oid) => 'owner/a:commit:' + oid),
    );
    expect(dataset.events[2].timestamp).toBe('2026-05-09T00:00:00.000Z');
    expect(dataset.coverage.omittedFuture).toBe(1);
    await expect(
      buildDatasetFromConfig(config, {
        generatedAt,
        fetchActivity: async (repo) => activity(repo, 'bad date'),
      }),
    ).rejects.toMatchObject({ health: { failed: 2, successful: 0 } });
  });

  test('rejects zero requests and counts conversion failure exactly once', async () => {
    await expect(
      buildDatasetFromConfig(
        { ...config, repos: [] },
        { generatedAt, fetchActivity: async () => null },
      ),
    ).rejects.toBeInstanceOf(UnhealthyFetchError);
    await expect(
      buildDatasetFromConfig(config, {
        generatedAt,
        fetchActivity: async (repo) => {
          const response = active(repo);
          if (repo === 'owner/b') response.commits = JSON.parse('[null]');
          return response;
        },
      }),
    ).rejects.toMatchObject({ health: { requested: 2, successful: 1, failed: 1, unattempted: 0 } });
  });

  test('accounts for unattempted requests on quota or deadline', async () => {
    await expect(
      buildDatasetFromConfig(config, {
        generatedAt,
        fetchActivity: async () => {
          throw new StopRefresh('quota');
        },
      }),
    ).rejects.toMatchObject({ health: { successful: 0, failed: 1, unattempted: 1 } });
    await expect(
      buildDatasetFromConfig(config, {
        generatedAt,
        signal: AbortSignal.abort(),
        fetchActivity: async () => null,
      }),
    ).rejects.toMatchObject({ health: { failed: 0, missing: 0, unattempted: 2 } });
  });
});

test('preserves prior bytes on interruption and replaces them on recovery', async () => {
  const dir = await mkdtemp(tmpdir() + '/refresh-');
  const path = dir + '/events.json';
  const build = (when: Date) =>
    buildDatasetFromConfig(config, {
      generatedAt: when,
      fetchActivity: async (repo) => active(repo),
    });
  try {
    const first = await build(generatedAt);
    await writeSnapshot(path, first);
    const bytes = await readFile(path, 'utf8');
    const second = await build(new Date('2026-05-11T00:00:00Z'));
    await expect(writeSnapshot(path, second, AbortSignal.abort())).rejects.toThrow();
    expect(await readFile(path, 'utf8')).toBe(bytes);
    expect(await readdir(dir)).toEqual(['events.json']);
    await writeSnapshot(path, second);
    expect(JSON.parse(await readFile(path, 'utf8'))).toEqual(second);
    await writeFile(dir + '/.events.json.interrupted.tmp', 'orphan');
    await expect(writeSnapshot(path, first)).rejects.toThrow('Unfinished snapshot');
    expect(JSON.parse(await readFile(path, 'utf8'))).toEqual(second);
  } finally {
    await rm(dir, { recursive: true });
  }
});

test('merges transferred names across groups without changing historical IDs', async () => {
  const first = 'contextvm/ts-sdk';
  const second = 'pablof7z/tenex';
  const sdk = 'ContextVM/sdk';
  const tenex = 'tenex-chat/tenex';
  const repos = [sdk, first, second, tenex, tenex.toUpperCase()];
  const dataset = await buildDatasetFromConfig(
    {
      ...config,
      repos,
      groups: { 'SEC-01': [first, second], other: [sdk, tenex, tenex.toUpperCase()] },
    },
    {
      generatedAt,
      fetchActivity: async (repo) => {
        const response = active(repo === first || repo === sdk ? sdk : tenex);
        response.commits[0].oid = 'abc';
        response.commits.push({ ...response.commits[0] });
        response.capped = ['commits'];
        return response;
      },
    },
  );
  expect(dataset.repos).toEqual([first, second]);
  expect(dataset.aliases).toEqual({ [sdk]: first, [tenex]: second, [tenex.toUpperCase()]: second });
  expect(dataset.canonicalNames).toBeUndefined();
  expect(dataset.coverage).toMatchObject({ requested: 5, successful: 5, capped: { commits: 2 } });
  expect(dataset.groups).toEqual({ 'SEC-01': [first, second], other: [first, second] });
  expect(dataset.catalog.groupCounts.other).toBe(2);
  expect(dataset.events.map((e) => e.id)).toEqual([
    'contextvm/ts-sdk:commit:abc',
    'pablof7z/tenex:commit:abc',
  ]);
  expect(dataset.events[0].url).toContain('ContextVM/sdk');
  expect(CurrentDatasetSchema.safeParse(dataset).success).toBe(true);
  expect(
    CurrentDatasetSchema.safeParse({
      ...dataset,
      aliases: { ...dataset.aliases, [tenex.toUpperCase()]: first },
    }).success,
  ).toBe(false);
});

test('records a current name for a lone historical request, even when quiet', async () => {
  const dataset = await buildDatasetFromConfig(config, {
    generatedAt,
    fetchActivity: async (repo) =>
      repo === 'owner/a' ? active('New/Name') : { ...active('New/Quiet'), commits: [] },
  });
  expect(dataset.canonicalNames).toEqual({ 'New/Name': 'owner/a', 'New/Quiet': 'owner/b' });
  expect(dataset.aliases).toBeUndefined();
  expect(dataset.repos).toEqual(config.repos);
  expect(dataset.coverage.requested).toBe(2);
  expect(dataset.events.map((event) => event.id)).toEqual(['owner/a:commit:New/Name-commit']);
});

test('merges identical and shifted alias pages with one cap per repository', async () => {
  for (const shift of [0, 1]) {
    const dataset = await buildDatasetFromConfig(config, {
      generatedAt,
      fetchActivity: async (repo, limits) => {
        expect(limits).toEqual({ commits: 100, prs: 50, issues: 50, releases: 20 });
        const response = active('owner/b');
        response.capped = ['commits'];
        response.commits = Array.from({ length: limits.commits }, (_, index) => ({
          ...response.commits[0],
          oid: String(index + (repo === 'owner/b' ? shift : 0)),
        }));
        return response;
      },
    });
    expect(dataset.repos).toEqual(['owner/a']);
    expect(dataset.coverage).toMatchObject({ requested: 2, successful: 2, capped: { commits: 1 } });
    expect(dataset.events).toHaveLength(100 + shift);
    expect(new Set(dataset.events.map((event) => event.id)).size).toBe(100 + shift);
  }
});

test('rejects conflicting events for the same canonical identity', async () => {
  await expect(
    buildDatasetFromConfig(config, {
      generatedAt,
      fetchActivity: async (repo) => {
        const response = active('owner/project');
        response.commits[0].messageHeadline = repo;
        return response;
      },
    }),
  ).rejects.toThrow('Conflicting records');
});
