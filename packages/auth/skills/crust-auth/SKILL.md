---
name: crust-auth
description: Implement OAuth sign-in, API credentials, profiles or logout in a CLI using @crustjs/auth. Use for browser versus device flow, refresh errors and keyring fallback.
---

# Separate sign-in from API access

Check the installed `@crustjs/auth` declarations and the provider's registered public client, redirect URI and supported flows. Use `createAuth` for a single server. Reserve `@crustjs/auth/oauth` for multi-server selection or a custom flow. A secret embedded in a distributed CLI isn't confidential.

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

The example shows the login interaction, not a storage policy. Before shipping, choose one:

- Require keyring-backed writes with `strict: true` on `createAuth`. Check that the target runtime has a keyring provider: Bun uses `Bun.secrets`; Node needs `@napi-rs/keyring`.
- If unencrypted fallback is acceptable, surface `onWarning` for `plaintext-storage` on login and token refresh. Restrictive file permissions aren't encryption.

## Keep the flows distinct

- Start `login` only on an explicit sign-in path. Display the provided URL even if `open()` fails, and the supplied device message rather than raw protocol data. Send both to stderr. Pass the caller's signal. When automatic flow selection refuses interaction, point CI users to the configured token environment variable rather than forcing a browser.
- For a request, use `await auth.token({ baseUrl, signal })`. A nonblank configured environment token takes precedence, even with profiles. Stored tokens refresh near expiry. For a replay-safe request that receives 401, retry at most once using the returned token's optional `refresh({ signal })`. If the refresh outcome is unknown, ask for sign-in instead of looping.
- For status, use `auth.status()` rather than fetching a token. For multiple accounts enable `profiles` and use `auth.profile(name)` for a single invocation. A successful login changes the remembered current profile. Logout removes a stored login; report local removal separately from remote revocation. It cannot unset a caller's environment variable.

Test with dummy credentials and isolated state: reject an unlisted destination even with an environment token, cancel login before commit, and verify both streams contain no token. Match `AuthError.code`, not provider message text.
