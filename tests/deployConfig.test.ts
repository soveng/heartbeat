import { existsSync } from 'node:fs';

import { describe, expect, test } from 'bun:test';

describe('deployment config', () => {
  test('keeps provider-neutral build scripts for Cloudflare Pages', async () => {
    const pkg = await Bun.file('package.json').json();

    expect(pkg.scripts['deploy-build']).toBe('bun run fetch && bun run build');
    expect(pkg.scripts['hosted:smoke']).toBe('bun scripts/hostedSmoke.ts');
    expect(pkg.scripts['vercel-build']).toBeUndefined();
  });

  test('declares Cloudflare Pages response headers', async () => {
    const headers = await Bun.file('public/_headers').text();

    expect(headers).toContain("Content-Security-Policy: default-src 'self'");
    expect(headers).toContain('Referrer-Policy: strict-origin-when-cross-origin');
    expect(headers).toContain('X-Frame-Options: DENY');
    expect(headers).toContain('Permissions-Policy: camera=()');
    expect(headers).toContain('X-Content-Type-Options: nosniff');
    expect(headers).toContain('/assets/*');
    expect(headers).toContain('Cache-Control: public, max-age=31536000, immutable');
    expect(headers).toContain('/data/events.json');
    expect(headers).toContain('Cache-Control: public, max-age=0, must-revalidate');
  });

  test('does not keep active legacy-provider deployment config', () => {
    expect(existsSync('public/_headers')).toBe(true);
    expect(existsSync('vercel.json')).toBe(false);
    expect(existsSync('netlify.toml')).toBe(false);
  });
});
