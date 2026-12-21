import { expect, test } from 'bun:test';

test('refresh isolates one scheduled hook POST with empty permissions', async () => {
  const workflow = await Bun.file('.github/workflows/refresh.yml').text();
  expect(workflow).toContain("cron: '17 */6 * * *'");
  expect(workflow).toContain('group: cloudflare-pages-refresh');
  expect(workflow).toContain('permissions: {}');
  expect(workflow.match(/secrets\./g)).toHaveLength(1);
  expect(workflow).toContain('secrets.CLOUDFLARE_PAGES_DEPLOY_HOOK_URL');
  expect(workflow).toContain('--connect-timeout 10 --max-time 30');
  expect(workflow).toContain('CLOUDFLARE_PAGES_DEPLOY_HOOK_URL is required');
  expect(workflow).not.toMatch(/--retry|uses:|GITHUB_TOKEN/);
});

test('only one direct 2xx POST acknowledges the hook', async () => {
  const workflow = await Bun.file('.github/workflows/refresh.yml').text();
  const script = workflow.split('run: |')[1].split('\n        env:')[0];
  const hits: string[] = [];
  let status = 200;
  const server = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    async fetch(request) {
      hits.push(request.method + ' ' + new URL(request.url).pathname);
      if (!status) {
        await Bun.sleep(800);
        return new Response();
      }
      return new Response(status === 204 ? null : 'private-response', {
        status,
        headers: { location: '/redirect' },
      });
    },
  });
  try {
    for (status of [200, 204, 302, 500, 0]) {
      hits.length = 0;
      const command = status ? script : script.replace('--max-time 30', '--max-time 0.3');
      const proc = Bun.spawn(['bash', '-c', command], {
        env: {
          PATH: process.env.PATH,
          CLOUDFLARE_PAGES_DEPLOY_HOOK_URL: new URL('/private-hook', server.url).href,
        },
        stdout: 'pipe',
        stderr: 'pipe',
        timeout: 2000,
      });
      const code = await proc.exited;
      expect(hits).toEqual(['POST /private-hook']);
      expect(code).toBe(!status ? 28 : status >= 300 ? 1 : 0);
      for (const output of [proc.stdout, proc.stderr]) {
        expect(await new Response(output).text()).not.toContain('private-');
      }
    }
  } finally {
    await server.stop(true);
  }
});
