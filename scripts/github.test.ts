import { describe, expect, spyOn, test } from 'bun:test';
import { listPublicOwnerRepos } from './github';

const repo = { full_name: 'org/project', private: false, archived: false, visibility: 'public' };
const fullPage = Array.from({ length: 100 }, (_, i) => ({ ...repo, full_name: 'org/project' + i }));
const missing = () => new Response(null, { status: 404 });

describe('listPublicOwnerRepos', () => {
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
