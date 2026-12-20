import { expect, test } from 'bun:test';
import { DEFAULT_PROJECTS_JSON_URL } from '../scripts/repoSources';

test('documents the active catalog and release commands', async () => {
  const readme = await Bun.file('README.md').text();
  const pkg = await Bun.file('package.json').json();
  expect(readme).toContain(DEFAULT_PROJECTS_JSON_URL);
  for (const command of ['check', 'deploy-build', 'hosted:smoke']) {
    expect(pkg.scripts[command]).toBeDefined();
    expect(readme).toContain('bun run ' + command);
  }
  for (const key of [
    'GITHUB_TOKEN',
    'GH_TOKEN',
    'SOVENG_PROJECTS_JSON',
    'BUN_VERSION',
    'SKIP_DEPENDENCY_INSTALL',
    'CLOUDFLARE_PAGES_DEPLOY_HOOK_URL',
    '--strict-headers',
  ])
    expect(readme).toContain(key);
});
