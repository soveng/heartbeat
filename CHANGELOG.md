# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added

- Explore up to 90 days of observed activity by UTC day and provider-labelled
  actor. Share a day selection with the existing timeline filters.
- Export all matching timeline rows as versioned JSON with snapshot coverage
  and match counts.
- Collect public GitLab.com projects, including Hashpool, in the static
  `data/events-v2.json` feed alongside GitHub. Keep a GitHub-only
  `data/events.json` compatibility feed with the same generation time.

### Changed

- Update Heartbeat coverage for SEC-06, SEC-07, and SEC-08 after the
  2026-12-21 project catalog update added 24 cards. Heartbeat now discovers
  209 unique GitHub repositories, up from 188.
  [Project catalog revision](https://github.com/soveng/website/commit/d2748cbcc88c36870da75c8944179385be39836a)
- Reuse timeline results when repo search edits match the same repos.
- Document the earlier GitHub-only release, which kept Hashpool in the project
  catalog and linked to its GitLab activity.

### Fixed

- Reject redirects in strict hosted smoke. Check the declared social image at
  the tested mount. Require one bounded HTTP 2xx acknowledgement from the Pages
  hook. Check publication separately.
- Report refresh failure categories with input positions and redact provider
  details. Enforce reviewed cohort and owner minimums for the default catalog.
- Time out browser snapshot reads after 30 seconds. Keep filters on retry and
  distinguish interrupted reads from invalid data.
- Preserve literal commas in shared selections with versioned keys. Keep legacy
  comma-separated links readable.
- Match published GitHub repo names and requested aliases without duplicate
  results. Describe sampling limits per request.
- Apply current snapshot validation when coverage is present. Keep legacy
  snapshots without coverage readable.

- Switched project discovery to `soveng/website` on `master`. Stop refreshes on
  unresolved owners, missing or inaccessible repos and invalid activity.
- Require public visibility and exclude draft and unpublished releases.
  Publish complete snapshots by atomic replacement, including quiet snapshots.
- Freeze the 90-day window at collection start. Compare event times in UTC,
  order ties by event ID, merge duplicate repo activity and report sampling limits.
- Check generation age, coverage, JS, CSS and response headers on the served
  build. The read-only `--after` check waits for a newer snapshot.

### Local checks

- Added `bun run check` with critical test selection and offline deployment
  checks. Exercise both fetch and build failures before verifying recovery.
- Check GraphQL fields and limits at the HTTP boundary. Run the emitted client
  through its first feed fetch at both mounts. Require one passing JUnit result
  per critical test identity.
- Limit Tailwind scanning to app source and `index.html`.

### Changed

- Show UTC fetch time, stale status and sampling coverage near the filters.
  Distinguish quiet feeds from empty filter results and offer retry on failure.
- Add keyboard navigation, split-day counts and title disclosure. Keep repo
  matches collapsed until opened, with selected repos always visible.
- Add keyboard shortcuts to the pager, retain activity focus through load
  transitions and show a persistent **Search repos** label.
- Apply Sovereign Engineering’s ink and bone palette, red focus rings and
  outlined controls while keeping the compact monospace timeline.
- Link the project archive, catalog editor and source. Describe the snapshot
  in page metadata and link to the JSON when JavaScript is off.

- Adapted Heartbeat for Sovereign Engineering projects and
  `heartbeat.sovereignengineering.io`.
- Replaced static repo YAML files with a GitHub-backed import from the
  Sovereign Engineering website project catalog.
- Added grouped filters for SEC cohorts and the public `soveng` GitHub org.
- Switched the fork to Bun-only install, test, build, fetch, and deployment
  commands.
- Made Cloudflare Pages the canonical hosted deployment provider and moved legacy
  deployment-provider config out of the active branch.
- Switched scheduled refreshes to a Cloudflare Pages deploy hook.
- Kept search URLs compact by deriving matches from `?q=` instead of serializing
  every query-matched repo into `?repos=`.

### Added

- Bun CI quality gates for formatting, tests, typecheck, lint, and production
  build.
- Fetch health checks that fail unhealthy GitHub refreshes before writing a new
  dataset.
- Catalog coverage metadata for source, project count, skipped links, empty
  groups, and group counts.
- Initial timeline row cap with a show-more control for large event feeds.
- Hosted deployment smoke checks for the generated activity feed, OpenGraph
  image, and security/cache headers.
- Cloudflare Pages `_headers` config for CSP, referrer, frame, permissions,
  MIME-sniffing, and cache policy.

### Documentation

- Documented the fork branch workflow, upstream remote policy, Bun gates, and
  deployment settings.

## [Upstream 0.1.0] - 2026-04-29

This section records the inherited OpenSats Heartbeat release history for
provenance.

First tagged release. Heartbeat is a static activity dashboard that renders
commits, PRs, issues, and releases for a curated set of GitHub repos as a
`git log --oneline`-style timeline. Data is fetched at build time and served
as a static JSON file, so visitors never hit the GitHub API directly.

### Added

- Timeline view with per-event-type sigils, colors, and short ids.
- Clickable short ids: commit hashes, `#PR`/`#issue` numbers, and release
  tags link straight to GitHub.
- Click a repo name or username inside an event row to filter the timeline
  by that repo or dev.
- Repo lists are loaded from grouped `repos.*.yml` files (one per fund)
  and merged on build.
- Filter bar with chip-based filters for fund, repo, type, and dev.
- Live `filter:` textbox that auto-selects matching repos as you type,
  with debounced URL writes for snappy typing on large repo lists.
- `?q=` URL param prefills the filter textbox so links are shareable;
  matching repos are re-selected on load.
- Fund-level filter with row label and lowercase fund names derived from
  the filename.
- Collapsible repos row with a `show all <n>` / `<n> selected` summary
  chip and a clear shortcut.
- Click the brand mark / "heartbeat" title to reset every filter.
- Footer line summarizing unfiltered totals by event type, plus a
  `repo missing? create a PR` invite.
- Sticky filter bar and sticky day headers on desktop.
- Mobile-tuned layout: condensed metadata line, truncated dev name,
  hidden commit hashes, and a `└─` prefix on wrapped titles.
- OpenGraph and Twitter card metadata for rich link previews.
- Vercel build script (`vercel-build`) and a scheduled GitHub Action
  (`refresh.yml`) that pings a Vercel deploy hook every 6 hours.

### Changed

- `actor` filter renamed to `dev` end-to-end: row label, internal naming,
  and URL param (`?actors=` → `?devs=`).
- Filter input restyled to match chip buttons and moved below the repo
  chips; row labels aligned to a fixed-width column.

### Performance

- `EventRow` is memoized and click handlers are stabilized so timeline
  re-renders stay cheap as filters change.
- Filter-driven work is deferred via `useDeferredValue` and the
  query-to-repos auto-select is debounced to coalesce history writes.

[Unreleased]: https://github.com/soveng/heartbeat/compare/v0.1.0...HEAD
[Upstream 0.1.0]: https://github.com/OpenSats/heartbeat/releases/tag/v0.1.0
