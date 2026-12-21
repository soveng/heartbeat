import { RefreshError, StopRefresh } from './refreshError';
import { describe, expect, spyOn, test } from 'bun:test';
import { repoActivityToEvents } from './events';
import { listPublicOwnerRepos, fetchRepoActivity } from './github';

const repo = { full_name: 'org/project', private: false, archived: false, visibility: 'public' };
const fullPage = Array.from({ length: 100 }, (_, i) => ({ ...repo, full_name: 'org/project' + i }));
const missing = () => new Response(null, { status: 404 });

describe('listPublicOwnerRepos', () => {
  test('follows a short page with a next relation only through the configured endpoint', async () => {
    const request = spyOn(globalThis, 'fetch')
      .mockRejectedValue(new Error('marker'))
      .mockResolvedValueOnce(
        Response.json([repo], {
          headers: { Link: '<https://example.invalid/?secret=marker>; rel="next"' },
        }),
      )
      .mockResolvedValueOnce(Response.json([{ ...repo, full_name: 'org/another' }]));
    try {
      expect(await listPublicOwnerRepos('org', { token: 'fake' })).toEqual([
        'org/another',
        'org/project',
      ]);
      expect(request.mock.calls[1][0]).toBe(
        'https://api.github.com/orgs/org/repos?per_page=100&page=2',
      );
    } finally {
      request.mockRestore();
    }
  });

  test('reads pages of 100 plus remainder after initial org fallback', async () => {
    const request = spyOn(globalThis, 'fetch')
      .mockRejectedValue(new Error('unexpected call'))
      .mockResolvedValueOnce(missing())
      .mockResolvedValueOnce(Response.json(fullPage))
      .mockResolvedValueOnce(Response.json([repo]));
    try {
      const result = await listPublicOwnerRepos('org', { token: 'fake' });
      expect(result).toHaveLength(101);
      expect(result).toContain('org/project');
      expect(request.mock.calls.map(([url]) => String(url))).toEqual([
        'https://api.github.com/orgs/org/repos?per_page=100&page=1',
        'https://api.github.com/users/org/repos?per_page=100&page=1',
        'https://api.github.com/users/org/repos?per_page=100&page=2',
      ]);
    } finally {
      request.mockRestore();
    }
  });

  test('rejects an unresolved owner and a missing second page', async () => {
    for (const first of [missing(), Response.json(fullPage)]) {
      const request = spyOn(globalThis, 'fetch')
        .mockResolvedValueOnce(first)
        .mockResolvedValue(missing());
      try {
        await expect(listPublicOwnerRepos('org', { token: 'fake' })).rejects.toThrow();
        expect(request).toHaveBeenCalledTimes(2);
      } finally {
        request.mockRestore();
      }
    }
  });
});

test('owner expansion includes only explicitly public, unarchived repositories', async () => {
  const request = spyOn(globalThis, 'fetch').mockResolvedValue(
    Response.json([
      repo,
      { ...repo, full_name: 'org/internal', visibility: 'internal' },
      { ...repo, full_name: 'org/private', private: true, visibility: 'private' },
      { ...repo, full_name: 'org/archived', archived: true },
    ]),
  );
  try {
    expect(await listPublicOwnerRepos('org', { token: 'fake' })).toEqual(['org/project']);
    for (const missing of [
      { visibility: undefined },
      { private: undefined },
      { archived: undefined },
    ]) {
      request.mockResolvedValue(Response.json([{ ...repo, ...missing }]));
      await expect(listPublicOwnerRepos('org', { token: 'fake' })).rejects.toThrow();
    }
  } finally {
    request.mockRestore();
  }
});

const limits = { commits: 100, prs: 50, issues: 50, releases: 20 };
const empty = { nodes: [], pageInfo: { hasNextPage: false } };
const repository = {
  nameWithOwner: repo.full_name,
  visibility: 'PUBLIC',
  defaultBranchRef: null,
  pullRequests: empty,
  issues: empty,
  releases: empty,
};

