---
"@crustjs/auth": minor
---

**Breaking:** `auth.token({ baseUrl })` now checks a token from the `env` variable against `apiOrigins`, as it checks the stored login's: a `baseUrl` whose origin is not one of them throws `CredentialMismatchError` (`reason` `"origin"`) before anything is sent, so `bearerAuth(auth.token)` on an `@crustjs/openapi` handle no longer sends that token to another origin. The check reads neither the credentials file nor the keyring, and `auth.token()` without `baseUrl` still returns the token. A CLI that sends an `env` token to another origin adds that origin to `apiOrigins`. A stored login records the `apiOrigins` it was made with, so after that change its users must log in again (`CredentialMismatchError`, `reason` `"origin"`); an `env` token needs nothing.

A `baseUrl` that is not an absolute URL, such as `""`, now throws `OAuthConfigError` (`reason` `"invalid-url"`) from `auth.token()` and a token source's `get()` instead of a `TypeError`.
