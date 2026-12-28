# Crust Docs

Documentation site for the Crust CLI framework, built with [Fumadocs](https://fumadocs.vercel.app) + TanStack Start.

```bash
pnpm run dev
```

## Page structure

| Page                                       | Start with                                     | Then cover                                                |
| ------------------------------------------ | ---------------------------------------------- | --------------------------------------------------------- |
| Module (including the Extensions overview) | Purpose, `## Install`, `## Quick example`      | Main operations, options, failures, advanced uses         |
| Individual Extension                       | `## Usage`: import, registration, CLI result   | `## Options` if configurable, behavior, errors and limits |
| Core API                                   | Public signature or type name and what it does | Example where helpful, inputs, result, failure cases      |
| Guide                                      | The reader's goal                              | Steps in task order. Link to the reference for options.   |

Index pages help readers choose. Omit sections that don't apply. Keep shared rules in one place and preserve linked heading IDs.

- Show the smallest working example and its result. Label partial transcripts.
- Use sentence case and one idea per paragraph. Use bullets for independent rules and tables for comparisons.
- Put prerequisites and safety warnings before the step they affect. Keep recovery instructions visible outside collapsed property tables.

## Source-derived references

- Use `<auto-type-table path="…" name="…" />` for object shapes, pointing from the MDX page to the owning declaration. Do not commit generator caches.
- Property tables can omit readonly modifiers, unions, overloads and generic constraints. Label signature sketches as summaries and link owning source files for exact contracts. Source links track `main`; installed declarations describe released versions.
- Keep behavior, computed defaults and rationale authored; `@default` is documentation, not runtime verification. Label curated export summaries as curated.
- A package's `package.json` `description` is its only description. Package READMEs and the root README table repeat it verbatim, checked by `scripts/package-descriptions.test.ts`. Only list installable packages there.
- Register module pages by their URL slug in `src/lib/packages.ts`: package manifests go in `PACKAGES` (`core` → `crustjs`, `crust` → `@crustjs/cli`); a `crustjs/<slug>` subpath gets a description in `MODULES` and shares the framework version. Omit the frontmatter `description` on these pages. The registry feeds page descriptions and `<PackageTable group="…" />` on the modules overview (`package-pages.ts`).
- Keep complete, high-risk examples in `examples/` and embed them with `<include lang="ts">…</include>` so the docs TypeScript project checks them. Embed part of a file with `file.ts#name` and `//#region name` / `//#endregion` markers. Partial sketches can remain MDX fences.
- Keep installable skills self-contained. When a skill needs the same code as a docs example, register the region in `shared` in `test/authoring.test.ts`. The test checks the copy against the example and compiles each skill's TypeScript blocks independently.
- When you add, remove or reorder a page, update its folder's `meta.json` and the cross-links to it.

## Translations

English stays at `/` and `/docs`. Japanese, Spanish and Simplified Chinese use `/ja`, `/es` and `/zh-Hans`. Edit only the unsuffixed MDX, sidebar metadata, English JSX and `src/messages/en/`. CI rejects changes to localized MDX, non-English message files, `src/_gt/` and `gt-lock.json` outside the automated release PR. Package descriptions still come from the module registry. Fumadocs falls back to English for new pages until their translations land.

The GT TanStack Start integration uses `<T>` for JSX and `useGT()` for attributes and conditional text in the landing hero. The Vite plugin loads the translated `src/_gt/[locale].json` files. English renders directly from the source. Run `pnpm exec gt validate` from `apps/docs` to check inline source messages offline. The existing `{-$lang}` routes handle URL prefixes, so the router integration disables GT's automatic rewrite. Fumadocs uses GT's locale and switch handler for its language menu.

Keep the CI key out of the dev server environment: GT's Vite plugin exposes `GT_API_KEY` to the browser during development.

Prerendered English pages stay unprefixed. For live HTML requests to `/` or `/docs/...` without a locale, GT checks the locale cookie and then `Accept-Language`. If it selects another supported language, the server issues a temporary, non-cacheable redirect to its prefixed URL before loading the page. Explicit locale paths and Markdown downloads do not negotiate.

The [release workflow](../../.github/workflows/release.yml) runs General Translation (GT) when Changesets creates or refreshes the release PR on `main`. Docs-only changes update a pending release or wait for the next one. Only release preparation needs `GT_PROJECT_ID` and `GT_API_KEY` and spends GT credits. It restores literal CLI examples, checks translated headings and removes translations of deleted pages and message files.

### Before merging a release PR

1. Wait for the **Release** run covering the latest English changes on `main` to finish. Check that the release branch contains those changes. If GT failed, fix the source or GT issue and rerun the failed job. Do not merge the previous release commit while a refresh is pending or failed.
2. Review the generated files alongside the package versions. On the latest release PR commit, select [**Approve workflows to run**](https://docs.github.com/en/actions/how-tos/write-workflows/choose-when-workflows-run/trigger-a-workflow#triggering-a-workflow) if prompted. Wait for **CI passed**, including **Docs build**, on that commit. The earlier checks on English copies do not validate the generated translations.

Make corrections in English or GT, not on the release branch. For GT-only corrections, set the Actions repository variable `CRUST_GT_FORCE_DOWNLOAD` to `true` before refreshing the release PR. Leave it set until that release merges, then remove it. This downloads corrected translations even when the English source matches `gt-lock.json`; it does not force retranslation.

### Checking English changes

Run `pnpm run translate --dry-run` from `apps/docs` to preview inputs without uploading. The English catalog is generated from sidebar labels and package descriptions; do not edit `src/messages/en/catalog.json`.

Local checks use the checked-in translations. A new English message key can cause missing-key errors in `src/lib/i18n.ts`, and old localized MDX can reference deleted examples or types. To check the English source in isolation, run the **Check English sources before translation** step from [CI](../../.github/workflows/ci.yml) in `apps/docs` in a **disposable checkout** before the validation commands below. It overwrites translated files. Release PR and pre-publish checks use the generated translations instead.

## Search

The build prerenders one Fumadocs index per language at `/api/search/<locale>.json`. The browser downloads the current language’s index on the first query and searches it locally. A missing index would force the Worker to build it on demand, which can exceed Cloudflare’s resource limits. The build fails if any index is missing or empty.

## Worker types

`pnpm run dev`, `pnpm run build` and `pnpm check:types` run `pnpm run cf-typegen` first. Run it directly in `apps/docs` to refresh editor types after a checkout or a change to `wrangler.jsonc` or `src/worker`.

Wrangler generates the runtime and bindings in `src/worker/worker-configuration.d.ts`. The separate `src/worker` TypeScript project exposes only the adapter's declarations to the docs app, so Worker globals don't replace browser DOM types. Declare optional secrets in `src/worker/env.d.ts`, not as required deployment secrets. Do not edit or commit generated files.

## Usage events

The docs Worker accepts POSTs at `/api/telemetry` from the site, `crust` and `create-crust`. Without a project token it drops events. No build-time key or browser SDK is needed.

1. Create a dedicated **US** PostHog project on the free plan. Under **Settings → Project → IP data capture configuration**, enable **Discard client IP data**. Leave cookieless server hashing off. The Worker disables GeoIP enrichment and profile processing per event. Neither client loads a PostHog SDK or records sessions. Keep the one-year retention and restrict project access to maintainers. Check the [CLI](content/docs/telemetry.mdx) and [website](content/docs/website-privacy.mdx) notices before enabling collection.
2. Check that rate-limit namespace `731094` is unused by other Workers on the account. Workers Logs are disabled for the whole Worker. The release workflow deploys docs **after** npm publication. Release the telemetry changes together. For the first rollout, run `pnpm -C apps/docs run deploy` from the reviewed release checkout before publishing so the privacy notice and collector are already available. This also deploys any pending docs changes.
3. In the Cloudflare dashboard, add `POSTHOG_PROJECT_TOKEN` as a secret on the production `crust-docs` Worker. Use the PostHog **project token** (`phc_…`), not a personal API key. Remove the secret to stop forwarding. Clients can still contact the Worker.
4. Verify a landing-page copy in PostHog's activity feed. Check that the only application properties are manager, placement and locale, with no IP, geo or person profile. Use total events, not unique users: every event has a different ID.

For adoption, count `monthly_active_installation` events by UTC calendar month, never unique IDs or a rolling 30-day sum. The two CLIs share one private `telemetry-activity.json` in the Crust state directory. The first eligible non-CI run claims the month under a lock before sending. Lost requests undercount; state resets and ephemeral environments can overcount. Count `project_created` only after scaffolding and any requested install and Git steps succeed. It does not count distinct projects or people. Neither event can measure retention.

For CLI trends, split `command_finished` and `project_created` by the boolean `ci`. CI means the `CI` environment variable is set to a nonempty value other than `0` or `false`. Compare automation and local workloads separately. Break down commands by command, version and host OS. Use `duration_ms` on completed runs for percentiles and duration ranges. Exclude `cancelled` from failure rates. Runtime and artifact come from resolved plans or validated publish manifests. `host_runtime` runs the CLI, not the build output. Applied optimizations describe completed builds only: package launcher coverage is per entry, Node binary cache coverage is per target. Derive target count from `targets`. Failed and cancelled builds can report partial phase times. Compilation sums all entry and target attempts, including launcher fallbacks. Output size totals executables or package bundles with sidecars, excluding binary root launchers, metadata, included directories and Extension artifacts. Failure categories group stages by subsystem, not root cause. The `command` stage means no more specific stage was recorded.

For docs, compare `install_copy` by placement before inferring package manager preference. A GitHub `outbound_click` with `placement: "star_invite"` measures a click, not a star. Count one `search_completed` per selection or dismissed visit with results shown after an edit. Dismissal uses the last such count, not a list retained from a previous visit. Discard visits closed before any result set appeared; an empty set that was shown counts as zero. Reopening and choosing a retained result is a new interaction. Rank counts pages, not matching headings or table rows. Count `markdown_copy_click` as intent, not clipboard success. Group `docs_feedback` by page and helpfulness. `feedback_reason` is an optional separate action after a No vote, not another vote. Delivery is best effort and the endpoint is public: counts can be incomplete or spoofed. The CLI limits requests to 250 ms to protect command latency. Slow networks and cold starts can be underrepresented. Cloudflare Web Analytics remains separate.

## First-party error tracking

Only the official `crust` CLI reports [exceptions](https://posthog.com/docs/error-tracking/installation/manual). No browser, Worker, initializer or generated CLI fault reporting. The same preference, notice, preview and deadline cover an eligible command and its optional fault. Attribution requires a native error from a registered function at the first frame's position in the installed bundle. Startup failures, signals, third-party exceptions and incompatible stacks can go unreported.

The Worker emits a separate event with a new random ID, release, code, type and generated position. The fingerprint groups by CLI site and type, not location or release. Count occurrences, not affected people. Ordinary project and tool failures remain in command failure statistics.

**Release gate:** deploying with `POSTHOG_PROJECT_TOKEN` set activates forwarding. Before deployment, verify privacy controls, disable automatic source retrieval, review project and per-issue ingestion limits, and check retention and access controls. Verify grouping and the absence of sensitive fields locally with delivery intercepted. Do not route production reports into public destinations.

### Private release maps (not enabled)

Current frames are manually resolved site labels and generated coordinates, not automatically symbolicated originals. For a future production rollout, create hidden maps from the **exact** release bundles, outside published assets and npm packages. Retain only first-party mappings, strip source contents and absolute paths, and reject vendor entries and unknown sources. Never process a project built by a user. Verify against a known failure locally. Before enabling symbolication, obtain approval for private artifact storage, retention and upload access. Follow the [release upload procedure](https://posthog.com/docs/error-tracking/upload-source-maps/cli) with release-specific chunk IDs in deployed assets and frames. Verify resolution in an approved test project before relying on it. A release property alone does not associate a map.

### Alert plan (not enabled)

Get approval for a private destination and notification fields before enabling [alerts](https://posthog.com/docs/error-tracking/alerts). Limit messages to site code, release, counts and an authenticated dashboard link.

- Configure notifications for new and reopened issues. Start spike detection with a minimum of five occurrences per five minutes and tune against the observed baseline.
- Compare the current CLI release’s failed / (completed + failed) rate with the preceding release for the same command and `ci` value. Start with a daily check, at least 100 non-cancelled runs per release, and a rise of five percentage points for two consecutive days. Use a filtered insight alert or scheduled query if the product cannot express the sample floor and comparison together. Review expected tool and project failures before calling a change a regression.

## Validation

The docs build runs `bun check-links.mjs` on the prerendered HTML to check links, heading fragments, canonical URLs and unique page titles per language. The release checkout needs full Git history for per-page sitemap dates.

Run these checks from the repository root. `pnpm check` includes the docs type check and `gt validate`. The type check runs `wrangler types` first. To refresh `worker-configuration.d.ts` for your editor without running the checks, use `pnpm -C apps/docs cf-typegen`.

```sh
pnpm check
pnpm -C apps/docs test --run
pnpm -C apps/docs build
```
