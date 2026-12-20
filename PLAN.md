# Heartbeat implementation plan

2026-12-20 · Full local plan approved · GitHub delivery and hosted work require separate approval

**Goal** · A reader can tell when activity was fetched, what it covers and whether any results are hidden. A maintainer can prove a failed refresh preserved the last usable snapshot. Keep static delivery, shareable URLs and the compact git log.

[Audit and baselines](AUDIT.md) document current behavior. This plan owns execution order and proposed decisions. Engineering-playbook `c9aadf0` informed the verification approach.

## Approval and sequence

**Visual work comes last.** Finish all nonvisual corrections and pass local CI on the combined revision before V. Until then, preserve appearance, copy, layout and controls. Baseline captures and regression comparisons are read-only. After V, only verification and reporting remain locally.

| Scope             | Included                                                                                                                                | Stop point                                        |
| ----------------- | --------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------- |
| Recovery only     | Preparation → A → E for recovery scope, including local CI, health logic, docs and scoped local commits                                 | Verified local recovery candidate                 |
| Full local plan   | Preparation → A → C → D → local CI → V → E. Includes proposed visual direction, local dependency trials, tests and scoped local commits | Final local review and handoff                    |
| GitHub delivery   | Separate authorization for branch push, PR and merge through `gh`                                                                       | Verified merge on master                          |
| Hosted recovery B | Separate authorization for named remote actions only                                                                                    | Verified production result or authorized rollback |

Full local approval allows autonomous work through each local step without repeated approval. Record the A commit so recovery can be reviewed separately. B never runs implicitly. Later phases use fixtures while B is pending. No pushes, PRs, merges, deployments, workflow dispatches, secret changes, live authenticated fetches, external messages or changes to sibling repos under local approval. A rewrite, new runtime dependency or publishing partial data needs another decision.

Fix routine failures and repeat affected checks. Drop an unsuccessful optional experiment and continue. If evidence conflicts, isolate the smallest failing case. Pause affected work only for an unresolved contract, permission, conflicting edit or unavailable required input. Continue independent checks. Report incomplete verification explicitly.

## Preparation

