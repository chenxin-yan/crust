# Crust Docs

Documentation site for the Crust CLI framework, built with [Fumadocs](https://fumadocs.vercel.app) + TanStack Start.

```bash
pnpm run dev
```

## Source-derived references

- Use `<auto-type-table path="…" name="…" />` for object shapes, pointing from the MDX page to the owning declaration. Do not commit generator caches.
- Property tables can omit readonly modifiers, unions, overloads and generic constraints. Label signature sketches as summaries and link owning source files for exact contracts. Source links track `main`; installed declarations describe released versions.
- Keep behavior, computed defaults and rationale authored; `@default` is documentation, not runtime verification. Label curated export summaries as curated.
- A package's `package.json` `description` is its only description. Package pages (`modules/<slug>.mdx` or `modules/<slug>/index.mdx`) take it as their frontmatter `description` (`src/lib/collections.ts`), and `<PackageTable group="…" />` on the modules overview renders it (`package-pages.ts`); package READMEs and the root README table repeat it verbatim, checked by `scripts/package-descriptions.test.ts`.
- Keep complete, high-risk examples in `examples/` and embed them with `<include lang="ts">…</include>` so the docs TypeScript project checks them. Embed part of a file with `file.ts#name` and `//#region name` / `//#endregion` markers. Partial sketches can remain MDX fences.
- When you add, remove or reorder a page, update its folder's `meta.json` and the cross-links to it.

## Validation

The docs build checks internal documentation links and heading fragments against the prerendered HTML with `bun check-links.mjs`.

Run the existing docs gates from the repository root (also run by CI for docs and package changes):

```sh
pnpm exec vp run --fail-if-no-match --filter ./apps/docs check:types:task
pnpm run lint apps/docs
pnpm run format apps/docs
pnpm --dir apps/docs exec vp test run
pnpm run build:docs
```
