import { expect, spyOn, test } from 'bun:test';
import { mkdir, mkdtemp, readdir, readFile, rm, unlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { CurrentDatasetSchema, REQUEST_LIMITS } from '../src/types';
import { buildDatasetFromConfig, buildSnapshotPair, writeSnapshot, writeSnapshots } from './fetch';
import { fetchRepoActivity } from './github';
import { fetchGitLabActivity } from './gitlab';
import { requestBudget } from './refreshError';
import { buildRepoGroupsFromProjects } from './repoSources';

const repo = 'gitlab.com/Old/Hashpool';
const scope = 'gitlab.com/New/Nested/Hashpool';
const date = '2026-05-09T00:00:00Z';
const generatedAt = new Date('2026-05-10T00:00:00Z');
const sha = 'a'.repeat(40);
const publicProject = { id: 13, path_with_namespace: 'New/Nested/Hashpool', visibility: 'public' };
const author = { username: 'alice' };
const item = { iid: 1, title: 'Item', author, created_at: date, closed_at: date };
const commit = {
  id: sha,
  short_id: 'aaaaaaaa',
  title: 'Commit',
  author_name: 'Alice Smith',
  author_email: 'omit@example.invalid',
  committed_date: date,
};
const release = {
  tag_name: 'release/v1',
  name: 'Named release',
  released_at: date,
  author,
};

test('collects bounded public GitLab activity and normalizes its event records', async () => {
  const request = spyOn(globalThis, 'fetch')
    .mockRejectedValue(new Error('unplanned endpoint'))
    .mockResolvedValueOnce(Response.json(publicProject))
    .mockResolvedValueOnce(Response.json([commit], { headers: { 'X-Next-Page': '2' } }))
    .mockResolvedValueOnce(
      Response.json([
        { ...item, state: 'merged', merged_at: date, merge_user: { username: 'bob' } },
        { ...item, iid: 2, state: 'closed', merged_at: null },
      ]),
    )
    .mockResolvedValueOnce(Response.json([{ ...item, state: 'closed', confidential: false }]))
    .mockResolvedValueOnce(
      Response.json([release, { ...release, tag_name: 'v2', released_at: '2026-06-01T00:00:00Z' }]),
    );
  try {
    const config = await buildRepoGroupsFromProjects(
      [{ name: 'GitLab', link: 'https://' + repo }],
      async () => [],
    );
    const dataset = await buildDatasetFromConfig(config, {
      generatedAt,
      fetchActivity: fetchGitLabActivity,
    });
    expect(dataset.canonicalNames).toEqual({ [scope]: repo });
    expect(dataset.coverage).toMatchObject({
      successful: 1,
      capped: { commits: 1 },
      omittedFuture: 1,
    });
    expect(dataset.events.map(({ id, actor }) => [id, actor])).toEqual([
      [repo + ':commit:' + sha, 'Alice Smith'],
      [repo + ':issue_closed:1', 'alice'],
      [repo + ':issue_opened:1', 'alice'],
      [repo + ':pr_closed:2', 'alice'],
      [repo + ':pr_merged:1', 'bob'],
      [repo + ':pr_opened:1', 'alice'],
      [repo + ':pr_opened:2', 'alice'],
      [repo + ':release:release/v1', 'alice'],
    ]);
    expect(dataset.events.at(-1)?.url).toBe('https://' + scope + '/-/releases/release%2Fv1');
    expect(JSON.stringify(dataset)).not.toContain('omit@example.invalid');
    expect(
      request.mock.calls.map(([url]) =>
        String(url).replace('https://gitlab.com/api/v4/projects/', ''),
      ),
    ).toEqual([
      'Old%2FHashpool',
      '13/repository/commits?per_page=100',
      '13/merge_requests?per_page=50&scope=all&state=all&order_by=updated_at&sort=desc',
      '13/issues?per_page=50&scope=all&state=all&order_by=updated_at&sort=desc&confidential=false',
      '13/releases?per_page=20&order_by=released_at&sort=desc',
    ]);
    for (const [index, [, options]] of request.mock.calls.entries()) {
      expect(options?.redirect).toBe(index === 0 ? 'manual' : 'error');
      expect([...new Headers(options?.headers)]).toEqual([['accept', 'application/json']]);
    }
    const badLink = {
      ...dataset,
      events: dataset.events.map((event) => ({
        ...event,
        url: 'https://github.com/Old/Hashpool/commit/' + sha,
      })),
    };
    expect(CurrentDatasetSchema.safeParse(badLink).success).toBe(false);
  } finally {
    request.mockRestore();
  }
});

test('requires explicit public metadata before requesting any activity', async () => {
  const request = spyOn(globalThis, 'fetch').mockRejectedValue(new Error('unexpected'));
  try {
    for (const response of [
      { ...publicProject, visibility: 'private' },
      { ...publicProject, visibility: 'internal' },
      { id: publicProject.id, path_with_namespace: publicProject.path_with_namespace },
      { ...publicProject, path_with_namespace: 'invalid/../escape' },
    ]) {
      request.mockResolvedValueOnce(Response.json(response));
      await expect(fetchGitLabActivity(repo, REQUEST_LIMITS)).rejects.toThrow(
        'Expected valid public GitLab project',
      );
    }
    request.mockResolvedValueOnce(new Response(null, { status: 404 }));
    await expect(fetchGitLabActivity(repo, REQUEST_LIMITS)).resolves.toBeNull();
    expect(request.mock.calls.map(([url]) => url)).toEqual(
      Array(5).fill('https://gitlab.com/api/v4/projects/Old%2FHashpool'),
    );
  } finally {
    request.mockRestore();
  }
});

test('reports full pages as possibly capped when GitLab omits pagination headers', async () => {
  const request = spyOn(globalThis, 'fetch')
    .mockResolvedValueOnce(Response.json(publicProject))
    .mockResolvedValueOnce(Response.json([commit]))
    .mockResolvedValueOnce(Response.json([]))
    .mockResolvedValueOnce(Response.json([]))
    .mockResolvedValueOnce(Response.json([]));
  try {
    const result = await fetchGitLabActivity(repo, { ...REQUEST_LIMITS, commits: 1 });
    expect(result?.capped).toEqual(['commits']);
  } finally {
    request.mockRestore();
  }
});

test('merges GitLab aliases across groups and preserves the matching GitHub identity', async () => {
  const github = 'Old/Hashpool';
  const config = await buildRepoGroupsFromProjects(
    [
      { name: 'GitHub', cohort: 'one', link: 'https://github.com/' + github },
      { name: 'Historical GitLab', cohort: 'one', link: 'https://' + repo },
      { name: 'Current GitLab', cohort: 'two', link: 'https://' + scope },
    ],
    async () => [],
  );
  const request = spyOn(globalThis, 'fetch').mockRejectedValue(new Error('unexpected fetch'));
  try {
    for (let i = 0; i < 2; i++) {
      request
        .mockResolvedValueOnce(Response.json(publicProject))
        .mockResolvedValueOnce(Response.json([commit]))
        .mockResolvedValueOnce(Response.json([]))
        .mockResolvedValueOnce(Response.json([]))
        .mockResolvedValueOnce(Response.json([]));
    }
    const { full: dataset, github: compatibility } = await buildSnapshotPair(config, {
      generatedAt,
      fetchActivity: (name, limits) =>
        name.startsWith('gitlab.com/')
          ? fetchGitLabActivity(name, limits)
          : Promise.resolve({
              repo: github,
              capped: [],
              commits: [
                {
                  oid: sha,
                  abbreviatedOid: commit.short_id,
                  committedDate: date,
                  messageHeadline: commit.title,
                  author: { user: null, name: commit.author_name },
                  url: 'https://github.com/' + github + '/commit/' + sha,
                },
              ],
              pullRequests: [],
              issues: [],
              releases: [],
            }),
    });
    expect(dataset.groups).toEqual({ one: [repo, github], two: [repo] });
    expect(dataset.aliases).toEqual({ [scope]: repo });
    expect(dataset.canonicalNames).toBeUndefined();
    expect(dataset.events.map((event) => event.id)).toEqual([
      github + ':commit:' + sha,
      repo + ':commit:' + sha,
    ]);
    expect(dataset.coverage).toMatchObject({ requested: 3, successful: 3 });
    expect(compatibility.generatedAt).toBe(dataset.generatedAt);
    expect(compatibility.repos).toEqual([github]);
    expect(compatibility.groups).toEqual({ one: [github] });
    expect(compatibility.catalog).toMatchObject({
      skippedLinkCount: 2,
      groupCounts: { one: 1, two: 0 },
      emptyGroups: ['two'],
    });
    expect(compatibility.coverage).toMatchObject({ requested: 1, successful: 1 });
    expect(compatibility.events).toEqual([dataset.events[0]]);
    expect(compatibility.aliases).toBeUndefined();
    expect(
      CurrentDatasetSchema.safeParse({ ...dataset, aliases: { [scope]: github } }).success,
    ).toBe(false);
  } finally {
    request.mockRestore();
  }
});

test('stages both snapshots before committing either one', async () => {
  const dir = await mkdtemp(tmpdir() + '/snapshot-pair-');
  const first = dir + '/events-v2.json';
  const second = dir + '/events.json';
  const config = await buildRepoGroupsFromProjects(
    [{ name: 'GitHub', link: 'https://github.com/a/b' }],
    async () => [],
  );
  const { full } = await buildSnapshotPair(config, {
    generatedAt,
    fetchActivity: async () => ({
      repo: 'a/b',
      capped: [],
      commits: [],
      pullRequests: [],
      issues: [],
      releases: [],
    }),
  });
  try {
    await writeSnapshot(first, full);
    await writeSnapshot(second, full);
    const beforeFirst = await readFile(first, 'utf8');
    const beforeSecond = await readFile(second, 'utf8');
    const next = { ...full, generatedAt: '2026-05-11T00:00:00.000Z' };
    await expect(
      writeSnapshots([
        { path: first, dataset: next },
        { path: second + '/invalid', dataset: next },
      ]),
    ).rejects.toThrow();
    expect(await readFile(first, 'utf8')).toBe(beforeFirst);
    expect(await readFile(second, 'utf8')).toBe(beforeSecond);
    const blocked = dir + '/blocked.json';
    await mkdir(blocked);
    for (const firstExists of [true, false]) {
      if (!firstExists) await unlink(first);
      await expect(
        writeSnapshots([
          { path: first, dataset: next },
          { path: blocked, dataset: next },
        ]),
      ).rejects.toThrow();
      if (firstExists) expect(await readFile(first, 'utf8')).toBe(beforeFirst);
      else await expect(readFile(first, 'utf8')).rejects.toMatchObject({ code: 'ENOENT' });
      expect(await readFile(second, 'utf8')).toBe(beforeSecond);
      expect((await readdir(dir)).filter((name) => name.endsWith('.tmp'))).toEqual([]);
    }
    await writeSnapshots([
      { path: first, dataset: next },
      { path: second, dataset: next },
    ]);
    expect(JSON.parse(await readFile(first, 'utf8'))).toEqual(next);
    expect(JSON.parse(await readFile(second, 'utf8'))).toEqual(next);
  } finally {
    await rm(dir, { recursive: true });
  }
});

test('shares request budget with GitHub and never forwards its token to GitLab', async () => {
  const request = spyOn(globalThis, 'fetch')
    .mockRejectedValue(new Error('unexpected fetch'))
    .mockResolvedValueOnce(Response.json({ data: { repository: null } }))
    .mockResolvedValueOnce(Response.json(publicProject));
  try {
    const takeRequest = requestBudget(2);
    await expect(
      fetchRepoActivity('marker-token', 'Old/Hashpool', REQUEST_LIMITS, undefined, takeRequest),
    ).resolves.toBeNull();
    await expect(fetchGitLabActivity(repo, REQUEST_LIMITS, { takeRequest })).rejects.toThrow(
      'Refresh request budget exhausted',
    );
    expect(request).toHaveBeenCalledTimes(2);
    expect(new Headers(request.mock.calls[0][1]?.headers).get('authorization')).toBe(
      'Bearer marker-token',
    );
    const gitlabHeaders = new Headers(request.mock.calls[1][1]?.headers);
    expect([...gitlabHeaders]).toEqual([['accept', 'application/json']]);
    await expect(
      fetchGitLabActivity(repo, REQUEST_LIMITS, { signal: AbortSignal.abort() }),
    ).rejects.toThrow('GitLab project: Request cancelled or timed out');
    expect(request).toHaveBeenCalledTimes(2);
  } finally {
    request.mockRestore();
  }
});

test('blocks partial refresh and preserves previous bytes through each endpoint failure', async () => {
  const dir = await mkdtemp(tmpdir() + '/gitlab-refresh-');
  const path = dir + '/events.json';
  const config = await buildRepoGroupsFromProjects(
    [{ name: 'GitLab', link: 'https://' + repo }],
    async () => [],
  );
  const request = spyOn(globalThis, 'fetch').mockRejectedValue(new Error('unexpected fetch'));
  const collect = async () => {
    const dataset = await buildDatasetFromConfig(config, {
      generatedAt,
      fetchActivity: fetchGitLabActivity,
    });
    await writeSnapshot(path, dataset);
    return dataset;
  };
  try {
    request.mockResolvedValueOnce(Response.json(publicProject));
    for (let i = 0; i < 4; i++) request.mockResolvedValueOnce(Response.json([]));
    const quiet = await collect();
    expect(quiet.events).toEqual([]);
    const previous = await readFile(path, 'utf8');
    const endpoints = ['repository/commits', 'merge_requests', 'issues', 'releases'];
    for (const [index, endpoint] of endpoints.entries()) {
      request.mockClear();
      request.mockResolvedValueOnce(Response.json(publicProject));
      for (let i = 0; i < index; i++) request.mockResolvedValueOnce(Response.json([]));
      request.mockResolvedValueOnce(
        new Response('redacted-marker', { status: index === 3 ? 429 : 404 }),
      );
      await expect(collect()).rejects.toThrow(
        new RegExp('Activity #1: GitLab ' + endpoint + ': (HTTP 404|Rate limit)$'),
      );
      expect(request).toHaveBeenCalledTimes(index + 2);
      expect(await readFile(path, 'utf8')).toBe(previous);
    }
    request
      .mockResolvedValueOnce(Response.json(publicProject))
      .mockResolvedValueOnce(Response.json([{}]));
    await expect(collect()).rejects.toThrow('GitLab repository/commits: Invalid activity');
    expect(await readFile(path, 'utf8')).toBe(previous);
    request.mockRejectedValueOnce(new Error('redirected to https://example.invalid/token=marker'));
    await expect(collect()).rejects.toThrow(/GitLab project: Refresh failed$/);
    expect(await readFile(path, 'utf8')).toBe(previous);
  } finally {
    request.mockRestore();
    await rm(dir, { recursive: true });
  }
});

test('follows one budgeted metadata redirect to the same GitLab API project ID', async () => {
  const redirect = (location: string, status = 301) =>
    new Response(null, { status, headers: { location } });
  const request = spyOn(globalThis, 'fetch').mockRejectedValue(new Error('unexpected fetch'));
  try {
    for (const target of [
      'https://example.invalid/api/v4/projects/13',
      'https://user:secret@gitlab.com/api/v4/projects/13',
      'https://gitlab.com/api/v4/projects/13?token=marker',
      '/api/v4/projects/13/issues',
    ]) {
      request.mockClear();
      request.mockResolvedValueOnce(redirect(target));
      await expect(fetchGitLabActivity(repo, REQUEST_LIMITS)).rejects.toThrow(
        /GitLab project: Invalid project redirect$/,
      );
      expect(request).toHaveBeenCalledTimes(1);
    }
    for (const response of [
      redirect('/api/v4/projects/14', 308),
      Response.json({ ...publicProject, visibility: 'private' }),
      Response.json({ ...publicProject, id: 14 }),
    ]) {
      request.mockClear();
      request
        .mockResolvedValueOnce(redirect('/api/v4/projects/13', 308))
        .mockResolvedValueOnce(response);
      await expect(fetchGitLabActivity(repo, REQUEST_LIMITS)).rejects.toThrow(
        /GitLab (project: HTTP 308|project)$|Expected valid public GitLab project/,
      );
      expect(request).toHaveBeenCalledTimes(2);
    }
    request.mockClear();
    request.mockResolvedValueOnce(redirect('/api/v4/projects/13'));
    await expect(
      fetchGitLabActivity(repo, REQUEST_LIMITS, { takeRequest: requestBudget(1) }),
    ).rejects.toThrow('Refresh request budget exhausted');
    expect(request).toHaveBeenCalledTimes(1);

    request.mockResolvedValueOnce(redirect('https://gitlab.com/api/v4/projects/13', 308));
    request.mockResolvedValueOnce(Response.json(publicProject));
    for (let i = 0; i < 4; i++) request.mockResolvedValueOnce(Response.json([]));
    expect(
      (await fetchGitLabActivity(repo, REQUEST_LIMITS, { takeRequest: requestBudget(6) }))?.repo,
    ).toBe(scope);
    expect(request.mock.calls[2][0]).toBe('https://gitlab.com/api/v4/projects/13');
    expect(request.mock.calls[2][1]?.redirect).toBe('error');
    expect([...new Headers(request.mock.calls[2][1]?.headers)]).toEqual([
      ['accept', 'application/json'],
    ]);
  } finally {
    request.mockRestore();
  }
});

test('resolves an unreported merge timestamp with one budgeted detail request', async () => {
  const mr = { ...item, state: 'merged', closed_at: null, merged_at: null };
  const request = spyOn(globalThis, 'fetch').mockRejectedValue(new Error('unexpected fetch'));
  const list = () =>
    request
      .mockResolvedValueOnce(Response.json(publicProject))
      .mockResolvedValueOnce(Response.json([]))
      .mockResolvedValueOnce(Response.json([mr]));
  try {
    list();
    request.mockResolvedValueOnce(
      Response.json({ ...mr, merged_at: date, merge_user: { username: 'bob' } }),
    );
    request.mockResolvedValueOnce(Response.json([])).mockResolvedValueOnce(Response.json([]));
    const activity = await fetchGitLabActivity(repo, REQUEST_LIMITS, {
      takeRequest: requestBudget(6),
    });
    expect(activity?.pullRequests[0]).toMatchObject({ mergedAt: date, mergedBy: { login: 'bob' } });
    expect(request.mock.calls[3][0]).toBe('https://gitlab.com/api/v4/projects/13/merge_requests/1');

    for (const detail of [
      mr,
      { ...mr, iid: 2, merged_at: date },
      { ...mr, state: 'opened', merged_at: date },
    ]) {
      request.mockClear();
      list().mockResolvedValueOnce(Response.json(detail));
      await expect(fetchGitLabActivity(repo, REQUEST_LIMITS)).rejects.toThrow(
        'GitLab merge request detail: Invalid activity',
      );
      expect(request).toHaveBeenCalledTimes(4);
    }
    request.mockClear();
    list();
    await expect(
      fetchGitLabActivity(repo, REQUEST_LIMITS, { takeRequest: requestBudget(3) }),
    ).rejects.toThrow('Refresh request budget exhausted');
    expect(request).toHaveBeenCalledTimes(3);
  } finally {
    request.mockRestore();
  }
});
