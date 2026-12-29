# Crust telemetry

`crust-telemetry` handles `POST https://crustjs.com/api/telemetry` before the `crust-docs` custom domain. The [collector](src/collector.ts) accepts reports from the official CLIs and the docs site. See the [CLI notice](../docs/content/docs/modules/crust.mdx#telemetry) and [website notice](../docs/src/routes/%7B-%24lang%7D/privacy.tsx).

## Validation

```sh
pnpm -C apps/telemetry check:types
pnpm -C apps/telemetry test --run
pnpm -C apps/telemetry build
```

The offline build uses English MDX filenames and the configured locales. The docs build checks those paths against prerendered URLs. Test with delivery intercepted. Keep invocation logs and automatic source retrieval off.

## Deployment

[Deploy telemetry](../../.github/workflows/deploy-telemetry.yml) runs independently of docs and npm on relevant pushes to `main` or manually on `main`. Keep schemas compatible with installed clients. Verify new fields are accepted before releasing clients that use them.

`pnpm -C apps/telemetry run build:deploy` also reads the public sitemap at build time. This keeps the current release’s paths valid after renames on `main`, without a docs build or a lookup per event. An unavailable or invalid sitemap stops deployment and leaves the previous Worker running.

**Before the first merge**, grant the deploy token Workers Routes Edit for `crustjs.com` and set the PostHog project token (never a personal key) on the new Worker. Its route takes precedence over the existing docs handler as soon as it deploys.

```sh
pnpm -C apps/telemetry exec wrangler secret put POSTHOG_PROJECT_TOKEN
```

After merging, verify the route, IP discard, retention, access and rate limits before the next docs release removes the old handler. Then remove the old secret from `crust-docs`. Removing the secret from `crust-telemetry` stops forwarding. Get approval before uploading source maps or enabling notifications.
