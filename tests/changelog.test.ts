import { describe, expect, test } from 'bun:test';

const currentForkSection = (changelog: string) =>
  changelog.split('\n## [Upstream 0.1.0]')[0] ?? changelog;

const collapseWhitespace = (value: string) => value.replace(/\s+/g, ' ');

describe('changelog', () => {
  test('keeps the current fork section Cloudflare Pages-canonical', async () => {
    const changelog = await Bun.file('CHANGELOG.md').text();
    const currentFork = currentForkSection(changelog);
    const normalizedCurrentFork = collapseWhitespace(currentFork);

    expect(normalizedCurrentFork).toContain(
      'Made Cloudflare Pages the canonical hosted deployment provider and moved legacy deployment-provider config out of the active branch.',
    );
    expect(normalizedCurrentFork).toContain(
      'Switched scheduled refreshes to a Cloudflare Pages deploy hook.',
    );
    expect(normalizedCurrentFork).toContain(
      'Hosted deployment smoke checks for the generated activity feed, OpenGraph image, and security/cache headers.',
    );
    expect(normalizedCurrentFork).toContain(
      'Cloudflare Pages `_headers` config for CSP, referrer, frame, permissions, MIME-sniffing, and cache policy.',
    );
    expect(currentFork).not.toMatch(/appwrite/i);
    expect(currentFork).not.toMatch(/netlify/i);
    expect(currentFork).not.toMatch(/vercel/i);
  });
});