1. Recheck instructions, `git status -sb`, worktrees, staged and unstaged changes, untracked files, current branch, base and remotes. Audited Heartbeat master `0a2a9cf34ebf51e54e3fcd4a78b754e1e12a9dbe`. Compare any drift before relying on findings. Preserve existing audit, plan, ignored snapshots and unrelated work. Start one scoped branch from verified master per [branch workflow](README.md#branch-workflow), proposed `issue/10-heartbeat-recovery` if free. Keep master untouched.
2. Record lock, fixture, source and tool identities. Use fresh source copies under the designated user cache for builds, screenshots, logs and deliberate faults. Include candidate changes in candidate copies. Exclude local env files, generated data and old dist. Keep one writer per output. No shared browser or device sessions.
3. Establish clean control with `bun install --frozen-lockfile`, `bun run format:check`, `bun test`, `bun run typecheck`, `bun run lint` and `bun run build`. [Recorded verification](AUDIT.md#verification-record) used Bun 1.3.6 and Node 26.15.0. Exercise pinned Bun 1.3.3 where available. Record any gap. Start with 25 tests across 11 files. Save exact selections and expected effects. Totals alone cannot establish coverage.
4. Save a small synthetic catalog and GitHub replies for tests. Separately verify July replay input by digest before measuring. If unavailable, reconstruct equivalent cases and remeasure old and new revisions on identical input. Never treat a replacement corpus as the original baseline.
5. Capture existing desktop and mobile views for direct links, expanded repos, long titles and empty results. Preserve public paths, MIT notice, Gigi attribution, OpenSats history and upstream remote. Keep fork-specific changes separable.

## Target architecture

Keep Bun, TypeScript, React, Vite and static JSON for the first release. Keep the existing directory layout. Give each rule one owner and test the interface callers use.

| Module                                                                          | Owns                                                                                | Caller receives                                               |
| ------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- | ------------------------------------------------------------- |
| [Catalog](scripts/repoSources.ts)                                               | Source precedence, parsing, cohort membership, owner discovery                      | Requested repos, memberships, skips and unresolved owners     |
| [GitHub](scripts/github.ts)                                                     | HTTP, public visibility, response validation, paging signals and limits             | Typed activity or explicit absence or failure                 |
| [Events](scripts/events.ts)                                                     | Seven event kinds, identity, actor meaning and timestamps                           | Normalized events with stable links                           |
| [Refresh](scripts/fetch.ts)                                                     | Accounting, window, order, deduplication, publication and file replacement          | Validated snapshot or failure report                          |
| [Dataset](src/types.ts)                                                         | Shared format and valid combinations. Share one pure age calculation across readers | Parsed legacy or current snapshot, freshness at supplied time |
| [Smoke](scripts/hostedSmoke.ts)                                                 | Verify served artifact independently                                                | Stage, cause and exit status                                  |
| [Browser loader](src/lib/loadEvents.ts) and [App](src/App.tsx)                  | Load lifecycle, retry, freshness, composition                                       | Readable state with recovery action                           |
| URL state and [filtering](src/lib/filterEvents.ts)                              | Parse, update and restore filters. Derive matches once                              | Selected controls, matching repos and ordered events          |
| [Timeline](src/components/Timeline.tsx) and [rows](src/components/EventRow.tsx) | Display limits, day totals, links and focus                                         | Visible subset with access to every match                     |

Use real files in disposable directories, a supplied clock for date decisions and controlled replies at the HTTP seam. Keep production and test paths together through validation, serialization and packaging. No second fetcher, state library, routing framework, generic repository layer or directory reshuffle.

## A · Recovery candidate

Use one review question per commit. Split catalog from visibility, format from publishing, smoke from UI, test driver from local CI wiring and each dependency trial from the others. Keep regression cases and docs with their owner. Before each commit review the exact diff, run affected checks and retain the first failure, working control and corrected result. Run full checks at each phase end. References point to [ranked findings](AUDIT.md#findings-and-ranked-backlog).

### A.1 · Catalog and visibility · findings 2, 3

- Change default to `https://raw.githubusercontent.com/soveng/website/master/content/projects.json`. Preserve explicit source, then `SOVENG_PROJECTS_JSON`, then default. Verify literal expected URL independently. Cover file, URL, malformed input, deep paths, duplicate memberships, all link fields, SEC-08 and legitimate empty cohorts.
- Validate nonempty catalog with at least one resolvable GitHub project before adding soveng. Keep skipped site links distinct from unresolved GitHub targets. Cache owner lookups by normalized identity. Exercise REST pages of 100 plus remainder, org-to-user fallback on initial 404, dual 404 and failure after page one. Preserve archive filtering for owner expansion. Only apply production-specific catalog minimums to the default source. Preserve small test overrides.
- Require explicit public visibility for direct and expanded results. Exclude drafts and unpublished releases. Preserve public prereleases. Keep credentials build-only and separate from catalog requests. Use sanitized source labels in output and diagnostics. Test local path, query, fake credential and excluded content markers across logs, JSON and dist. Never log raw upstream errors with request context.

### A.2 · Publication contract · finding 4, gate A1

- Distinguish active, quiet, missing and failed. Record exactly one outcome per requested repo **after** validation and conversion. Check owner resolution separately. Successes + missing + failed + unattempted must equal requested. A completed run has zero unattempted. Distinguish candidate count from canonical repo count.
- Proposed default requires nonempty requests, every required owner resolved, every requested repo successful and no errors. Quiet success is valid. Missing visibility, unexpected exclusions, malformed activity or exhausted quota block publication. A single missing repo can stall refresh. Report the cause safely, keep the old feed and require explicit review before relaxing this policy.
- Add backward-compatible coverage metadata for request and success counts, missing and failed counts, owner resolution and sampling. Validate counts against each other and the actual repo list. Mark results sampled in A. Add per-connection detail in C.1. Keep existing root fields, group names, event IDs and data path. Never publish private names or error bodies. Treat older snapshots as coverage unknown. New release checks require current metadata.
- Calculate generation once per run. Validate complete candidate, write a unique sibling temporary file, close and rename only on success. Clean up owned temporary files on failure. Prevent temporary files entering dist. No local prior file required. Failed fresh builds exit nonzero before packaging. A dirty checkout must never supply a substitute feed.
- Distinguish atomic file replacement from release. Build in a fresh workspace per attempt. A fetch failure leaves prior JSON intact. A later Vite failure may leave valid JSON in the failed workspace. Discard that workspace's output and keep the last successful artifact independent. Verify both failures and a subsequent healthy run.
- Keep serial fetch and current page sizes. Bound request time and total run time. Use a single deadline across pages and repos. Count unattempted requests separately on aborted runs. Stop on rate exhaustion, record safe reset information and respect server retry instructions. Start with no automatic retries. Test timeouts, cancellation and a later healthy run. Never retry a deploy POST automatically.

### A.3 · Smoke and recovery logic · findings 1, 5, gates A2–A3

- Separate publication health, freshness and sampling. Proposed stale threshold **over 12 h**, twice intended cadence. At exactly 12 h pass, at +1 ms classify stale and fail freshness check. Invalid or future generation fails verification. Recalculate on return to tab and threshold crossing without polling GitHub.
- Model loading, quiet, no match, unknown coverage, malformed data and request failure. Test retry, query preservation, cancellation and late replies without changing presentation. V.1 connects these states to the screen.
- Verify root, feed, referenced JS and CSS, social image, content types, cache and security headers. Check status, headers and bytes from the same response. Preserve existing CLI and strict flag. Compare expected generation and event identities with fixture output. Reject previous output even when syntactically valid. Exercise root and a non-root `HEARTBEAT_BASE`. Resolve assets against their deployed base. Keep canonical production URLs stable.
- Keep hook acknowledgment distinct from successful publication. Prepare local verification for bounded read-only follow-up. Test unchanged, advanced, failed and uncertain outcomes against local responses. Leave live scheduler settings alone.

### A.4 · Local CI · findings 3, 14, gate A2

- Introduce `bun run check` as the local CI entry point after frozen install. Run on a clean copy of each candidate. Bind evidence to base SHA, head SHA, tested tree, tool versions and lock digest. Reuse existing scripts. Run format check, Bun tests, lint, typecheck and production build. Avoid duplicate TypeScript work where build already covers the same projects. Preserve focused commands for diagnosis. Keep the package exercise outside Bun test discovery to avoid recursive builds.
- Run package exercise in isolated output with fake credentials and external requests disabled. Drive actual `deploy-build` with synthetic HTTP replies. Serve resulting dist on loopback for strict smoke. Fail unexpected calls. Shut down children and listener even after failure. Keep production builds free of fixture switches.
- Move quality checks from [GitHub Actions](.github/workflows/ci.yml) to local CI. Retire the duplicate workflow after checking required status rules. If rules are unknown or still require it, keep the workflow pending authorized migration. Never bypass protections. Keep [scheduled refresh](.github/workflows/refresh.yml) separate. Preserve empty refresh permissions and hook isolation. No production credentials in tests or untrusted previews.
- Require clean control, deliberate failure and restored control in [acceptance matrix](#acceptance-matrix). Record recovery commit. Hold release if any publication guarantee remains unverified.

## C · Correct data and simplify behavior

### C.1 · Event semantics · findings 6, 10, 12

- Parse dates once and compare instants. Normalize UTC for sorting and day grouping. Use inclusive 90-day lower bound. Tie-break by stable ID. Reject invalid timestamps explicitly. Freeze the window at collection start. Count and omit later timestamps from this snapshot. They can qualify on the next run. Test both endpoints and 1 ms outside each.
- Collect pageInfo for capped connections. Record sampling metadata for V.1. Keep limits 100 commits, 50 PRs, 50 issues, 20 releases. Explain that closed items currently identify the author. No silent switch to closer. Extra pagination needs a measured quota and build-time budget.
- Use canonical owner/name to reconcile aliases across groups. Compare identities internally before changing any public spelling. Preserve existing public identifiers and old repo queries. Deduplicate by canonical repo, event kind and native ID. Merge cohort membership, keep distinct lifecycle events and reject conflicting records. If preserving old identifiers cannot be proved, defer alias consolidation and report the cases.

### C.2 · Remove duplicate state · finding 11

- Replace `useUrlSet` and `useUrlString` with one URL owner. Pure parse and serialize functions, one popstate subscription, one replace per edit or reset. Remove history writes inside state updaters. Preserve unrelated parameters and hash.
- Keep `groups`, `repos`, `types`, `devs`, `q`, comma-list compatibility, explicit repo selections and case-insensitive search. Union within groups, intersect across filter dimensions. Last deselection removes that key. Preserve current replacement behavior and Back/Forward between distinct entries. Exercise unknown values, escaped names and reset. Preserve the current URL format until any ambiguous comma-containing names have a compatible migration.
- Compute group union once for chips and rows. Use one query interpretation. Derive whole-feed totals once per dataset. Keep disclosure local. Separate filtering from paging. Remove superseded helpers and stale comments in the same change. Keep memoization only where measurements support it.

### C.3 · Paging logic and rendering cost · finding 9

- Fix day counts independently of batch size. Derive shown and total counts for split days. Test expansion without duplicates. Keep labels unchanged until V.1. Reset paging on effective filter changes.
- Compare 500, 200 and 100 initial rows in isolated performance trials using unchanged styling and the same fixture. Hold increment constant first. Then trial smaller increments independently. Record the preferred size for V.1. Keep 500 if improvement fails [performance gates](#performance-gates). No virtual list or animation rewrite without stronger evidence.

## D · Dependencies and code cleanup

### D.1 · Dependency decisions

Measure direct declarations, resolved packages, installed count, encoded JS/CSS and affected checks separately. Baseline 3 runtime and 17 development declarations, 224 lock entries including platform variants. One candidate per diff. Keep only verified reductions. Revert failed experiments independently.

| Candidate                           | Trial and acceptance                                                                                                                                                                                                                                 |
| ----------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Smoke CLI curl dependency           | Try Bun fetch with bounded reads and timeouts. Keep CLI flags, strict headers, redirects and failures. Remove subprocess and header parser only if simpler and all smoke cases pass.                                                                 |
| Octokit GraphQL                     | After A and C, compare native fetch through same fixtures. Keep HTTP 200 GraphQL error handling, rate signals, variables, cancellation and redaction. Remove only if fewer dependencies and less maintained complexity. No browser savings expected. |
| Zod                                 | Keep one shared validator. Trial Mini within installed package only if bundle measurement justifies it. Require equivalent acceptance, diagnostics and smaller transfer. Avoid duplicate browser schemas.                                            |
| Tailwind and Vite plugin            | Retain. CSS transfers about 4.1 kB. Defer migration. Keep styles untouched during cleanup.                                                                                                                                                           |
| React, Vite, TS, lint and formatter | Retain working stack. Remove proven unused direct dependencies only. Explain every lock change. No blanket upgrades or new framework.                                                                                                                |

### D.2 · Code and test hygiene · finding 14

- Keep strict TS, local ESLint and Prettier conventions, named units, explicit outcomes and short functions with one policy owner. Avoid speculative wrappers, duplicate schemas, unchecked casts and catch-all fallbacks. Comment constraints and rationale. No formatting sweep.
- Remove obsolete branches, redundant state, no-op checks and unused imports only after tracing consumers. Keep independent expected values in tests. Replace exact README/changelog wording checks with durable guarantees. Retain fork attribution and deployment protections. Update README branch instructions for local CI and GitHub CLI delivery. Local fast-forward remains available for syncing master after GitHub merges. Drop the Bun version-shape test once tool compatibility is exercised.
- Remove unnecessary global window replacement in [filter tests](tests/filterBar.test.ts) or restore it after each test. Keep pure behavior tests beside their owner and integration cases in [tests](tests). Keep public image aliases until compatibility can be proved.
- Update README and changelog with owning changes. Document offline example, supported tools, configuration precedence, recovery and verification. Avoid additional project guides unless repeat mistakes justify them.

### D.3 · Required checkpoint before visual work

Run the complete local checks on combined A, C and D. Verify packaging, fault recovery, URL behavior, keyboard regressions and performance with unchanged presentation. Compare baseline captures on identical inputs. Explain any content differences caused by corrected data. Resolve every outstanding nonvisual correction before proceeding. Record the passing commit as the rollback point. If a later check exposes a nonvisual defect, pause visual work, fix it separately and repeat this checkpoint.

## V · Final implementation stage

### V.1 · Visitor states, accessibility and mobile layout · findings 5, 7, 8, 9

- Show stale rows and UTC timestamp near filters. Explain sampled coverage and actor meaning. Render distinct loading, quiet, no-match, legacy and error states. Offer retry or clear filters without exposing technical errors. Show split-day counts and apply only the verified paging choice.
- Keep heading separate from reset, add main and day headings, skip links, persistent search label, named clear buttons, toggle and disclosure states, accessible event labels and one polite count. Preserve keyboard focus across expansion, filter changes and retry. Avoid hiding focus under sticky controls.
- Keep repository matches collapsed behind a count until requested. Allow collapse during search. Keep active selection visible and distinguish colliding short names. Make full titles available by touch and keyboard. Keep native scroll and visible focus. Remove unnecessary transitions for reduced motion.
- Compare 320, 360, 390, 640, 768 and 1440 CSS px plus actual browser zoom if available. Test keyboard-only navigation, contrast on real backgrounds, long names and mobile sticky behavior. Treat accessibility tree, screen reader and physical device results separately.

### V.2 · Visual identity · finding 13

Apply the [proposed theme](AUDIT.md#theme-decision) only within approved visual scope. Reuse ink, bone and muted colors, red accents, native monospace, 8 px control spacing and 28 px desktop row pitch. Preserve lowercase name, reset mark, seven sigils, short IDs, actor colors and compact day separators. No new fonts, scroll interception, parallax or forced reading stops.

Compare identical stale, fresh, empty, filtered, expanded and long-title screens before and after. Require normal text contrast ≥4.5 to 1 and focus contrast ≥3 to 1. Keep mobile content readable and results reachable. Separate token changes from navigation. Link directly to soveng.com, project archive, catalog edits and Heartbeat source. Preserve canonical, social and legacy asset URLs. Update snapshot wording and add a useful script-free description and feed link.

Finish interface corrections in V.1 before applying the theme in V.2. Compare V.1 against D.3, then V.2 against V.1. Keep theme commits independently reversible. Repeat local CI, browser acceptance and performance checks on the finished result.

## Acceptance matrix

Check logic before V. Reserve visible changes and their screen-level acceptance for V. Use fixed time, independent expected IDs and synthetic fixtures. Each row needs a successful control and the adjacent failure. Verify outputs through the same interface as production. Keep failed observations beside corrections.

| Case          | Must accept                                                                                                                 | Must catch                                                                                                               |
| ------------- | --------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| Catalog       | Primary, nested, extra and owner links, repeated owners, SEC-08, empty SEC-00                                               | Wrong default, invalid JSON, empty catalog masked by soveng, malformed escapes, unresolved owner and incomplete paging   |
| Visibility    | Public repo and published prerelease                                                                                        | Private or unknown visibility, unpublished draft, raw path or secret marker in output                                    |
| Accounting    | All four ordered combinations of active and quiet across two repos                                                          | Remaining twelve combinations containing missing or error, malformed node counted twice, zero requests                   |
| File recovery | Known good → failed → different healthy generation                                                                          | Failed write or interruption before rename changes prior file, failure invokes build, old dist mistaken for new artifact |
| Delivery      | Fresh artifact with expected identity, valid zero events                                                                    | Missing feed, older generation, wrong IDs, invalid array or date, missing headers, HTML substituted for JS or CSS        |
| Refresh       | Age exactly 12 h, later snapshot arrives                                                                                    | Age +1 ms, future generation, unchanged data after hook, second POST after uncertainty                                   |
| Event rules   | Inclusive cutoff, tied times, two distinct PR transitions, historical aliases                                               | Cutoff −1 ms, misordered fractional time, duplicate identity, missing sampling indication                                |
| Filters       | On July data, `?q=fips` yields 211, `?groups=soveng&types=commit&q=website` yields 100, `?q=fips&groups=SEC-01` yields zero | Reload changes ordered matches, reset makes multiple history writes or loses unrelated state                             |
| Interface     | A quiet feed, no matches and network errors each offer correct next action                                                  | Late reply wins after retry, focus lost, search pushes all results offscreen, inactive controls appear selected          |
| Paging        | July 23 contains 95 events. Current 500-row slice shows 72. Verify counts at every split                                    | Lost or repeated IDs, hidden matches unreachable, day label implies incomplete slice is full day                         |
| Runner        | Expected file, suite and test pass, restored source passes again                                                            | Typo, deleted or skipped critical case, mixed valid/missing selection, stale report, unrelated failure credited          |

For test selection, verify Bun JUnit support under the pinned runtime. Check command exit and fresh report for named critical behaviors. Reuse existing tooling. If unavailable, choose the smallest equivalent check and challenge it with the same omissions. Compare retired tests with replacement observations. Preserve failures for wrong URL, exclusive cutoff and relaxed fetch health. A compiler error cannot demonstrate a behavioral regression.

## Performance gates

Use [baseline protocol](AUDIT.md#baseline). Record revision, browser, viewport, corpus digest, CPU and network settings. Separate July replay from 14,700-row stress input. Compare ordinary desktop, narrow and 4× CPU with slow network. Alternate candidate and control order, at least three cold runs each per profile. Preserve failed samples. Repeat ambiguous pairs under the same conditions.

- Before accepting timing, verify expected result identities, order, counts and request totals. Measure first visible output and settled results separately. Compare equal delivered row counts for expansion. Report extra clicks needed to reach 500 and 2,000 rows.
- Track encoded bytes, script, layout, style, long tasks, heap, LCP, shifts, search, clear, expansion and scroll callback gaps. Give sample counts, median and range. No field INP, displayed FPS or leak claim from these proxies.
- Target ≥30% lower median slow clear against paired control. Historical 601 ms implies about 421 ms if reproduced. Keep interaction, load and scroll regressions out. If measurements conflict, retain baseline behavior. No CI timing threshold on shared runners.

## E · Final local review

1. Compare whole candidate against verified base, including untracked files, tests, workflows and lock. Explain removed code and changed behavior. Confirm only intended project files changed. No generated data, screenshots, secrets or private paths in commits.
2. Run clean frozen checks, package and strict local smoke on combined revision. Repeat critical failure and recovery controls. Compare old and new URLs, styles, accessibility and performance. Verify old snapshot in new client and new snapshot in old client. Preserve root and configured base-path behavior.
3. Reassess [26 lanes](AUDIT.md#ratings). Report previous and new ratings only where evidence supports change. List commits, commands, before/after results, dropped trials, limits, remaining risks and exact rollback points. Report local completion separately from production health.
4. Keep one last passing revision per change. Undo only owned changes in reverse dependency order. Recheck the resulting combination. Never reset unrelated work. On interruption, record the last verified revision, pending changes and next check outside the repo.

## GitHub delivery

Local CI supplies verification. Use GitHub CLI for PRs and merging after explicit authorization. This replaces the [current local fast-forward merge instruction](README.md#branch-workflow). Keep scoped issue branches and master as base.

1. Verify repository, remote branch rules, permitted merge methods and Pages triggers. Confirm authorization covers any automatic preview or deployment. Push only the approved issue branch. Never push directly to master.
2. Use `gh pr create --repo soveng/heartbeat --base master --head <branch>`. Include local CI results, tested revision, review scope and gaps. Verify PR URL, base and head with `gh pr view`.
3. Before merging, test the combined tree against current master locally. Recheck base, head, required checks and approvals. Any revision change invalidates affected evidence. Resolve conflicts and rerun local CI. Never use an admin override.
4. With merge approval, use `gh pr merge <PR> --repo soveng/heartbeat --match-head-commit <verified-head-sha>` with the repository-approved merge method. Prefer a merge commit where allowed to preserve individual commits. Keep issue branches. Follow required queue rules.
5. Verify merged state and resulting master tree against tested content. Investigate divergence before claiming success. Fast-forward local master only when safe. A merged PR alone cannot establish hosted recovery.

## B · Hosted recovery, separate authorization

After A and local review, use the exact approved candidate. If C, D or V changed it, repeat package and smoke verification on that revision. Verify Cloudflare Pages branch, build settings, catalog override, credential scope and preview isolation before any authenticated run. Estimate query count against available quota and deployment timeout. Compare discovered projects, cohorts, owners and repo set with the last good artifact. Investigate removals even if every remaining request succeeds. Stop on unresolved coverage. Never hide failures to make a release pass.

With explicit release authorization, verify provider preview and custom domain, including public assets, generation, counts, source and direct links. Confirm independent age monitoring before relying on schedule. With scheduler authorization, re-enable refresh and observe two six-hour cycles. Require newer public data each time. If publication uncertain, inspect run and served state before any retry. Restore last verified deployment or suspend refresh only if authorized. Report actual snapshot age after rollback.

## Deferred decisions

Full history pagination, changes to actor semantics, partial publishing, additional hosted infrastructure and the [native rewrite option](AUDIT.md#dependencies-and-defensive-controls) remain outside the local plan. Consider rewrite separately only if incremental changes miss measured goals. Require equivalent URLs, coverage, access and faster interactions with at least 50% lower initial encoded JS.

## Plan review

**Verdict** · Full local scope approved. Self-review against source, playbook and preserved audit observations. No independent reviewer, implementation sign-off or production verification implied.

### Corrections made during review

| Challenge                                                                     | Resolution                                                                                                                                |
| ----------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| Can visible changes start during cleanup?                                     | D.3 requires completed corrections and passing local CI. V.1 fixes UI, then V.2 applies the theme.                                        |
| Can a GitHub merge use earlier local results?                                 | Recheck PR head and master against local CI evidence. Retest changed inputs before merging through `gh`.                                  |
| Both quiet and all-missing produced identical JSON. Could smoke alone decide? | A.2 rejects missing lookups before writing. All four healthy two-repo cases remain valid. A.3 checks new metadata.                        |
| A fresh timestamp hides a lost owner or removed cohort.                       | A.1 checks discovery separately. B compares membership against previous release. Legitimate empty SEC-00 remains valid.                   |
| Fetch succeeds and Vite fails. Which bytes survive?                           | Separate file and build guarantees. Verify previous artifact unchanged through interrupted write, build failure and recovery.             |
| New health fields could strand July users or let stale data pass.             | Keep reader compatibility and strict release acceptance separate. July remains readable. Use a fresh synthetic fixture for passing smoke. |
| Smaller batches can look faster by showing less.                              | C.3 compares ordered results and equal expansion targets. Keep current batch if gains disappear.                                          |
| Hook accepted but no newer feed, or approval covers local work only.          | B checks the actual public generation. No second POST on uncertainty. Local sequence has no hosted prerequisite.                          |

### Coverage of audit lanes

| Lanes                                                                 | Implementation and evidence                                                               |
| --------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| Correctness, Product contract, Data integrity                         | A.1–A.3, C.1. Compare actual event identities, counts, dates and omissions.               |
| Security, Privacy                                                     | A.1, A.4, B. Public-only data, sanitized outputs, least privilege and hosted scope check. |
| Architecture, Organization, Simplicity                                | Module ownership, C.2 and D.2. One writer per rule. Check removed paths and consumers.    |
| Static enforcement, Formal reasoning                                  | A.2. Typed outcomes and all 16 bounded combinations. No general proof claim.              |
| Runtime evidence, Test sensitivity, CI and packaging                  | A.4 and acceptance matrix. Exact selected tests, preserved failures and final artifact.   |
| Reliability and recovery, Observability                               | A.2–A.3, B. Failure followed by recovery, age checks and externally observed advances.    |
| Compatibility and navigation, Accessibility, Mobile usability         | C.2–C.3, V.1, E. Link replay, input, keyboard, reflow, old and new clients.               |
| Performance, Dependencies and reproducibility                         | Preparation, C.3, D.1. Frozen build, paired measurements and lock review.                 |
| Consistency, Search and sharing                                       | V.2. Same-data captures, metadata, public links and script-free fallback.                 |
| Maintenance, Documentation and skills, Contributor and agent workflow | A.4, D.2, E. One check command, offline example and reviewed removals.                    |
| Human decisions                                                       | Approval table and B. Distinct local, release and scheduler authority.                    |

### Remaining risks

- Strict coverage can block refresh for one inaccessible repo. Resolve source or permission first. A partial-feed policy requires explicit approval.
- Local controls cannot verify Pages settings, GitHub quota, independent monitoring or future schedules. No claim of recovery until observed.
- Pinned Bun compatibility, physical Android, iOS, screen reader and actual card unfurls remain open. Record available evidence without substituting emulation for hardware.
