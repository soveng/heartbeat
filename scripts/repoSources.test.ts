import { afterEach, describe, expect, spyOn, test } from 'bun:test';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { listPublicOwnerRepos } from './github';
import {
  DEFAULT_PROJECTS_JSON_URL,
  buildRepoGroupsFromProjects,
  githubReferenceFromUrl,
  loadRepoConfig,
  loadShowcaseProjects,
  repoReferenceFromUrl,
  type GithubOwnerRepoLister,
  type ShowcaseProject,
} from './repoSources';

test('parses nested GitLab projects and keeps equal paths distinct across providers', async () => {
  expect(repoReferenceFromUrl('https://gitlab.com/a/Nested/project.git/-/issues/1')).toEqual({
    type: 'repo',
    repo: 'gitlab.com/a/Nested/project',
  });
  expect(repoReferenceFromUrl('https://gitlab.com.example.test/a/b')).toEqual({ type: 'skip' });
  for (const url of [
    'https://gitlab.com/group',
    'https://user:secret@gitlab.com/a/b',
    'https://gitlab.com:8080/a/b',
    'http://gitlab.com/a/b',
    'https://gitlab.com/a%2fb/project',
  ])
    expect(() => repoReferenceFromUrl(url)).toThrow('Invalid GitLab project link');
  const config = await buildRepoGroupsFromProjects(
    [
      { name: 'GitHub', cohort: 'one', link: 'https://github.com/a/b' },
      { name: 'GitLab', cohort: 'two', link: 'https://gitlab.com/a/b' },
    ],
    async () => [],
  );
  expect(config.repos).toEqual(['a/b', 'gitlab.com/a/b']);
  expect(config.groups).toEqual({ one: ['a/b'], two: ['gitlab.com/a/b'] });
  expect(config.skippedLinkCount).toBe(0);
});

describe('githubReferenceFromUrl', () => {
  test('normalizes repository URLs and strips deeper paths', () => {
    expect(githubReferenceFromUrl('https://github.com/hzrd149/blossom')).toEqual({
      type: 'repo',
      repo: 'hzrd149/blossom',
    });
    expect(githubReferenceFromUrl('https://github.com/OpenTollGate/tollgate/pull/9')).toEqual({
      type: 'repo',
      repo: 'OpenTollGate/tollgate',
    });
    expect(githubReferenceFromUrl('https://github.com/gzuuus/fips/tree/bloom-research')).toEqual({
      type: 'repo',
      repo: 'gzuuus/fips',
    });
  });

  test('recognizes owner-only GitHub URLs for expansion', () => {
    expect(githubReferenceFromUrl('https://github.com/orgs/Routstr')).toEqual({
      type: 'owner',
      owner: 'Routstr',
    });
    expect(githubReferenceFromUrl('https://github.com/totemize')).toEqual({
      type: 'owner',
      owner: 'totemize',
    });
  });

  test('skips non-GitHub, gist, and invalid URLs', () => {
    expect(githubReferenceFromUrl('https://sigit.io')).toMatchObject({ type: 'skip' });
    expect(
      githubReferenceFromUrl(
        'https://gist.github.com/BoltTouring/dde944661df330ec5119af8ef94159e1',
      ),
    ).toMatchObject({
      type: 'skip',
    });
    expect(githubReferenceFromUrl('not a url')).toMatchObject({ type: 'skip' });
  });
});

