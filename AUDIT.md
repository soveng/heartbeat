# Heartbeat audit and recovery plan

2026-12-20 UTC · Analysis only · [Detailed implementation plan and review](PLAN.md)

[Local re-audit follow-up](#local-re-audit-follow-up--2026-12-21) records the
latest checks. Findings below describe the original audit.

## Static activity explorer follow-up · 2026-12-21 UTC

The build produces a combined GitHub and public GitLab.com snapshot at
`data/events-v2.json` and a GitHub-only compatibility snapshot at
`data/events.json`. Both use the same generation time. The browser uses the
combined feed for the UTC activity grid, actor-label counts, timeline and
filtered JSON export. Sampling still limits observed activity. Legacy
coverage and part-day observations remain visible in the explorer.

- **Local checks.** At `5df5cef`, 94 tests passed with 673 assertions.
  Headless Chromium checks at `d6000a2` covered keyboard focus, contrast,
  day selection and history, actor labels, JSON download, legacy coverage,
  retry and interrupted reads. Physical devices, browser zoom and screen
  reader announcements were outside these checks.
- **Layout and timing.** Across 18 cold contexts comparing `5df5cef` with
  `8bbefbd`, both builds used the same 5,680-row fixture with synthetic
  GitLab events. Ordered timeline rows, counts and request totals matched.
  Both recorded zero passive load layout shift and zero horizontal overflow.
  Delayed loads after keyboard focus moved to the results still produced
  layout shifts in two short viewports. Focused results stayed visible.
  Slow clear and longest load task medians rose from 724 to 832 ms and
  514 to 708 ms. Paired deltas varied in sign and ranges overlapped.
- **Feature cost.** Compressed JS grew by 1,987 B and CSS by 337 B. One
  throttled probe with 500 visible rows measured 85 ms to open the explorer
  and 134 ms to open the actor table. Export prepared all 5,680 matches in
  79 ms and made zero additional HTTP requests.
- **Live preflight.** Discovery found 210 targets, including 209 GitHub
  repos and Hashpool on GitLab.com. GitLab stopped the live refresh with
  HTTP 429 and `Retry-After: 3600` before it generated a mixed feed.
  Production served the GitHub-only snapshot with 209 repos at preflight.
  Use release PR checks for the latest live preview and publication status.

## Release prep · 2026-12-21

Production still serves the July 31 snapshot. In a fresh live run, collection
succeeded for 188 of 189 targets. GitHub returned `NOT_FOUND` for the old
`vnprc/hashpool` target, so the refresh stopped. The owner approved a catalog
source correction and a GitHub-only release. The project now points readers to
[Hashpool on GitLab](https://gitlab.com/vnprc/hashpool) from its
[mining epochs article](https://hashpool.dev/articles/mining-epochs/). Hashpool
stays in the catalog. GitLab activity falls outside the feed. Publication still
needs a fresh build from the corrected catalog and verification of the served
snapshot.

## Original audit

**Restore trustworthy updates first.** [Production feed](https://heartbeat.sovereignengineering.io/data/events.json) stopped July 31. Every event now falls outside the advertised 90-day window. Keep static delivery, compact git log and shareable filters. No evidence yet for a rewrite.

**Release blocker** · Two quiet repos and two missing repos produced identical JSON. Reject zero successful lookups before writing. Allow verified zero activity. [Controlled challenges](#controlled-challenges) show why.

## Ratings

26 lanes on a 5-point scale. 1 means core function broken, 3 usable with gaps, 5 verified against intended behavior. Confidence applies to observed scope.

| Lane          | Score | Confidence | Basis                                                                    |
| ------------- | ----: | ---------- | ------------------------------------------------------------------------ |
| Correctness   |     1 | High       | Disabled schedule, broken default, stale activity                        |
| Security      |     3 | Medium     | Static boundary and response headers good. Build permissions unverified  |
| Simplicity    |     4 | High       | One static feed. Five URL subscriptions and duplicated selection logic   |
| Maintenance   |     2 | High       | Clean local gates miss production failure                                |
| Organization  |     4 | High       | Clear fetch, normalization and UI modules. Mixed filter responsibilities |
| Performance   |     3 | Medium     | Small transfer, costly list updates on throttled CPU                     |
| Accessibility |     2 | High       | Low contrast, weak focus and state cues, long keyboard path              |
| Consistency   |     3 | High       | Distinctive log and mark. Old catalog, palette and copy                  |

### Prevention review

Engineering-playbook `c9aadf0` gives six prevention levels in `PREVENTION.md`. Applied its caller checks and testing examples. Ratings and 12 extra product and delivery lanes are specific to Heartbeat.

| Lane                     | Score | Confidence | Evidence and next decision                                                                                                      |
| ------------------------ | ----: | ---------- | ------------------------------------------------------------------------------------------------------------------------------- |
| Architecture             |     3 | High       | Fetcher loses coverage before packaging. Decide what can ship before writing JSON.                                              |
| Static enforcement       |     3 | High       | Strict TS and shared Zod shapes. Timestamps are strings and GraphQL types assume valid nodes. Validate before counting success. |
| Runtime evidence         |     2 | High       | Real smoke CLI catches malformed arrays but accepts stale and all-missing snapshots. Require age and coverage.                  |
| Formal reasoning         |     2 | Medium     | Two-repo fixtures exposed ambiguous coverage and double counting. Keep bounded tests. No proof tooling needed.                  |
| Documentation and skills |     3 | High       | README leads to real commands but broken default and excess token scope. One offline example and check command would help.      |
| Human decisions          |     3 | Medium     | Branch and hook ownership documented. Partial publication, age limit and incident response still need owner decisions.          |

### Product and delivery review

| Lane                             | Score | Confidence | Evidence and next decision                                                                               |
| -------------------------------- | ----: | ---------- | -------------------------------------------------------------------------------------------------------- |
| Product contract                 |     2 | High       | "Live" suggests current activity. Show snapshot time, sampling limits and missing coverage separately.   |
| Data integrity                   |     2 | High       | 0 duplicate IDs in July. Synthetic future and mixed-precision rows expose time handling errors.          |
| Reliability and recovery         |     2 | High       | Thrown errors preserve output. All-null input overwrites it. Guard before write.                         |
| Observability                    |     1 | High       | Hook succeeded. Strict smoke accepted July data on replay. Check age outside refresh job.                |
| Test sensitivity                 |     2 | High       | One deliberate fault caught, two survived. Targeted skip still exits 0. Verify critical case identities. |
| CI and packaging                 |     2 | High       | Clean build passes without feed. Deploy build passed with all repos missing. Exercise final artifact.    |
| Dependencies and reproducibility |     4 | Medium     | Frozen clean install reproduced both assets. Pinned CI runtime still untested.                           |
| Privacy                          |     3 | Medium     | No browser GitHub calls. Local fixture path reached packaged JSON. Check source labels and build access. |
| Compatibility and navigation     |     3 | High       | Shared queries reload. Two transferred repo labels persist. Preserve aliases and current Back behavior.  |
| Mobile usability                 |     2 | High       | Search can push results over a screen away. Test disclosure with long repo and actor names.              |
| Search and sharing               |     3 | Medium     | Canonical and card metadata present. Empty HTML body content before JS. Actual card crawlers untested.   |
| Contributor and agent workflow   |     3 | Medium     | Normal checks repeatable. No documented offline, end-to-end example. Fresh-reader time unmeasured.       |

## Findings and ranked backlog

Ranked by impact. Follow [phase order](#phases-and-approval-gates) for dependencies. Effort S = one change, M = related changes, L = separate project. Risk covers changes in behavior. Paths relative to Heartbeat.

### P0 · Restore freshness

1. **Critical · Maintenance · M, medium risk.** [Workflow state](https://api.github.com/repos/soveng/heartbeat/actions/workflows/refresh.yml) returned `disabled_inactivity`. [Scheduled run 325](https://github.com/soveng/heartbeat/actions/runs/30660781309) succeeded July 31 at 19:53 UTC. Snapshot generated 26 seconds after run start. GitHub [disables inactive public schedules after 60 days](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#schedule). `.github/workflows/refresh.yml:5-28` posts every six hours at minute 17 when enabled. Hook acceptance leaves publication unverified. After A1–A3 and separate approval, verify Pages, re-enable and observe two scheduled advances. Use existing external uptime monitoring if available. A disabled job cannot report its own absence.
2. **Critical · Correctness · S, low risk.** [Default under main](https://raw.githubusercontent.com/soveng/website/main/src/data/showcaseProjects.json) returned 404. [master/content/projects.json](https://raw.githubusercontent.com/soveng/website/master/content/projects.json) returned 200, SHA-256 identical to website checkout. Update `scripts/repoSources.ts:5-6`, README and `scripts/repoSources.test.ts`, which mocks the response and trusts the configured constant. Keep explicit source → `SOVENG_PROJECTS_JSON` → default. Require SEC-08 fixture, secondary links, path and URL overrides. Live metadata names old URL. Pages override unknown. July snapshot predates September 10 catalog commit. July cause cannot be inferred from today's 404.
3. **High · Security · S, medium risk.** README:22 recommends [write-capable public_repo](https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/scopes-for-oauth-apps). Owner REST excludes private/archived repos. Direct GraphQL references lack public visibility checks. Release conversion falls back to creation time when unpublished. Raw source path/URL reaches logs and public catalog. See `scripts/github.ts:36-43,88-150`, `scripts/events.ts:releaseToEvents`, `scripts/fetch.ts:79-92,175`. Verify public-read build credentials before live rebuild. Test exclusions for nonpublic repos and drafts. Publish safe source labels. No private data exposure observed. Preserve published prereleases.
4. **Critical · Correctness · M, medium risk.** `scripts/fetch.ts:94-100,119-150,186-189` accepted 144 null results. Two-repo replay replaced prior local build with an empty feed. Require A1 below, stage validated file then rename. Test interrupted writes. Independent of item 2.
5. **High · Correctness · S, low risk.** `src/App.tsx:78-99,135-143`, `Timeline.tsx:35-48`, `index.html`. Old feed looks current until footer. Empty feed blames filters. Simulated 404 asks visitors to run Bun. Show UTC snapshot age up top, stale text after proposed 12 h, separate no-data/no-match/error states, retry and reset. Replace "Live" in metadata. Check old schema without catalog and all states offline. Prepare the logic with ingestion. Defer visible changes to V.1.

#### Additional release gates

These extend items 1–5. Run before authorizing hosted recovery.

- **A1 · High · Data integrity · M, medium risk.** `scripts/fetch.ts:119-159` increments success before normalization. Assign exactly one outcome per repo after validation. Track failed owner expansion separately. Require successes + missing + failures = requested, positive successes, zero errors and explicit missing counts. Block unresolved required owners. Fail closed on unexpected losses until owner sets partial policy. Keep quiet control passing. Old snapshots lacking health remain readable with coverage unknown.
- **A2 · High · CI and testing · S, low risk.** `package.json`, `.github/workflows/ci.yml`. After A1, use one local CI command. Feed a two-repo fixture through fetch, package and strict smoke. Assert matching event IDs, repo coverage and generation in dist. Failure must leave prior bytes intact. Require exact file, suite and test name for release-critical cases, no skipped substitutions. Verify built-in JUnit on pinned Bun first. Avoid a second suite or fixed global count.
- **A3 · High · Observability · S, low risk.** `scripts/hostedSmoke.ts:146-156`, `.github/workflows/refresh.yml`. After A1, separate hook accepted, dataset built and snapshot served. Reject invalid, future or stale generation even on HTTP 200. Test 12 h boundary and 1 ms beyond. Require a newer snapshot within a bounded wait after refresh. Compare served identity with expected artifact when available. On uncertain response, inspect build and public state before resending. No automatic second POST.

### P1 · Make results readable and honest

6. **High · Correctness · M, medium risk.** `scripts/github.ts:89-150,173`, `scripts/events.ts:prToEvents,issueToEvents`. First page only. 12 repos hit 100 commits, one hit 50 PR opens, two hit 20 releases. Caps indicate possible omissions. PRs/issues ordered by update, releases by creation. A 90-day cutoff cannot guarantee completeness. Label sampled coverage, record pageInfo per connection. Closed events credit original author. Closer may differ. Explain actor semantics. Preserve existing filters. Require cap and actor fixtures before considering pagination.
7. **High · Accessibility · M, low risk.** `src/components/FilterBar.tsx:43-80,139-177,208-220`, `EventRow.tsx:39-80`, `Timeline.tsx:40-56`. Chrome sRGB on opaque zinc-950 gave 4.12, 2.58 and 1.91 to 1 for zinc-500/600/700. Affects mobile titles, times, counts and controls. First 12 Tabs reached input and disclosure. Filled input has no outline. Accessibility tree gets placeholder name, plain dates/sigils, generic clear buttons. Add real labels, pressed/expanded states, named clears, heading outside reset button, main, day headings, event text, one polite count, skip links and visible focus. Require ≥4.5 to 1 text, ≥3 to 1 focus, keyboard path past results, focus retained after expansion. Check sticky overlays too.
8. **High · Accessibility · M, medium risk.** Same components. At 360 px, typing `a` moved first day from y=277 to 1,389. No way to collapse matches during query. 412/500 titles clipped at 360, 456/500 at 640. Two FIPS owners share short label. Keep search immediate, expose matches via count/disclosure, disambiguate collisions, allow full title on touch and focus. Require results visible, no sideways scroll at 320–768, desktop density unchanged. Coordinate with item 7.
9. **High · Performance · M, medium risk.** `Timeline.tsx:5-49` slices before grouping. July 23 shows 72 of 95 as if complete. 500 initial rows cost 5,118 DOM elements. Three expansions reach 20,318. Compare 100 vs 200 initial rows and smaller increments, label split days as shown/total. Keep all results reachable, order, stable focus and filter reset. Require ≥30% lower median slow clear time across matched runs, no worse first content or scroll. Avoid virtualization unless still necessary.
10. **Medium · Time and ordering · S, low risk.** `scripts/fetch.ts:66-69,112-139`, `src/types.ts`. After A1, normalize valid timestamps to UTC, compare instants and break ties by ID. Define inclusive cutoff and upper limit with explicit clock tolerance. Count rejected dates. Test either side of both bounds and mixed precision.

### P2 · Reduce maintenance cost

11. **Medium · Simplicity and organization · S, medium risk.** `src/lib/useUrlSet.ts:8-68`, `useUrlString.ts`, `App.tsx:41-66,99`, `FilterBar.tsx:93-114,156`. Deselecting last group leaves `groups=`, clear button and all results. Five replace calls on reset. Query defers chips only. Share one parser/writer and group union, normalize empty selections, derive totals once per dataset. Test existing comma lists, unknown params, hash, reset, reload and navigation. Keep replace semantics unless owner requests history per action.
12. **Medium · Correctness · M, medium risk.** `scripts/repoSources.ts:151-161`, `scripts/github.ts:173`, `scripts/fetch.ts:129-139`. Exact-string sets, unused canonical name, no final event dedup. Hosted links map `contextvm/ts-sdk` to `ContextVM/sdk` and `pablof7z/tenex` to `tenex-chat/tenex`. No duplicate IDs or descending-order violations found. After item 6, map aliases across groups. Test case variants, transfers, malformed escapes and GitHub links. Avoid changing published identifiers without migration.
13. **Medium · Consistency · S, low risk.** `src/index.css`, `FilterBar.tsx:179`, `App.tsx:135-151`. Parent domain redirects successfully. Footer "create a PR" links to Heartbeat although catalog lives elsewhere. After items 7–8 compare proposal below. Require correct contribution paths and owner visual approval.

### P3 · Fold into related work

14. **Low · Maintenance · S, low risk.** `scripts/tooling.test.ts` checks Bun's version shape. Several tests pin prose. CI builds without generated data. Prefer behavioral fixture checks and essential deploy invariants. `public/og-image.jpg` and `soveng-og-logo.jpg` byte-identical. Keep public alias unless redirect verified. No first-load savings from deletion. Fold docs into owning changes.

## Verified data path

Website `scripts/generate-projects.js:readProjectData` reads `content/projects.json`. Existing Zod importer accepted 230 projects vs hosted 154. Path override tested, remote override mocked. With owner calls stubbed empty, 144 distinct direct repos, 48 SEC-08, 46 absent from hosted list, 77 skipped links, 28 projects without links. SEC-00 legitimately has no GitHub repo. Four owner lookups pending including soveng. Never treat stub counts as production totals.

Primary, links and extraLinks → base owner/repo or owner expansion → cached owner REST pages of 100, org then user on 404 → cohort sets plus soveng → one serial GraphQL request per unique repo → default branch commits, PR/issue transitions, releases → repo/type/native ID → lower cutoff, descending string sort → Zod → ignored JSON → Pages static build. Browser revalidates JSON, parses again, unions groups, intersects search/repo/type/dev, groups by UTC day. No visitor GitHub API traffic.

Budget at least 144 activity requests plus ≥4 owner pages for current catalog if all direct repos queried. No explicit retry budget or per-request deadline. Capture remaining quota/reset and failures. Stop on exhausted quota, bound transient retries, respect retry instructions. Review cost before extending cursors. 104/141 hosted repos had no rows. Snapshot cannot distinguish quiet from missing.

## Baseline

**Live** · 2,940 events across 141 configured repos, 154 catalog entries and 58 skipped links. Generated 2026-07-31 19:53:35 UTC. One fresh incognito 1280×800 navigation. HTML first byte 340 ms. Five responses, 279,282 transfer bytes including browser header estimates. Encoded bodies 277,782 B, including JSON 189,120 B (1,185,283 decoded), JS 81,510 B (270,426 decoded), CSS 4,115 B. JSON started 640 ms, ended 824 ms. Preview visibility delayed paint, so use local measurements below. JS and CSS bytes match clean local build. Hosted commit unverified.

**Cold local replay** · Chrome 159.0.8154.107 headless, fresh contexts, loopback, no-store, Brotli quality 5, production build plus July snapshot. Encoded local JSON 148,275 B. Three runs per profile, two for synthetic stress. Slow = 4× CPU slowdown, 150 ms latency, 1.6 Mbps down, 750 kbps up. Stress = 14,700 rows repeating each event five times with distinct IDs and title suffixes. Artificial repetition compresses unusually well. Medians in ms. No measured layout shifts before input.

| View            |   FCP / LCP | Main task / script | Layout / style | Long tasks / longest | Search / clear / more | JS heap MiB start → end |
| --------------- | ----------: | -----------------: | -------------: | -------------------: | --------------------: | ----------------------: |
| 1440×900        |   156 / 408 |          369 / 130 |        62 / 79 |              3 / 102 |       164 / 186 / 173 |              6.2 → 10.9 |
| 360×800         |   108 / 388 |          402 / 122 |        58 / 99 |              3 / 129 |       119 / 175 / 128 |              6.2 → 10.9 |
| 360 slow        | 1036 / 2844 |         1567 / 548 |      237 / 294 |              5 / 478 |       548 / 601 / 514 |              6.1 → 10.3 |
| 360 slow stress | 1110 / 3308 |         1883 / 561 |      187 / 288 |            6–7 / 380 |       751 / 669 / 442 |             11.8 → 16.7 |

CDP task time through 500 ms after rows plus two animation callbacks. Script, layout and style are components. Heap sampled without forced GC, excludes DOM/native memory. Three synthetic `fips`/clear cycles then three expansions per run. Dispatch through second animation callback, pooled by action. Latency proxy, excludes real input delay and may miss deferred chips. Slow normal LCP ranged 2.57–3.60 s. Repeat paired before/after. No field INP or leak claim.

Separate 90-step scroll, 40 px per callback. Median/p95 callback gaps 33/50 ms desktop 1440×800, 17/17 ms narrow 4× CPU. One run each. Displayed frames unmeasured. No basis for animation or blur changes yet. JSON minification reduced decoded bytes to 965,751 but increased local Brotli to 150,310. Prioritize DOM work.

## Theme decision

[Parent](https://soveng.com/) uses EB Garamond display type, DM Mono labels. [Projects archive](https://soveng.com/projects/) uses 14 px mono search. Borrow archive controls and colors from website `src/styles/foundation-home.css:1`, `projects-community.css:17-22`.

- Proposed dark log. Ink #080808, bone #eee8dd, muted #a7a29a. Red #ed3238 for small rule and focus. Keep lowercase heartbeat, mark/reset, native mono, seven sigils and event colors, day separators, sticky desktop controls, 14 px rows on 28 px pitch. Square outlined chips, 8 px spacing, underline links on focus/hover. No added fonts.
- Narrow view. Keep short labels and title prefix. Wrap long titles on demand, show count before expanding repo list. Link brand to soveng.com, footer to project archive, catalog edits and Heartbeat source. Preserve upstream credit.
- Alternative for review only. DM Mono in header if measured width and font cost acceptable. Skip large serif hero, site menu, scenes, forced pauses and scroll interception. Compare identical filters, stale state, long names and all event colors at 320, 360, 640 and 1440 px.

## Dependencies and defensive controls

- 3 runtime declarations, 17 dev, 224 lock entries including platform alternatives. Installed direct versions match lock. React and React DOM 19.2.6 plus scheduler, Zod 4.4.3. Vite 8.0.11, plugin-react 6.0.1, TypeScript 6.0.3, Tailwind and plugin 4.3.0, Octokit GraphQL 9.0.3, ESLint 10.3.0, Prettier 3.8.3. No new packages needed.
- Keep Zod boundary validation. Measure Zod Mini or build-only full validation with a small browser guard before removing checks. Octokit's nine-package dependency tree serves one build query. Native fetch optional if tests preserve GraphQL errors on HTTP 200, auth, quota reporting and timeouts. No visitor byte savings. Plain CSS could remove Tailwind and plugin when touching most components. Current CSS costs 4.1 kB encoded, so defer conversion.
- Pin CI actions to reviewed revisions, explicit contents read, disable checkout credential persistence. Keep refresh permissions empty and hook secret isolated. Verify no production credentials on untrusted previews. Use frozen installs and existing dependency update alerts. No package advisory or exploit testing. Revisit versions for supported runtime, fixes or measured savings.
- Hosted root CSP, JSON nosniff, frame, referrer and permissions policies observed. HTML and JSON revalidate, hashed assets immutable for one year. Keep self-only script and connection policies. Test stricter style policy against dynamic sticky offsets before dropping inline styles. Canonical root and social metadata present, JPEG 200, local 1200×630. Robots path returns app HTML 200. JS-free crawlers see empty root. Add static description, timestamp or noscript data link. Check actual social unfurls separately.

**Rewrite option, L effort and high parity risk.** Keep fetcher and schema. Bun builds initial semantic HTML with recent rows, plain CSS and one small TypeScript module for native controls, URL state and incremental DOM. Load full JSON for direct filters, search or expansion. Avoid duplicate initial rows and mixed snapshot versions. Keep DOM text insertion safe, keyboard order and native scroll. Could retire React, Vite, Tailwind and related plugins. Costs include manual state reconciliation, first-search delay and cache consistency. Prototype separately only if item 9 misses target. Require ≥50% less initial encoded JS, faster slow-device interactions, working unfiltered links without JS and full URL/accessibility parity. Otherwise discard.

## Phases and approval gates

Follow the [implementation plan](PLAN.md#approval-and-sequence). Local CI runs before visual changes and again before GitHub delivery.

| Phase                    | Work                                                                           | Exit                                                                  |
| ------------------------ | ------------------------------------------------------------------------------ | --------------------------------------------------------------------- |
| A · Local recovery       | Catalog, visibility, coverage, atomic writes, smoke and local CI               | Offline recovery verified without presentation changes                |
| C · Correctness          | Event semantics, URL state, paging logic and performance trials                | Behavior verified against fixtures                                    |
| D · Cleanup              | Dependencies, duplication, tests and documentation                             | All nonvisual corrections complete. Combined revision passes local CI |
| V · Final implementation | Visitor states, accessibility and mobile layout first. Theme and branding last | Compare captures and repeat browser checks                            |
| E · Verification         | Full local CI, regression checks and report                                    | Verified local candidate                                              |
| GitHub delivery          | Authorized branch push, PR and merge via `gh`                                  | Verify resulting master tree                                          |
| B · Hosted recovery      | Separately authorized Pages and scheduler work                                 | Confirm two scheduled advances and independent age checks             |

Keep scoped `issue/NN-short-name` branches. Preserve MIT © 2026 Gigi, OpenSats history and upstream/master. Portable fixes for later extraction include day counts, URL normalization, accessible filters and health checks. Keep brand, catalog, Cloudflare and Bun choices local. Update README and changelog alongside changes. Keep one offline README example. Defer AGENTS, STYLE and CONTRIBUTING until a repeated error warrants them. No tracked audit/backlog at baseline. Tracker returned no open issues.

## Verification record

- Heartbeat master `0a2a9cf34ebf51e54e3fcd4a78b754e1e12a9dbe`, one worktree, clean start. Website master `b1633d583b0464cfaa872962904f6a5d4431cb13`, read only. Two unrelated untracked website images left untouched.
- First build used temporary archive, existing dependencies and ignored May 26 snapshot. Bun 1.3.6, Node 26.15.0. CI and Pages instructions pin Bun 1.3.3. Vite requires Node ^20.19 or ≥22.12, ESLint ^20.19, ^22.13 or ≥24. Document compatible Node alongside Bun, verify actual Pages Node. Local `bun test` passed 25 tests, 101 assertions. `bun run typecheck`, `bun run lint`, `bun run format:check`, `bun run build` passed. Node DEP0205 warning during build. Pinned Bun 1.3.3 unverified.
- Existing Chrome and Playwright outside project, production output replayed with schema-checked hosted snapshot. `?q=fips` restored 211 rows on reload, adding SEC-01 yielded zero. Back/Forward between distinct URLs restored 211 and 100 rows. Chip edits replace current entry. No horizontal document overflow at tested widths. Reduced motion retained 150 ms transitions. Keyboard sample and accessibility tree only.
- No live activity fetch, hook invocation or hosted mutation. Deployment build and smoke CLI exercised locally only. Cloudflare settings, token permissions, current GitHub expansion, browser zoom, physical device, screen reader and iOS remain unverified. Android device tools failed twice at startup. iOS unavailable.

### Controlled challenges

| Experiment                                                               | Working control                                                                                              | Challenge and observation                                                                                                                                                                                                                               |
| ------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Publication, `scripts/fetch.ts:94-150`                                   | Two successful lookups with no activity pass                                                                 | Enumerated all 16 ordered pairs of active, quiet, null and thrown error at fixed time. All seven pairs containing errors blocked. All nine others passed. Quiet/quiet and null/null produced identical JSON. Active/quiet and active/null also matched. |
| Recovery, `package.json` deploy-build                                    | Mocked GraphQL error on HTTP 200 exited 1 before build. Prior public and dist files stayed byte-identical    | Two null repositories without GraphQL errors exited 0, replacing both files with zero rows. Next healthy run restored two known commits. Synthetic cases, no claim about frequency on GitHub.                                                           |
| Coverage, `scripts/github.ts:36-59`                                      | Direct plus expanded repo, two activity calls                                                                | Both owner endpoints returned 404. Fetch reported 1/1 successful. Owner disappeared from denominator. A separate null commit node test reported two successes plus one failure for two repos. Publication blocked.                                      |
| Time, `scripts/fetch.ts:66-69,112-139`                                   | At 2026-12-20 00:00 UTC, included Sep 21 00:00 UTC, excluded 1 ms earlier                                    | Accepted Dec 21, dropped invalid date silently, placed exact cutoff before a row 1 ms newer with fractional seconds. Hypothetical input, July order verified.                                                                                           |
| Package, `.github/workflows/ci.yml`                                      | Fixture build copied expected JSON byte-for-byte                                                             | Clean source build passed without `dist/data/events.json`. CI tests compilation. Pages uses a separate fetch-first command.                                                                                                                             |
| Smoke, `scripts/hostedSmoke.ts:146-185`                                  | Recovered feed passed. Missing JSON, null events array and absent frame header each failed                   | Strict mode passed July data, `not-a-date`, packaged all-null and valid quiet feeds on loopback. Eight requests per complete run. HEAD and GET for HTML, JSON, image and first JS asset. No CSS or browser rendering check.                             |
| Test sensitivity, `scripts/fetch.test.ts`, `scripts/repoSources.test.ts` | Allowing one failure instead of zero broke intended `UnhealthyFetchError` assertion. Restoring source passed | Wrong catalog URL and exclusive cutoff each passed all 25 tests independently. Add literal URL expectation and exact boundary cases.                                                                                                                    |
| Selection, Bun 1.3.6                                                     | Misspelled test name alone or file alone exited 1                                                            | Valid file plus missing file exited 0. Skipped focused case exited 0 with zero passes. JUnit showed 25 → 24 → 25 actual passes across clean, skipped and restored runs.                                                                                 |

### Reproduction and scope

- Re-audit used separate `git archive HEAD` copies. First sandboxed install failed on temporary directory access. Setup failures excluded. Clean `bun install --frozen-lockfile --offline --backend=copy` with writable Bun temp installed 179 packages. Formatting, tests, types, lint and build passed on clean install. No change to lock. Fault copy used same dependencies, own output. Restored source and reran tests.
- Selection witness in `scripts/fetch.test.ts`, suite `buildDatasetFromConfig`. Run `bun test ./scripts/fetch.test.ts -t 'records unexpected fetch failures without writing a healthy summary'`. Prefix pattern with X for absent-name control. In disposable copy only, mark same case skipped. Compare `bun test --reporter=junit --reporter-outfile=results.xml` for actual passes by file, suite and name. Confirmed three assertions on restored case.
- Local CLI replay used temporary Bun preload to replace fetch with synthetic replies. One direct repo, one soveng REST result, one recent commit each. Compare success, null and thrown errors. Run `bun run deploy-build`, compare pre/post files, then `bun run hosted:smoke http://127.0.0.1:PORT --strict-headers` against loopback with fixture headers. Temporary drivers excluded from repo. Permanent regression tests pending approval.
- Rechecked [live filter](https://heartbeat.sovereignengineering.io/?q=fips) at 211 rows. Workflow still disabled. SHA-256 prefixes match downloaded July replay data and clean local assets. Feed `2f5f60c229c4a230`, JS `8bce2b7f953035fc`, CSS `053e6f0cd30ee436`, lock `10f8f6eca4793e7e`. Same workload and assets as baseline. Reused prior timings. For future paired trials verify ordered row identities after every action, record misses and tails, alternate run order and exclude competing builds. Two animation callbacks alone cannot prove delivery.

**Next decision** · See [approval scopes](PLAN.md#approval-and-sequence). The detailed plan governs execution order. Hosted actions always require separate authorization.

## Local implementation record · 2026-12-21

Historical audit base `0a2a9cf`. Recovery checkpoint A `7280758`. Nonvisual checkpoint D.3 `8325900`. V.1 checkpoint `4960f13`. Theme `c29dffd`, links and metadata `f70c9d1`, loading layout `7e6e258` and `45cc7c0`. This record covers local verification. The July production findings above are historical.

- **A. Discovery and publication.** Website master catalog, explicit source precedence, paged owner expansion, public visibility, published releases and redacted output. Four healthy active/quiet pairs published. Twelve missing/error pairs blocked. Timeout, interruption, missing repo and Vite failure controls preserved the last good file or independent artifact as applicable. Healthy rerun published a newer generation.
- **A. Delivery.** Strict loopback GET smoke verified generated feed, expected IDs, root, JS, CSS, social image and headers at root and configured base. Exactly 12 h passed. +1 ms, future dates and malformed releases failed. Bounded follow-up waited through the known legacy generation for current coverage. No repeat hook POST. Review fixes tightened membership, sampling counts and release event identity/date/order (`8825248`), stopped on bare 401/403 (`cf095ce`) and covered legacy follow-up (`e01dc62`).
- **C. Data and navigation.** Frozen inclusive 90-day UTC window, ID tie-break, canonical dedup across cohorts, historical IDs and aliases, explicit connection cap counts. Closed-item activity credits the author. One URL owner preserves existing keys, unknown params, hash, reload and same-document Back/Forward. Review added old repo spellings to search and chips (`33d9691`). July replay kept 2,940 ordered events and returned query counts 211, 100 and 0. Both client generations read both feed formats. Website `b1633d58` directly retained 98/141 prior repo spellings. Remaining 43 need live owner lookup before release.
- **D. Dependencies and checks.** Native GraphQL fetch removed Octokit. Installed packages 179 → 170, direct dev declarations 17 → 16, lock entries 224 → 215. Bun fetch replaced curl in smoke. Zod Mini retained one shared schema. Isolated JS gzip 81,754 → 70,879 bytes, CSS unchanged. All 362 owned and 420 independent comparisons matched. Retained React, Vite, Tailwind, Bun and 3 runtime declarations. Removed duplicate URL hooks and the Bun version regex. Kept hosted CI pending authorized branch-rule review.
- **Final verification.** Clean `bun install --frozen-lockfile --offline --backend=copy` and `bun run check` with Bun 1.3.3, Node 26.15.0. A passed 46 tests, D.3 passed 63. Final `45cc7c0` passed 64 tests and 355 assertions across 15 files. Check runs Prettier, Bun tests with fresh named JUnit results, ESLint, offline `deploy-build` with TypeScript/Vite, and strict loopback smoke. Final Git tree `f72bde9`, check tree digest prefix `2ab01a5e3f9de3ab`, lock `b80392545fb9938`. Named-report gate caught typo, skipped, deleted and mixed selections despite Bun exit 0. Wrong catalog URL, relaxed health and exclusive cutoff triggered intended assertions. Unrelated failure received no behavioral credit. Restored source matched byte-for-byte and all 31 named cases passed. Base-to-candidate diff review covered workflows, lock and files. Clean status, no generated artifacts in commits.
- **D.3 browser.** Chrome 159 headless, July digest `2f5f60c229c4a230`, 14,700-row derived stress input. Nine of ten previsual captures pixel-identical. Same six-pixel mobile direct-link variance reproduced within each revision. Keyboard expansion retained focus and exact row order. Filter changes reset paging, equivalent whitespace preserved it. Isolated loader verified retry, late replies, cancellation and tab-return freshness.
- **Paging decision.** Retained 500 initial + 500 per click. Immediate 100+500 improved paired slow clear (1,453 → 302 ms median), but exact 2,000-row delivery took 2,860 → 4,015 ms and one extra click. 100+100 took 5,699 ms and 19 clicks. Deferred search regressed and was dropped. Retained-size `8325900` rotated rerun (3 cold samples per build/profile, 18/18 order/count/request checks) missed the 30% slow-clear goal: 1,031 → 1,159 ms, ranges 956–1,571 and 571–1,211. Slow search 559 → 512 ms, LCP 3,172 → 2,924 ms. Narrow clear 283 → 247 ms. Earlier narrow slowdown failed to reproduce with corrected run rotation. Broad pre-adjustment checkpoint cut encoded July resources 233,467 → 225,286 bytes. Early trial timings overlapped other local checks.
- **V. Visitor UI.** Distinct stale, fresh, legacy, sampled, quiet, no-match and error states passed replay. Retry preserved filters. Collapsed repo count, selected repos, title disclosure, skip link, visible focus, one live count and keyboard expansion to the first new row passed. July 23 split displayed 72/95. Six widths, 320–1,440 CSS px, had no horizontal overflow. At 320 px the first row moved from about 438 px in initial V.1 to 362 px in the final theme. Desktop row pitch stayed 28 px. At `f70c9d1`, sampled muted text and group focus measured 7.89:1. Selected group text measured 14.38:1. Chromium accessibility tree and CSS 200% zoom checked. Script-free description and feed link passed at root and `/mirror/`. Canonical and social image URLs preserved.
- **V. Loading layout.** `7e6e258` deferred footer links until the initial request settled. Controlled 320 px load shift fell from 0.795 to 0.234. `45cc7c0` moved the loading message out of the main layout. The 650 ms delayed-feed probe recorded zero shift entries at 320 and 1,440 px, down from 0.795 and 0.929 at `f70c9d1`. Group focus stayed visible through loading, with settled contrast 4.88:1. Final browser replay passed 40 UI checks, both feed generations in both clients, root and `/mirror/`.

### Final performance

Paired `0a2a9cf` and `45cc7c0` in cold headless Chromium 159. Three runs per revision at 1,440×900 desktop, 360×800 narrow, slow July, slow 14,700-row stress, and exact 2,000-row expansion. Slow profiles used 4× CPU throttle, 150 ms latency and 200/93.75 kB/s down/up. Rotated order. All 30 samples checked ordered row identities, counts and feed, JS and CSS requests. Two searches and clears per run.

| Profile     | Settled clear, median ms | Settled search, median ms | LCP, median ms |
| ----------- | ------------------------ | ------------------------- | -------------- |
| Desktop     | 108 → 81                 | 59 → 43                   | 248 → 236      |
| Narrow      | 83 → 61                  | 45 → 31                   | 172 → 228      |
| Slow July   | 336 → 332                | 183 → 131                 | 2,160 → 2,260  |
| Slow stress | 427 → 358                | 358 → 294                 | 2,552 → 2,668  |

Slow clear ranged 319–361 → 275–374 ms and missed the 30% target. Slow LCP ranged 2,132–2,216 → 2,244–2,356 ms. Slow first rows 1,950 → 1,938 ms, narrow 111 → 134 ms. Slow longest load task 111 → 334 ms median. Exact 2,000 rows took three clicks for both, with summed settled expansion 733 → 914 ms (717–765 → 890–1,031). July Brotli resources 233,467 → 226,704 bytes. JS 76,679 → 69,825, CSS 3,845 → 3,936. Navigation HTML measured separately, 577 → 732 bytes. Load shift zero in all final runs. Slow scroll callback p95 about 17 ms in both. Field INP, displayed FPS and long-term heap behavior remain unmeasured.

Independent Chrome DevTools probe confirmed throttle applied. Same 148,275-byte feed waited 150.2 ms for response under the 150 ms setting, compared with 0.6 ms at normal speed. Same CPU loop and checksum took 138–201 ms at 4× slowdown and 34–63 ms at normal speed.

The initial 25% expansion slowdown failed to reproduce. Three cold rounds rotated the baseline, `45cc7c0` and a local trial with 500 fewer DOM elements. Exact 2,000-row delivery took three clicks in each. Median settled times were 845 ms (756–916), 840 ms (798–917) and 841 ms (825–878), respectively. The smaller DOM showed no measurable gain. Retained `45cc7c0`.

### Lane reassessment

Historical scores → final local scores. Local correctness and observability gains require hosted verification for production credit.

| Lane                             | Score       | Evidence or gap                                                                                                        |
| -------------------------------- | ----------- | ---------------------------------------------------------------------------------------------------------------------- |
| Correctness                      | 1 → 4 local | Correct catalog and fail-closed refresh fixtures.                                                                      |
| Security                         | 3 → 4 local | Explicit public visibility, bounded requests and response checks. Hosted credential scope open.                        |
| Simplicity                       | 4 → 4       | One URL owner and fetch path.                                                                                          |
| Maintenance                      | 2 → 4 local | Clean, documented package and recovery check.                                                                          |
| Organization                     | 4 → 4       | Separate URL, filter, paging and publication ownership.                                                                |
| Performance                      | 3 → 3       | Smaller transfer and faster search. Slow clear goal missed. Slow and narrow LCP rose. Expansion repeat was comparable. |
| Accessibility                    | 2 → 4 local | Named controls, keyboard focus, title reveal and sampled contrast. Screen reader open.                                 |
| Consistency                      | 3 → 4       | SovEng palette and navigation. Compact log retained.                                                                   |
| Architecture                     | 3 → 4       | Static feed with validation before packaging and independent smoke.                                                    |
| Static enforcement               | 3 → 4       | Typed outcomes and shared snapshot validation.                                                                         |
| Runtime evidence                 | 2 → 4       | Pinned runner, fault controls, loopback artifact smoke.                                                                |
| Formal reasoning                 | 2 → 3       | All 16 bounded outcome pairs tested.                                                                                   |
| Documentation and skills         | 3 → 4       | Offline example, check and recovery steps.                                                                             |
| Human decisions                  | 3 → 4       | Full coverage, 12 h and separate release authority documented.                                                         |
| Product contract                 | 2 → 4       | Distinct freshness, sampling, legacy and recovery states.                                                              |
| Data integrity                   | 2 → 4       | UTC, alias, identity, membership and caps verified locally.                                                            |
| Reliability and recovery         | 2 → 4 local | Atomic file recovery and separate package failure control.                                                             |
| Observability                    | 1 → 3 local | Read-only advancement witness. External monitoring open.                                                               |
| Test sensitivity                 | 2 → 4       | Named passes and distinct intentional failures.                                                                        |
| CI and packaging                 | 2 → 4 local | Real deploy-build and strict root/base smoke.                                                                          |
| Dependencies and reproducibility | 4 → 5 local | Pinned frozen build and isolated dependency comparisons.                                                               |
| Privacy                          | 3 → 4 local | Public-only and sanitized artifact controls.                                                                           |
| Compatibility and navigation     | 3 → 4       | Old/new cross-read, aliases, URL replay and root/base.                                                                 |
| Mobile usability                 | 2 → 4 local | Six widths, compact disclosure and touch title reveal.                                                                 |
| Search and sharing               | 3 → 4 local | Canonical, card and static feed links pass. Unfurls open.                                                              |
| Contributor and agent workflow   | 3 → 4       | One offline check, documented delivery.                                                                                |

### Release decisions and rollback

Use `8325900` for previsual rollback, `4960f13` for V.1 interface, `f70c9d1` for the pre-loading-fix theme, `7280758` for isolated recovery. Revert owned commits in reverse dependency order and rerun frozen checks. Independently reversible dependency changes `26a7494` and `b1cdd84` require dependent fixes to be accounted for on revert.

GitHub push, PR, merge and Pages actions require separate approval. Verify branch protections, Pages settings, secrets scope, preview isolation and fetch quota/time budget. Compare live discovery to last good artifact before release. Confirm custom-domain generation and independent age monitoring. Re-enable schedule only with approval and observe two newer six-hour releases. Hosted rollback needs authorization. Strict coverage may block on one repo. Partial publishing, extra pagination, actor changes and rewrite remain separate decisions. Physical mobile, iOS, screen reader, actual browser zoom, exhaustive contrast and card unfurls open.

## Local re-audit follow-up · 2026-12-21

The re-audit challenged `3d1c62a`. At `0f92700`, frozen offline CI passed
74 tests and 497 assertions with Bun 1.3.3 and Node 26.15.0. Strict package
smoke passed at `/` and `/heartbeat/`. May and July snapshots kept all
3,909 and 2,940 legacy rows in both readers. Synthetic active and quiet
snapshots cross-read both ways.

| Lanes from the re-audit             | New local evidence                                                                                                                                                                                                                          |
| ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Reliability, observability, privacy | Missing and mixed lookups report distinct input positions and bounded categories. Quota stops collection. Failed refreshes preserve prior bytes.                                                                                            |
| Product contract, data integrity    | Default catalog blocks lost required cohorts and owners. Shifted alias pages can yield 101 commits with one capped repo.                                                                                                                    |
| Test sensitivity, CI and packaging  | Dropped GraphQL field, altered limit and root-only client fetch each failed the intended check. Restored fixtures passed. Strict smoke rejected feed and HTML redirects. The hook acknowledged only 200 and 204 among the tested responses. |
| Compatibility, search and sharing   | Browser checks at root and subpath held exact row identities across comma selections and history. Historical and canonical repo names matched the same 133 July rows with synthetic current metadata and `canonicalNames`.                  |
| Reliability, visitor recovery       | Held headers and bodies aborted at 30 seconds. Retry restored filters. Truncated responses and intact invalid JSON reached distinct errors.                                                                                                 |
| Dependencies and reproducibility    | Explicit Tailwind inputs produced the same CSS hash in full and staged builds. Six Chromium screenshot pairs at 320, 360, 390, 640, 768 and 1,440 px matched for the CSS-only change.                                                       |

At `6c00fa9`, the focused client and fetch checks passed 17 tests and 110
assertions. Chromium confirmed the visible search label, paging through all
2,940 July rows and per-request coverage on a current fixture.

### Performance trial

Keep the whole static JSON feed and 500+500 paging. Filters use all rows for
counts. The rejected trial added `content-visibility: auto` to event rows at
`0f92700`. Three rotated cold pairs on the July snapshot in Chromium 159 used
a 360×800 viewport, 4× CPU slowdown, 150 ms latency and 200/93.75 kB/s down/up.

| Time in ms, median [min–max] |             Control |           Lazy rows |
| ---------------------------- | ------------------: | ------------------: |
| Settled clear                |       309 [249–566] |       142 [119–270] |
| Settled search               |       147 [139–364] |         83 [63–126] |
| Cold first row in DOM        | 2,109 [2,008–2,627] | 2,096 [2,064–2,264] |
| LCP                          | 2,456 [2,428–3,056] | 2,216 [2,192–2,476] |
| Longest load task            |       411 [337–420] |       185 [167–338] |

A separate expansion probe kept order through 2,000 rows on desktop,
narrow, slow and 14,700-row stress profiles. Slow scroll callback p95
rose from 16.7 [16.7–50.0] to 66.6 [33.4–66.7] ms. Native Find and copy
passed. Chromium's accessibility tree omitted offscreen links, with
746 to 55 exposed links on narrow viewports and 1,005 to 131 on desktop.
The trial missed the accessibility and scroll gates despite 54% faster clear.
The performance lane stays at 3/5. These are local scripted timings.

### Frozen install and follow-up trials

Reinstalled local dependencies at `397388c` with Bun 1.3.3 and
`--offline --frozen-lockfile --backend=copyfile`. Installed packages
fell from 180 to 170 after removing 10 stale packages, including six
Octokit packages. Zero installed versions disagreed with the lock.
Both installs omitted the same 45 optional or platform-specific
entries. The manifest still lists 3 runtime and 16 dev dependencies
and the lock has 215 entries. Typecheck passed with the clean install.
The previous install remains backed up in the local cache.

Chromium 159 trials used the 2,940-event July snapshot, a 360×800
viewport and cold paired loads. Slow runs used 4× CPU slowdown,
150 ms latency and 200/93.75 kB/s down/up.

- **Parser preload dropped.** Three slow cold pairs moved median first
  rows from 3,256 to 2,920 ms and LCP from 5,020 to 4,500 ms. Ranges
  overlapped. Three low-priority narrow pairs moved first rows from
  529 to 615 ms and LCP from 812 to 956 ms. Low-priority preload
  kept a stalled feed GET open after the 30-second timeout and
  through Retry. Control closed the stalled response before Retry.
  Cancellation was measured only for control and low-priority preload.
- **Event row Grid dropped.** Two cold pairs kept the 211 search
  matches and restored the first 500 rows after clear. Grid added
  646 px of horizontal overflow at 360 px, so expansion, scroll and
  accessibility checks stopped. Four slow clears per build gave
  medians of 1,498 ms for control and 1,480 ms for Grid under higher
  host load.
- **Day memo dropped.** Three slow cold pairs reached 2,000 rows in
  three clicks. Median settled expansion totaled 5,629 ms for control
  and 5,547 ms with day memo, a 1.5% difference. Ranges overlapped
  under high host load. All six loads kept exact row order, day counts,
  first-title geometry and request counts. Broader acceptance checks
  stopped after this expansion trial.

Retained whole-feed loading and 500+500 paging. Performance lane stays
at 3/5. These loopback trials established no repeatable gain.

### Static-feed performance follow-up

Trials started at `e8f7d9d`.

- **Compact JSON stopped at the byte check.** At Brotli quality 5, July
  grew from 148,275 to 150,313 bytes and the current-format fixture grew
  from 148,380 to 150,441 bytes. May and 14,700-row stress saved 4.3–4.5 kB,
  about 22 ms at 200 kB/s. Gzip level 6 shrank all four fixtures. Parsed
  values matched across formats. No browser timing followed.
- **Header write guard dropped.** At 360 and 1,440 px, distinct and
  equivalent searches and clear made zero header height writes. The
  initial observer callback and a one-pixel resize each attempted one
  same-value write without changing the style attribute. Disclosure
  and breakpoint changes wrote the new height.
- **Equivalent repo match reuse retained.** Three rotated control/candidate
  pairs used July's 2,940 events at 360×800, 4× CPU slowdown, 150 ms latency
  and 200/93.75 kB/s down/up. Median settled time for equivalent edits fell
  from 44.4 [23.3–69.3] to 37.2 [28.0–67.6] ms (18 edits per build). All
  three slow pairs settled sooner. Desktop settled times were mixed, and
  script time fell in all six pairs across both profiles. Chromium coverage
  showed the candidate skipped event filtering, day counts, page grouping
  and Timeline rendering for equivalent membership. The first desktop trial
  showed slower clears in all three pairs. A separate warm replay with
  queries that changed membership gave mixed clear and narrowing results.
  URL history, exact rows, paging through 2,000 rows, sticky offsets, Find,
  copy and the Chromium accessibility tree passed. The build added 29
  Brotli bytes.
- **Parse worker dropped.** Instrumented slow baseline medians for JSON
  parsing and schema validation were 32 and 102 ms on July, 28 and
  165 ms on the current-format fixture, and 154 and 489 ms on synthetic
  stress. React render through first row commit took 658, 576 and 810 ms.
  The worker increased body-to-App time in all 12 paired legacy and
  current trials. On the slow current-format fixture, median pre-App
  main-thread blocking fell from 105 to 0 ms while body-to-App rose
  from 164 to 273 ms. Slow legacy first-paint opportunity worsened in
  two of three pairs. Chromium CPU slowdown applied to the page and
  left the worker unthrottled. Retry, initial accessibility, Find, copy and alias probes passed.
  Only 2,940-event fixtures entered paired screening.

Keep whole-feed loading and 500+500 paging. Performance lane stays at 3/5.

### Release evidence pending

Hosted CI, Pages overrides, production freshness, actual catalog membership,
provider quota, preview isolation and credential scope still need checks.
Review individual membership removals, compare deployed assets against the
verified build, and confirm independent freshness monitoring plus two
scheduled advances. Physical devices, real browser zoom and screen-reader
announcements remain unverified. Follow the [release gates](PLAN.md) and
[deployment checks](README.md#verify-and-recover).
