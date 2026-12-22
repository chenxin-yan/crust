# Expose an HTTP API

Start with a pinned OpenAPI 3.0 or 3.1 document and an explicit trusted base URL. Use `defineApi` from `crustjs/openapi`. Decide whether users need named operations, raw endpoint access or just a client for a hand-written workflow.

1. Pass `spec` and `baseUrl` to `defineApi`. Use a file URL relative to the defining module for a checked-in spec. Each chained call returns a new handle. Register the final handle with `.extend(api.extension)` and add `.add(...api.commands)` for generated commands. Register only one such Extension on the app.
2. Use `.each` for broad selection or naming policy and `.override` keyed by operation ID for exceptions. For sensitive overrides, pin the expected method and path with `expect` so a spec change can't silently retarget the policy. For a curated list, start excluded and opt operations in.
3. Declare Context dependencies with `.use` before configuring `.auth`. For a compatible OAuth client use `.auth(bearerAuth(auth.token))`. Keep credentials in the auth resolver rather than general fetch logic. In a custom command, `.use(api.client)` and `await ctx.api` from the same authenticated handle; `.auth` creates a new client identity.
4. For a confirmed operation, pair its `confirm` message with `.onConfirm`. To use the framework's confirmation prompt, extend the app with `confirmation()` and chain `.use(confirmation).onConfirm(async (ctx, message) => (await ctx.confirm)(message))` on the API handle.

**Generated command policies aren't access controls.** The Extension also contributes a raw `api` command that can reach excluded endpoints and bypass operation-specific confirmations. Enforce authorization on the server. Review generated actions separately if the app serves MCP tools.

For a client without generated or raw commands, import `apiClient` from `crustjs/openapi`. Pass the same `client = apiClient({ spec, baseUrl })` to `.extend(client)` and `.use(client)`. Keep the build hook: it ships the pinned file spec used by `call()`. Supply `use: [profile]` and `auth` together if authentication reads a Context. For both client and service auth, provide every possible dependency on the host and narrow conditional Contexts before reading their values.

Review `await snapshot(app)` when the spec changes. Verify names, flags and output schemas, test rejection before any request with an injected `fetch`, and run the validating build. For a file-backed spec, ship the generated artifact directory beside the executable and exercise a generated command outside the source tree.
