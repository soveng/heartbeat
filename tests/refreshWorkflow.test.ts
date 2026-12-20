import { expect, test } from 'bun:test';

test('refresh isolates one scheduled hook POST with empty permissions', async () => {
  const workflow = await Bun.file('.github/workflows/refresh.yml').text();
  expect(workflow).toContain("cron: '17 */6 * * *'");
  expect(workflow).toContain('group: cloudflare-pages-refresh');
  expect(workflow).toContain('permissions: {}');
  expect(workflow.match(/secrets\./g)).toHaveLength(1);
  expect(workflow).toContain('secrets.CLOUDFLARE_PAGES_DEPLOY_HOOK_URL');
  expect(workflow.match(/curl .* -X POST/g)).toHaveLength(1);
  expect(workflow).toContain('--fail-with-body');
  expect(workflow).toContain('CLOUDFLARE_PAGES_DEPLOY_HOOK_URL is required');
  expect(workflow).not.toMatch(/--retry|uses:|GITHUB_TOKEN/);
});
