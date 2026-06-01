import { describe, expect, test } from 'bun:test';

describe('refresh workflow', () => {
  test('uses the Cloudflare Pages deploy hook for scheduled refreshes', async () => {
    const workflow = await Bun.file('.github/workflows/refresh.yml').text();

    expect(workflow).toContain('Refresh Cloudflare Pages Deploy');
    expect(workflow).toContain('permissions: {}');
    expect(workflow).toContain("cron: '17 */6 * * *'");
    expect(workflow).toContain('group: cloudflare-pages-refresh');
    expect(workflow).toContain('curl --fail-with-body -sS -X POST');
    expect(workflow).toContain('CLOUDFLARE_PAGES_DEPLOY_HOOK_URL is required');
    expect(workflow).toContain('secrets.CLOUDFLARE_PAGES_DEPLOY_HOOK_URL');
    expect(workflow).not.toMatch(/appwrite/i);
    expect(workflow).not.toMatch(/netlify/i);
    expect(workflow).not.toMatch(/vercel/i);
  });
});
