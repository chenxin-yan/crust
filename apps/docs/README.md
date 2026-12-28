# Crust docs

From the repository root:

```sh
pnpm -C apps/docs dev
```

**Keep `GT_API_KEY` out of the dev server environment.** The translation plugin exposes it to the browser during development.

## Writing docs

Edit English sources only. Update the folder’s `meta.json` and incoming links when moving pages. Preserve linked heading IDs.

- **Guides:** start with the reader’s goal. Give steps in order and link to the reference for options.
- **Modules:** start with purpose, installation and a working example. For Extensions, show registration and CLI output.
- **API references:** show the public signature, inputs, result and failure cases. Use `<auto-type-table path="…" name="…" />` for object shapes. Explain behavior and computed defaults the types can’t express.

Register module pages in [the package registry](src/lib/packages.ts). Omit descriptions from module frontmatter. Keep package descriptions in `package.json` and match them verbatim in [README summaries](../../scripts/package-descriptions.test.ts).

Put complete TypeScript examples in [examples/](examples/) and embed them with `<include lang="ts">…</include>`. Register examples shared with standalone skills in [the authoring test](test/authoring.test.ts).

## Validation

```sh
pnpm check
pnpm -C apps/docs test --run
pnpm -C apps/docs build
```

Use full Git history for sitemap dates. For stale Worker types in your editor, run `pnpm -C apps/docs run cf-typegen`. Don’t edit generated declarations.

## Translations and releases

The [release workflow](../../.github/workflows/release.yml) generates translations. Fix the English source or General Translation (GT), not the release branch. For GT-only corrections, set `CRUST_GT_FORCE_DOWNLOAD=true` in Actions before refreshing the release PR and remove it after merge.

Wait for the latest release refresh and **CI passed**, including **Docs build**, before merging. Local checks use checked-in translations. To check English alone, follow **Check English sources before translation** in [CI](../../.github/workflows/ci.yml) **in a disposable checkout**. It overwrites translations.

## Telemetry

See the [CLI notice](content/docs/modules/crust.mdx#telemetry), [website notice](src/routes/%7B-%24lang%7D/privacy.tsx) and [accepted events](src/lib/collector.ts).

**First rollout:** deploy the collector and notices from the reviewed release checkout before publishing the CLIs. The normal release workflow deploys docs afterward.

Deploying with `POSTHOG_PROJECT_TOKEN` set enables forwarding. Use a project token, never a personal key. Remove the secret to stop forwarding.

Before deployment, verify IP discard, retention, access and rate limits. Keep automatic source retrieval off. Test with delivery intercepted. Get approval before uploading source maps or enabling notifications.
