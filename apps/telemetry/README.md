# Crust telemetry

`crust-telemetry` handles `POST https://crustjs.com/api/telemetry` before the `crust-docs` custom domain. The [collector](src/collector.ts) accepts reports from the official CLIs and the docs site. See the [CLI notice](../docs/content/docs/modules/crust.mdx#telemetry) and [website notice](../docs/src/routes/%7B-%24lang%7D/privacy.tsx).

## Validation

```sh
pnpm -C apps/telemetry check:types
pnpm -C apps/telemetry test --run
pnpm -C apps/telemetry build
```

The offline build uses English MDX filenames and the configured locales. The docs build checks those paths against prerendered URLs. Test with delivery intercepted. Keep invocation logs and automatic source retrieval off.

## CLI exceptions

The CLI checks the first stack frame locally. The collector sends a separate `$exception` event with the CLI release, command, failure stage, CI flag, host runtime and platform. The fingerprint groups the same site and error type across releases. Use the event’s `release` property for the exact CLI version. The issue description refers to the first report, not the latest one.

Keep the collector’s allowed sites in sync with [the CLI](../../packages/crust/src/exception.ts). Deploy the Worker first: an older collector rejects a command report that contains an unknown site.

## Deployment

[Deploy telemetry](../../.github/workflows/deploy-telemetry.yml) runs independently of docs and npm on relevant pushes to `main` or manually on `main`. Keep schemas compatible with installed clients. Verify new fields are accepted before releasing clients that use them.

`pnpm -C apps/telemetry run build:deploy` also reads the public sitemap at build time. This keeps the current release’s paths valid after renames on `main`, without a docs build or a lookup per event. An unavailable or invalid sitemap stops deployment and leaves the previous Worker running.

Grant the deploy token **Workers Routes Edit** for `crustjs.com`. Store the PostHog project token (never a personal key) as a Worker secret:

```sh
pnpm -C apps/telemetry exec wrangler secret put POSTHOG_PROJECT_TOKEN
```

Removing this secret from `crust-telemetry` stops forwarding. Verify the route, IP discard, retention, access and rate limits. Get approval before uploading source maps or enabling notifications.

If migrating from `crust-docs`, remove its old `POSTHOG_PROJECT_TOKEN` only after the docs release removes the old handler and you verify the new route.