describe('buildRepoGroupsFromProjects', () => {
  test('identifies failing catalog, owner and page without exposing provider details', async () => {
    const request = spyOn(globalThis, 'fetch')
      .mockRejectedValue(new Error('marker'))
      .mockResolvedValueOnce(
        Response.json(
          [{ full_name: 'org/one', private: false, archived: false, visibility: 'public' }],
          {
            headers: { Link: '<https://example.invalid/>; rel="next"' },
          },
        ),
      )
      .mockResolvedValueOnce(Response.json([{ full_name: 'marker' }]));
    try {
      await expect(
        buildRepoGroupsFromProjects(
          [{ name: 'other' }, { name: 'marker', link: 'https://github.com/marker?query=marker' }],
          (owner) => listPublicOwnerRepos(owner, { token: 'fake' }),
        ),
      ).rejects.toThrow(/^Catalog record #2: Owner #1: orgs page 2: Invalid owner repositories$/);
    } finally {
      request.mockRestore();
    }
  });

  test('builds SEC groups, expands owners, dedupes repos, and reports skipped links', async () => {
    const projects: ShowcaseProject[] = [
      {
        name: 'Blossom',
        cohort: 'SEC-01',
        link: 'https://github.com/hzrd149/blossom',
        extraLinks: [{ link: 'https://github.com/hzrd149/awesome-blossom' }],
      },
      {
        name: 'Routstr',
        cohort: 'SEC-05',
        link: 'https://github.com/orgs/Routstr',
      },
      {
        name: 'NIP-61',
        cohort: 'SEC-02',
        link: 'https://github.com/cashubtc/nuts/pull/292',
        links: [{ link: 'https://github.com/cashubtc/nuts/pull/293' }],
      },
      {
        name: 'Site-only project',
        cohort: 'SEC-07',
        link: 'https://learn.fips.network',
      },
    ];
    const ownerRepos: Record<string, string[]> = {
      Routstr: ['Routstr/local-plus-plus', 'Routstr/otrta-client'],
      soveng: ['soveng/website', 'soveng/heartbeat'],
    };
    const listOwnerRepos: GithubOwnerRepoLister = async (owner) => ownerRepos[owner] ?? [];

    const config = await buildRepoGroupsFromProjects(projects, listOwnerRepos, {
      additionalOwners: ['soveng'],
    });

    expect(config.groups['SEC-01']).toEqual(['hzrd149/awesome-blossom', 'hzrd149/blossom']);
    expect(config.groups['SEC-02']).toEqual(['cashubtc/nuts']);
    expect(config.groups['SEC-05']).toEqual(['Routstr/local-plus-plus', 'Routstr/otrta-client']);
    expect(config.groups.soveng).toEqual(['soveng/heartbeat', 'soveng/website']);
    expect(config.emptyGroups).toEqual(['SEC-07']);
    expect(config.repos.filter((repo) => repo === 'cashubtc/nuts')).toHaveLength(1);
    expect(config.skippedLinkCount).toBe(1);
  });
});

test('resolves repeated owners once and preserves empty cohorts', async () => {
  const owners: string[] = [];
  const config = await buildRepoGroupsFromProjects(
    [
      { name: 'site', cohort: 'SEC-00', link: 'https://example.com' },
      { name: 'A', cohort: 'SEC-08', links: [{ link: 'https://github.com/USER' }] },
      { name: 'B', cohort: 'SEC-02', extraLinks: [{ link: 'https://github.com/orgs/user' }] },
    ],
    async (owner) => {
      owners.push(owner);
      return ['User/project'];
    },
  );
  expect(owners).toEqual(['USER']);
  expect(config.ownerCount).toBe(1);
  expect(config.emptyGroups).toEqual(['SEC-00']);
  expect(config.groups).toEqual({ 'SEC-08': ['User/project'], 'SEC-02': ['User/project'] });
});

test('blocks empty and unresolved catalogs before adding soveng', async () => {
  for (const projects of [
    [],
    [{ name: 'site', link: 'https://example.com' }],
    [{ name: 'invalid', link: 'https://github.com/a/%zz' }],
    [{ name: 'unknown', link: 'https://github.com/a' }],
  ]) {
    const owners: string[] = [];
    await expect(
      buildRepoGroupsFromProjects(
        projects,
        async (owner) => {
          owners.push(owner);
          return owner === 'soveng' ? ['soveng/heartbeat'] : [];
        },
        { additionalOwners: ['soveng'] },
      ),
    ).rejects.toThrow();
    expect(owners).not.toContain('soveng');
  }
});

test('requires represented cohorts and owner references only in the default catalog', async () => {
  const projects: ShowcaseProject[] = [
    { name: 'site', cohort: 'SEC-00' },
    ...Array.from({ length: 9 }, (_, i) => ({
      name: 'project',
      cohort: 'SEC-0' + (i + 1),
      link: 'https://github.com/org/project' + i,
    })),
    ...['totemize', 'beacon21m', 'ROUTSTR'].map((owner) => ({
      name: owner,
      cohort: 'SEC-01',
      link: 'https://github.com/' + owner,
    })),
  ];
  const owners: string[] = [];
  const listOwnerRepos = async (owner: string) => {
    owners.push(owner);
    return [owner + '/repo'];
  };
  const request = spyOn(globalThis, 'fetch').mockRejectedValue(new Error('unexpected'));
  const load = (records: ShowcaseProject[], projectsSource = DEFAULT_PROJECTS_JSON_URL) => {
    request.mockResolvedValueOnce(Response.json(records));
    return loadRepoConfig({ projectsSource, listOwnerRepos });
  };
  try {
    await expect(load(projects.filter((p) => p.cohort !== 'SEC-08'))).rejects.toThrow('SEC-08');
    await expect(
      load(projects.map((p) => (p.cohort === 'SEC-02' ? { ...p, link: undefined } : p))),
    ).rejects.toThrow('SEC-02');
    for (const name of ['totemize', 'beacon21m', 'ROUTSTR']) {
      const lost = projects.map((p) => (p.name === name ? { ...p, link: p.link + '/single' } : p));
      await expect(load(lost)).rejects.toThrow(new RegExp(name, 'i'));
    }
    expect(owners).not.toContain('soveng');
    const healthy = await load(projects);
    expect(healthy.emptyGroups).toEqual(['SEC-00']);
    expect(healthy.groups['SEC-09']).toEqual(['org/project8']);
    expect(healthy.ownerCount).toBe(4);
    const override = await load([projects[1]], 'https://example.test/catalog.json');
    expect(override.repos).toEqual(['org/project0', 'soveng/repo']);
  } finally {
    request.mockRestore();
  }
});

describe('loadShowcaseProjects', () => {
  const originalSource = process.env.SOVENG_PROJECTS_JSON;
  afterEach(() => {
    if (originalSource === undefined) delete process.env.SOVENG_PROJECTS_JSON;
    else process.env.SOVENG_PROJECTS_JSON = originalSource;
  });

  test('uses the GitHub website catalog by default', async () => {
    delete process.env.SOVENG_PROJECTS_JSON;
    const expected =
      'https://raw.githubusercontent.com/soveng/website/master/content/projects.json';
    const projects = [{ name: 'Remote project', cohort: 'SEC-08' }];
    const request = spyOn(globalThis, 'fetch').mockResolvedValue(Response.json(projects));
    try {
      expect(await loadShowcaseProjects()).toEqual({ source: expected, projects });
      expect(DEFAULT_PROJECTS_JSON_URL).toBe(expected);
      expect(request.mock.calls[0][0]).toBe(expected);
      expect(request.mock.calls[0][1]?.headers).toBeUndefined();
    } finally {
      request.mockRestore();
    }
  });

  test('prefers explicit file over environment URL and redacts both', async () => {
    const directory = await mkdtemp(tmpdir() + '/catalog-');
    const path = directory + '/private-path.json';
    process.env.SOVENG_PROJECTS_JSON = 'https://example.com/data?token=fake';
    const request = spyOn(globalThis, 'fetch').mockResolvedValue(Response.json([{ name: 'env' }]));
    try {
      await writeFile(path, JSON.stringify([{ name: 'file' }]));
      expect(await loadShowcaseProjects(path)).toEqual({
        source: 'local',
        projects: [{ name: 'file' }],
      });
      expect(request).not.toHaveBeenCalled();
      expect(await loadShowcaseProjects()).toEqual({
        source: 'remote',
        projects: [{ name: 'env' }],
      });
      expect(request.mock.calls[0][0]).toBe(process.env.SOVENG_PROJECTS_JSON);
      for (const malformed of ['[', '[]', '[{}]']) {
        await writeFile(path, malformed);
        await expect(loadShowcaseProjects(path)).rejects.toThrow(
          /^(Cannot read or parse local catalog|Invalid or empty catalog|Invalid catalog record #1)$/,
        );
      }
    } finally {
      request.mockRestore();
      await rm(directory, { recursive: true });
    }
  });
});
