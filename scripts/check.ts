import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// Bun reports skipped or failing cases with child elements. Only passing cases
// close on the same tag in Bun 1.3.3 and 1.3.6.
export const required = [
  [
    'scripts/repoSources.test.ts',
    'loadShowcaseProjects',
    'uses the GitHub website catalog by default',
  ],
  [
    'scripts/github.test.ts',
    'fetchRepoActivity',
    'requires a public repository and valid activity even on HTTP 200',
  ],
  [
    'scripts/fetch.test.ts',
    'buildDatasetFromConfig',
    'requires complete coverage for all sixteen pairs',
  ],
  [
    'scripts/fetch.test.ts',
    'buildDatasetFromConfig',
    'includes exact window boundaries and excludes outside timestamps',
  ],
  [
    'scripts/hostedSmoke.test.ts',
    'publication smoke',
    'accepts quiet coverage through twelve hours only',
  ],
  [
    'scripts/hostedSmoke.test.ts',
    'publication smoke',
    'waits through the known legacy generation until current coverage arrives',
  ],
  [
    'scripts/gitlab.test.ts',
    '',
    'blocks partial refresh and preserves previous bytes through each endpoint failure',
  ],
  ['tests/explorer.test.ts', '', 'counts UTC dates within both inclusive snapshot endpoints'],
  [
    'tests/exportEvents.test.ts',
    '',
    'exports all filtered rows in timeline order, including rows beyond one page',
  ],
];

export function checkReport(xml: string) {
  const cases = xml.match(/<testcase\s[^>]*>/g) ?? [];
  for (const [file, suite, name] of required) {
    const matches = cases.filter(
      (tag) =>
        tag.includes(` file="${file}"`) &&
        tag.includes(` classname="${suite}"`) &&
        tag.includes(` name="${name}"`),
    );
    const identity = `${file} > ${suite} > ${name}`;
    assert.equal(matches.length, 1, `Expected one result for ${identity}`);
    assert(
      matches[0].endsWith('/>') && / assertions="[1-9]\d*"/.test(matches[0]),
      `Expected pass for ${identity}`,
    );
  }
}

function command(...args: string[]) {
  const { stdout, exitCode } = Bun.spawnSync(args);
  return exitCode === 0 ? stdout.toString().trim() : 'unavailable';
}

function fingerprint() {
  const hash = new Bun.CryptoHasher('sha256');
  const files = new Bun.Glob('**/*');
  for (const file of [...files.scanSync({ dot: true, onlyFiles: true })].sort()) {
    if (/^(node_modules|dist|public\/data|\.git|\.hermes|\.playwright-cli)\//.test(file)) continue;
    if (/(^|\/)\.env|\.(tsbuildinfo|log)$/.test(file)) continue;
    const data = readFileSync(file);
    hash.update(file + '\0' + data.length + '\0').update(data);
  }
  return hash.digest('hex');
}

function run(...args: string[]) {
  const result = Bun.spawnSync(['bun', '--no-env-file', ...args], {
    env: { PATH: process.env.PATH, TMPDIR: tmpdir() },
    stdout: 'inherit',
    stderr: 'inherit',
  });
  assert.equal(result.exitCode, 0, `bun ${args.join(' ')} failed`);
}

if (import.meta.main) {
  const tree = fingerprint();
  console.log({
    base: command('git', 'merge-base', 'master', 'HEAD'),
    head: command('git', 'rev-parse', 'HEAD'),
    tree,
    lock: Bun.SHA256.hash(readFileSync('bun.lock'), 'hex'),
    bun: Bun.version,
    node: command('node', '--version'),
  });
  run('run', 'format:check');
  const temp = mkdtempSync(join(tmpdir(), 'heartbeat-tests-'));
  try {
    const report = join(temp, 'results.xml');
    run('test', '--reporter=junit', '--reporter-outfile=' + report);
    checkReport(readFileSync(report, 'utf8'));
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
  run('run', 'lint');
  // deploy-build runs the same TypeScript projects as typecheck.
  run('run', 'check:package');
  assert.equal(fingerprint(), tree, 'Sources changed during check');
}
