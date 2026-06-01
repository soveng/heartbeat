import { describe, expect, test } from 'bun:test';

describe('deployment docs', () => {
  test('document Cloudflare Pages as the canonical deployment path', async () => {
    const readme = await Bun.file('README.md').text();

    expect(readme).toContain('### Cloudflare Pages');
    expect(readme).toContain('GITHUB_TOKEN');
    expect(readme).toContain('GH_TOKEN');
    expect(readme).toContain('SOVENG_PROJECTS_JSON');
    expect(readme).toContain('BUN_VERSION');
    expect(readme).toContain('SKIP_DEPENDENCY_INSTALL');
    expect(readme).toContain('CLOUDFLARE_PAGES_DEPLOY_HOOK_URL');
    expect(readme).toContain('Framework preset: React (Vite)');
    expect(readme).toContain('public/_headers');
    expect(readme).toContain('heartbeat-master-refresh');
    expect(readme).toContain('--strict-headers');
    expect(readme).toContain('bun run deploy-build');
    expect(readme).toContain('bun run hosted:smoke');
    expect(readme).toContain('dist');
    expect(readme).toContain('heartbeat.sovereignengineering.io');
    expect(readme).not.toContain('APPWRITE_ENDPOINT');
    expect(readme).not.toContain('APPWRITE_PROJECT_ID');
    expect(readme).not.toContain('APPWRITE_SITE_ID');
    expect(readme).not.toContain('APPWRITE_API_KEY');
    expect(readme).not.toContain('NETLIFY_BUILD_HOOK_URL');
    expect(readme).not.toContain('heartbeat-soveng.netlify.app');
    expect(readme).not.toContain('Appwrite is the canonical');
    expect(readme).not.toContain('Netlify is the canonical');
    expect(readme).not.toMatch(/vercel/i);
  });
});
