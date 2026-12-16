# Crust Docs

Documentation site for the Crust CLI framework, built with [Fumadocs](https://fumadocs.vercel.app) + TanStack Start.

```bash
pnpm run dev
```

## Source-derived references

- Use `<auto-type-table path="…" name="…" />` for object shapes, pointing from the MDX page to the owning declaration. Do not commit generator caches.
- Property tables can omit readonly modifiers, unions, overloads and generic constraints. Label signature sketches as summaries and link owning source files for exact contracts. Source links track `main`; installed declarations describe released versions.
- Keep behavior, computed defaults and rationale authored; `@default` is documentation, not runtime verification. Label curated export summaries as curated.
- A package's `package.json` `description` is its only description. Package READMEs and the root README table repeat it verbatim, checked by `scripts/package-descriptions.test.ts`. Only list installable packages there.
- Register module pages by their URL slug in `src/lib/packages.ts`: package manifests go in `PACKAGES` (`core` → `crustjs`, `crust` → `@crustjs/cli`); a `crustjs/<slug>` subpath gets a description in `MODULES` and shares the framework version. Omit the frontmatter `description` on these pages. The registry feeds page descriptions, the homepage and `<PackageTable group="…" />` on the modules overview (`package-pages.ts`).
- Keep complete, high-risk examples in `examples/` and embed them with `<include lang="ts">…</include>` so the docs TypeScript project checks them. Embed part of a file with `file.ts#name` and `//#region name` / `//#endregion` markers. Partial sketches can remain MDX fences.
- When you add, remove or reorder a page, update its folder's `meta.json` and the cross-links to it.

## Translations

English stays at `/` and `/docs`. Japanese, Spanish and Simplified Chinese use `/ja`, `/es` and `/zh-Hans`. Edit the unsuffixed MDX, sidebar metadata and `src/messages/en/`. When adding or renaming a key in `home.json` or `ui.json`, include the matching key in every locale in the same PR so type checking can pass before sync. Use English as a placeholder if needed. Package descriptions still come from the module registry. Fumadocs falls back to English for new pages until their translations land.

The GT TanStack Start integration uses `<T>` for JSX and `useGT()` for attributes and conditional text in the landing hero. The Vite plugin loads the translated `src/_gt/[locale].json` files. English renders directly from the source. Run `pnpm exec gt validate` from `apps/docs` to check inline source messages offline. The existing `{-$lang}` routes handle URL prefixes, so the router integration disables GT's automatic rewrite. Fumadocs uses GT's locale and switch handler for its language menu.

Keep the CI key out of the dev server environment: GT's Vite plugin exposes `GT_API_KEY` to the browser during development.

Prerendered English pages stay unprefixed. For live HTML requests to `/` or `/docs/...` without a locale, GT checks the locale cookie and then `Accept-Language`. If it selects another supported language, the server issues a temporary, non-cacheable redirect to its prefixed URL before loading the page. Explicit locale paths and Markdown downloads do not negotiate.

After English changes merge to `main`, `.github/workflows/translate-docs.yml` uses the repository secrets `GT_PROJECT_ID` and `GT_API_KEY` to run General Translation and update a reviewable PR. [Approve the bot PR’s CI runs](https://docs.github.com/en/actions/how-tos/write-workflows/choose-when-workflows-run/trigger-a-workflow#triggering-a-workflow-from-a-workflow) before merging. This spends GT credits; ordinary builds and pull requests use checked-in translations without credentials. To rerun manually, dispatch the workflow on `main`.

From `apps/docs`, run `pnpm run translate --dry-run` to preview the inputs without uploading. For a paid sync with the two GT environment variables set, run `pnpm run translate`. CI uses the same command.

1. Crust builds the ignored English catalog from sidebar labels and package descriptions. Edit those sources, not `src/messages/en/catalog.json`.
2. `gt translate` downloads translated pages and messages, rewrites links and generates Fumadocs heading IDs using `gt.config.json`.
3. Crust restores literal CLI examples, checks that heading levels and fragments match English, then formats the results. If a check fails, fix the indicated page before publishing.

Review and commit localized MDX, translated JSON (including `src/_gt/`) and `gt-lock.json` together. Remove the corresponding translated files when deleting a source page.

## Validation

The docs build checks internal documentation links and heading fragments against the prerendered HTML with `bun check-links.mjs`.

Run the existing docs gates from the repository root (also run by CI for docs and package changes):

```sh
pnpm exec vp run --fail-if-no-match --filter ./apps/docs check:types:task
pnpm run lint apps/docs
pnpm run format apps/docs
pnpm --dir apps/docs run test --run
pnpm run build:docs
```
