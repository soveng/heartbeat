# heartbeat

[Heartbeat](https://heartbeat.sovereignengineering.io/) shows commits, pull
requests, issues and releases for Sovereign Engineering projects. A build fetches
public GitHub and GitLab.com activity. The browser reads the site’s static
`data/events-v2.json` and renders a compact `git log --oneline` timeline. Filters and counts use the whole
snapshot, including rows beyond the current page.

Adapted from [OpenSats/heartbeat](https://github.com/OpenSats/heartbeat).
Keep the [MIT notice and Gigi credit](LICENSE), [upstream history](CHANGELOG.md)
and `upstream` remote pointing to OpenSats.

## Read the feed

The UTC fetch time appears above the filters. Snapshots older than 12 hours
show a stale label and remain readable. Expand the coverage note to see the
sampling limits. Legacy snapshots without coverage remain readable and show
unknown coverage. Snapshots with coverage must pass current data checks.

Open **Activity explorer** for up to 90 days of observed counts. The edge days
can cover part of a day. Legacy days without recorded events show unknown
coverage. Use **UTC day** to narrow the timeline. Shared links store the date
as `day=YYYY-MM-DD`. **Activity by actor** counts events by provider and
recorded label for the selected rows. A label can refer to several people.

**Export JSON** downloads every matching row in timeline order, including rows
beyond pagination and empty results. The `heartbeat-filtered-events` format
has version `1`, its own export timestamp, the active filters, and counts for
the matched rows and repositories. The snapshot section records generation
time, window, catalog and sampling coverage for the whole snapshot. Legacy
coverage is explicitly unknown. Use the static feed URLs for snapshot readers.

The explorer and export run in the browser using the downloaded snapshot.
Provider API requests and credentials stay in the build. The site still ships
as static files. Longer history, monthly archives, Nostr and ngit stay outside
the current feed.

The browser allows 30 seconds for the response headers and body. Retry keeps
your filters. A failed or interrupted read shows a load error. A complete
response with invalid JSON or data shows an unreadable-data error.

Use **Search repos** with a catalog or published repo name. Open the
repo count to browse matches. Selected
repos stay visible when the list closes. Use the event title disclosure to
read a long title. Split days show the number displayed over the matching
total. The timeline starts at 500 rows and adds up to 500 at a time.
Use **Skip to activity** from the first Tab. **Skip to load more** takes you
to the pager. After loading more, focus moves to the first new title. Tab
to the shortcut again to reach the pager for the next batch.

Shared links still read comma-separated lists. A changed selection that includes
a literal comma uses repeated versioned keys, for example
`devs-v1=Example%2C+Alex`. Versioned keys take precedence for that selection.
Existing comma-separated links keep their original list meaning. Filter edits
preserve unrelated query parameters and the fragment.

The footer links to the project archive, catalog edits and Heartbeat source.
With JavaScript disabled, the page links to the static activity snapshot.

## Develop

Use Bun 1.3.3 (pinned), Node 26.15.0 (tested), Bash and curl. Start in a
clean checkout.

```sh
bun install --frozen-lockfile
bun run check
```

With a populated Bun cache, use
`bun install --offline --frozen-lockfile --backend=copy`. After install, local CI
works offline without credentials. It checks formatting,
runs Bun tests, requires one passing result per critical test identity in a fresh JUnit report, runs
ESLint and exercises `deploy-build` in disposable directories. That command
already runs TypeScript and Vite. The package checks supply synthetic HTTP
responses and serve the build on loopback at `/` and `/heartbeat/`. The package check executes the emitted client through its first fetch and
checks the resulting GET against the mounted site. The subpath fixture leaves
the root feed absent. It also checks GraphQL fields and limit variables, plus
recovery after a missing repo and a Vite failure. Allow local TCP listeners.

Keep the output with the tested revision. It includes the source and lock digests,
tool versions and Git base and head when available. For archives record the source
commit separately. Focused checks include `bun test`, `bun run format:check`,
`bun run lint`, `bun run typecheck`, `bun run build` and `bun run check:package`.
A plain build can finish without a feed.

To preview offline, use a disposable checkout. Save a known public snapshot as
`public/data/events-v2.json` or create this empty legacy example in a fresh checkout.

```sh
mkdir -p public/data
test -e public/data/events-v2.json || printf '%s\n' '{"generatedAt":"2026-01-01T00:00:00Z","windowDays":90,"repos":[],"events":[]}' > public/data/events-v2.json
bun run dev
```

The example has unknown coverage. Release checks require current metadata.

## Configure

The catalog loader uses an explicit source first, then `SOVENG_PROJECTS_JSON`
(local JSON file or URL), then the [website catalog](https://raw.githubusercontent.com/soveng/website/master/content/projects.json).
Use direct URLs without redirects. The output labels overrides `local` or `remote`.
A local catalog still requires network access for owner discovery and activity.

- GitHub repository links, including deep paths, map to `owner/repo`. GitHub
  owner links expand to public, non-archived repositories. GitLab.com project
  links use `gitlab.com/namespace/project`, including nested namespaces.
  The importer skips site-only links.
- At least one catalog project must resolve before the importer adds the public
  `soveng` group. The default catalog requires supported GitHub or GitLab.com
  project targets in SEC-01 through SEC-08, plus GitHub owner links for
  `totemize`, `beacon21m` and `Routstr`. SEC-00 may be empty. Overrides can
  be smaller. Cohorts with only GitLab.com projects are empty in the GitHub
  compatibility feed.
- Fetch uses `GITHUB_TOKEN` or the `GH_TOKEN` fallback for GitHub API requests.
  Keep a read-only, public-data credential in the build environment. Never put
  tokens in client variables or provide production secrets to untrusted previews.

Review intentional removals with the catalog change. If a required cohort or
owner is retired, update the corresponding minimum in
[`scripts/repoSources.ts`](scripts/repoSources.ts) and its fixtures. Compare
membership against the last good feed to catch individual removals within a
retained cohort.

For an authorized network refresh, set the credential outside shell history.
`bun run import:repos` reports group and repo counts. `bun run fetch` writes
`public/data/events-v2.json` with GitHub and GitLab.com activity and
`public/data/events.json` with GitHub-only activity for existing consumers.
Both feeds use the same generation time. Use `bun run dev` to inspect the result.

The 90-day window includes both endpoints and ends when collection starts.
The refresh allows up to 1,200 HTTP requests in 10 minutes. Each request has
a deadline of up to 30 seconds.
Each repo request samples up to 100 default-branch commits, 50 recently updated
pull requests, 50 recently updated issues and 20 releases. Draft and unpublished
releases stay out. Closed issue and pull or merge request rows identify the
author of the issue or request.

GitLab.com collection checks direct project metadata for public visibility.
It reads default-branch commits, merge requests, public issues and published
releases. Release rows come from the releases endpoint. Bare tags do not
create rows. A next-page signal or a full page without pagination metadata
marks a cap. Missing or invalid endpoint responses fail collection.
GitLab.com metadata may follow one same-origin move to a numeric project ID.
A merged request missing its merge time gets one detail lookup to recover it.
Both lookups count toward the refresh budget. GitLab.com requests use public
access without credentials. Anonymous rate limits can stop a refresh.

`coverage.capped` counts repos for each activity type with confirmed more
pages or a full GitLab batch without pagination headers.
`coverage.omittedFuture` counts events newer than the window. See
[limits and publication checks](scripts/fetch.ts).
When multiple names resolve to one repo, the feed merges cohort memberships
and deduplicates events. A union of shifted pages can exceed a per-request
limit. Request counts can exceed repo counts. `aliases` maps requested
alternate names to the retained catalog name. `canonicalNames` also lets
search and filters match the provider name when discovery did not request it.

## Branch workflow

- Start a scoped `issue/NN-short-name` branch from current `master`. Keep the
  branch after merge. For upstream fixes, port generic changes onto a separate
  branch from `upstream/master`, leaving fork branding and deployment settings here.
- Verify the combined changes locally with `bun run check`. Confirm branch rules,
  required checks, preview isolation and deployment triggers before any push.
  Keep `.github/workflows/ci.yml` until required status rules permit migration.
- With delivery approval, push only the issue branch. Use
  `gh pr create --repo soveng/heartbeat --base master --head <branch>`.
  Include the tested SHA and remaining gaps. Use `gh pr view` to verify head,
  base, checks and reviews. Retest after either branch changes.
- With merge approval, use
  `gh pr merge <PR> --repo soveng/heartbeat --match-head-commit <verified-head-sha>`.
  Follow permitted merge methods and queue rules. Verify the merged tree on
  GitHub. Then run `git switch master` and `git pull --ff-only origin master`.

## Deploy

### Cloudflare Pages

Cloudflare Pages builds production from `soveng/heartbeat` branch `master`.
Use repository root, React (Vite), output `dist`, `BUN_VERSION=1.3.3`,
`SKIP_DEPENDENCY_INSTALL=1` and a read-only `GITHUB_TOKEN`. Check Node
compatibility and any catalog override in Pages before a release.

```sh
bun install --frozen-lockfile && bun run deploy-build
```

Build each release in a fresh workspace. Every requested repo and owner must
resolve successfully. A quiet feed can pass. Missing repos, malformed activity,
timeouts or exhausted quota block publication. A failed collection preserves the prior
files. If Vite fails after fetch, discard the entire attempt, even if the workspace
contains valid JSON. Keep serving the last verified artifact.

Refresh errors report the stage, a failure category and 1-based positions.
Match `Activity #N` to repo N in the same sorted discovery input.
`Catalog record #N` uses source JSON array order. `Owner #N` uses first
distinct owner encounter in the catalog walk, then additional owners such
as `soveng`. Owner errors can include the endpoint kind and page. Recreate
positions with the same catalog and owner membership. Logs omit raw provider
errors and lookup targets.

Set `HEARTBEAT_BASE=/heartbeat/` for a subpath build. Mount `dist` there and
map [header rules](public/_headers) relative to that mount. The production
canonical URL stays at the domain root.

### Verify and recover

Configure the `heartbeat-master-refresh` Pages deploy hook for `master`. Store
the URL only in the GitHub Actions secret `CLOUDFLARE_PAGES_DEPLOY_HOOK_URL`.
The [refresh workflow](.github/workflows/refresh.yml) posts once at minute 17
every six hours when enabled. Check its enabled state separately. The hook
discards the response body, rejects redirects and requires HTTP 2xx within a
10-second connect and 30-second total deadline. HTTP 2xx acknowledges the
request. Verify publication independently on the Pages domain and custom domain.

```sh
bun run hosted:smoke https://heartbeat.sovereignengineering.io --strict-headers
bun run hosted:smoke "$HOSTED_BASE_URL" --strict-headers --after="$PREVIOUS_GENERATED_AT"
```

The CLI accepts `HOSTED_BASE_URL` and `HOSTED_SMOKE_STRICT_HEADERS=1`.
Set `PREVIOUS_GENERATED_AT` to the served ISO timestamp recorded before the
refresh. Follow-up checks the v2 feed up to 21 times, with 30 seconds between
checks. During the first rollout, a v2 404 or HTTP 200 with HTML identical to
the mounted root keeps the check waiting only if the valid GitHub-only v1
feed still matches the `--after` timestamp. The browser always requests v2. To pass, the v2 generation must
advance and both feeds must have valid current coverage. The v1 feed must
match v2's generation, window and GitHub repos and events.

Each GET has a 15-second timeout and 32 MiB limit. Strict smoke rejects
redirects and checks both feeds, HTML, referenced JS and CSS, social image,
content types, cache and security headers.
Use the direct mount URL. Social metadata must declare the production card URL.
Smoke also checks that card's path at the tested mount. Snapshots over 12 hours old or dated in the future fail.

If generation stays unchanged or verification fails, inspect Pages logs, the
served snapshot, catalog membership, quota and retry instructions before another
attempt. Avoid automatic hook retries. Compare cohorts, owner counts and repos
against the prior good feed even after successful smoke. If authorized, restore
the last verified deployment and report its actual age. Monitor freshness outside
the scheduler and verify two scheduled advances after recovery.

### Custom domain cutover

Verify the Pages domain first, add `heartbeat.sovereignengineering.io` in
Pages, then point its DNS CNAME at the Pages domain. Check existing CAA policy if
certificate issuance fails. Run strict smoke on the custom domain and keep the
previous provider available for 24 hours as rollback.
