---
name: crust-auth
description: Use when implementing OAuth login, profiles, token refresh, keyring storage or logout in a CLI with @crustjs/auth.
---

# Separate sign-in from API access

Check the provider's registered public client, redirect URI and flows. Use `createAuth` for one server and `@crustjs/auth/oauth` for multiple servers or custom flows. A distributed CLI can't keep an embedded client secret confidential.

## Establish the trust boundary

Declare the issuer, client ID and allowed API origins in code. An environment variable may supply a token, not the allowlist. Pass the actual request destination as `baseUrl` to `token` so the origin check covers both stored and environment credentials. Use the returned value only for that request. Keep credentials out of results, errors, logs and snapshots.

```ts
import { createAuth } from "@crustjs/auth";

const auth = createAuth({
	app: "acme",
	issuer: "https://login.acme.example",
	clientId: "acme-cli",
	apiOrigins: ["https://api.acme.example"],
	scope: "read",
	env: "ACME_TOKEN",
});

await auth.login({
	onUrl: async ({ url, open }) => {
		console.error(`Sign in at: ${url}`);
		await open();
	},
	onCode: ({ message }) => console.error(message),
});
```

**Choose storage before shipping.** Require keyring-backed writes with `strict: true`, or surface `onWarning` for `plaintext-storage` at login and refresh. File permissions aren't encryption. Bun uses `Bun.secrets`. Node needs `@napi-rs/keyring` as a dependency and in `crust.external` for runtime packages. Node binaries can't use this native addon.

## Keep the flows distinct

- Start `login` only on an explicit sign-in path. Display the provided URL even if `open()` fails, and the supplied device message rather than raw protocol data. Send both to stderr. Pass the caller's signal. When automatic flow selection refuses interaction, point CI users to the configured token environment variable rather than forcing a browser.
- For requests, use `await auth.token({ baseUrl, signal })`. A nonblank configured environment token takes precedence, even with profiles. Stored tokens refresh near expiry. For a replay-safe request that receives 401, retry at most once using the returned token's optional `refresh({ signal })`. If the refresh outcome is unknown, ask for sign-in instead of looping.
- For status, use `auth.status()` rather than fetching a token. For multiple accounts enable `profiles` and use `auth.profile(name)` for a single invocation. A successful login changes the remembered current profile. Logout removes a stored login; report local removal separately from remote revocation. It cannot unset a caller's environment variable.

On corruption, preserve the file. `credentialStore({ app, keyring: {} })` from `@crustjs/auth/oauth` can reset one login with `resetCredentials({ key })` after approval. Never pass a missing or undefined key: that deletes every login.

Test with dummy credentials and isolated state: reject an unlisted destination even with an environment token, cancel login before commit, and verify both streams contain no token. Match `AuthError.code`, not provider message text.