describe('fetchRepoActivity', () => {
  test('requires a public repository and valid activity even on HTTP 200', async () => {
    const request = spyOn(globalThis, 'fetch').mockResolvedValue(
      Response.json({ data: { repository: null } }),
    );
    try {
      expect(await fetchRepoActivity('fake', repo.full_name, limits)).toBeNull();
      for (const change of [
        { visibility: 'PRIVATE' },
        { issues: { nodes: [] } },
        { visibility: undefined },
        { issues: { ...empty, nodes: [null] } },
      ]) {
        request.mockResolvedValue(
          Response.json({ data: { repository: { ...repository, ...change } } }),
        );
        await expect(fetchRepoActivity('fake', repo.full_name, limits)).rejects.toThrow();
      }
      request.mockResolvedValue(
        Response.json({ data: { repository }, errors: [{ message: 'private marker' }] }),
      );
      await expect(fetchRepoActivity('fake', repo.full_name, limits)).rejects.toThrow();
    } finally {
      request.mockRestore();
    }
  });

  test('keeps published prereleases and excludes drafts and unpublished releases', async () => {
    const release = {
      tagName: 'v2-beta',
      name: null,
      isPrerelease: true,
      isDraft: false,
      author: null,
      publishedAt: '2026-05-04T12:00:00Z',
      url: 'https://github.com/org/project/releases/tag/v2-beta',
    };
    const releases = {
      ...empty,
      pageInfo: { hasNextPage: true },
      nodes: [
        release,
        { ...release, tagName: 'draft', isDraft: true },
        { ...release, tagName: 'hidden', publishedAt: null },
      ],
    };
    const request = spyOn(globalThis, 'fetch').mockResolvedValue(
      Response.json({ data: { repository: { ...repository, releases } } }),
    );
    try {
      const activity = await fetchRepoActivity('fake', repo.full_name, limits);
      if (!activity) throw new Error('Missing public activity');
      expect(repoActivityToEvents(activity).map((e) => e.id)).toEqual([
        'org/project:release:v2-beta',
      ]);
      const [url, init] = request.mock.calls[0];
      expect(url).toBe('https://api.github.com/graphql');
      expect(new Headers(init?.headers).get('authorization')).toBe('Bearer fake');
      const body = JSON.parse(String(init?.body));
      expect(body.variables).toEqual({ ...limits, owner: 'org', name: 'project' });
      expect(body.query.match(/hasNextPage/g)).toHaveLength(4);
      expect(activity.capped).toEqual(['releases']);
      expect(body.query).toContain('visibility');
      expect(body.query).toContain('isDraft');
    } finally {
      request.mockRestore();
    }
  });
});

test('stops requests on HTTP and GraphQL rate signals, then recovers', async () => {
  const request = spyOn(globalThis, 'fetch').mockRejectedValue(new Error('unexpected request'));
  try {
    for (const [response, message] of [
      [
        Response.json(
          { data: { repository } },
          { headers: { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': '123' } },
        ),
        'reset at epoch 123',
      ],
      [
        new Response('private marker', { status: 429, headers: { 'retry-after': '60' } }),
        'retry after 60s',
      ],
      [
        Response.json({ errors: [{ type: 'RATE_LIMITED', message: 'private marker' }] }),
        'GitHub rate limit',
      ],
    ] as const) {
      request.mockResolvedValueOnce(response);
      await expect(fetchRepoActivity('fake', repo.full_name, limits)).rejects.toThrow(message);
    }
    request.mockResolvedValueOnce(
      Response.json(fullPage, { headers: { 'retry-after': 'hidden' } }),
    );
    await expect(listPublicOwnerRepos('org', { token: 'fake' })).rejects.toThrow(
      /^orgs page 1: GitHub rate limit$/,
    );
    await expect(
      fetchRepoActivity('fake', repo.full_name, limits, AbortSignal.abort()),
    ).rejects.toThrow('cancelled');
    request.mockResolvedValueOnce(Response.json({ data: { repository } }));
    expect(await fetchRepoActivity('fake', repo.full_name, limits)).toMatchObject({
      repo: repo.full_name,
    });
    expect(request).toHaveBeenCalledTimes(5);
  } finally {
    request.mockRestore();
  }
});

test('times out an in-flight request and passes cancellation to fetch', async () => {
  const deadline = AbortSignal.timeout(10);
  const pending = new Promise<Response>((_, reject) => {
    deadline.addEventListener('abort', () => reject(deadline.reason), { once: true });
  });
  const request = spyOn(globalThis, 'fetch').mockReturnValue(pending);
  try {
    await expect(fetchRepoActivity('fake', repo.full_name, limits, deadline)).rejects.toThrow(
      'timed out',
    );
    expect(request.mock.calls[0][1]?.signal?.aborted).toBeTrue();
  } finally {
    request.mockRestore();
  }
});

test('rejects HTTP errors with valid data and invalid JSON without exposing upstream text', async () => {
  const request = spyOn(globalThis, 'fetch').mockRejectedValue(new Error('private marker'));
  try {
    request.mockResolvedValueOnce(
      Response.json({ data: { repository } }, { status: 502, statusText: 'private marker' }),
    );
    request.mockResolvedValueOnce(new Response('{private marker'));
    for (let i = 0; i < 3; i++) {
      const result = await fetchRepoActivity('fake', repo.full_name, limits).catch(
        (error: unknown) => error,
      );
      expect(result).toBeInstanceOf(RefreshError);
      expect(String(result)).not.toContain('private marker');
    }
    expect(request).toHaveBeenCalledTimes(3);
  } finally {
    request.mockRestore();
  }
});

test('stops on denied requests even without rate headers', async () => {
  const request = spyOn(globalThis, 'fetch').mockRejectedValue(new Error('unexpected'));
  try {
    for (const status of [401, 403]) {
      request.mockResolvedValueOnce(
        Response.json({ errors: [{ type: 'RATE_LIMITED' }] }, { status }),
      );
      await expect(fetchRepoActivity('fake', repo.full_name, limits)).rejects.toBeInstanceOf(
        StopRefresh,
      );
    }
  } finally {
    request.mockRestore();
  }
});
