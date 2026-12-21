import { expect, test } from 'bun:test';

test('preserves the MIT notice, fork source and upstream release history', async () => {
  const license = await Bun.file('LICENSE').text();
  expect(license).toContain('MIT License');
  expect(license).toContain('Copyright (c) 2026 Gigi');
  expect(await Bun.file('README.md').text()).toContain('https://github.com/OpenSats/heartbeat');
  const history = await Bun.file('CHANGELOG.md').text();
  expect(history).toContain('Upstream 0.1.0');
  expect(history).toContain('OpenSats');
});
