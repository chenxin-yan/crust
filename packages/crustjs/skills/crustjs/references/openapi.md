# Expose an HTTP API

Pin an OpenAPI 3.0 or 3.1 spec and a trusted `baseUrl`. Import from `crustjs/openapi`. For a checked-in spec use a file URL relative to the defining module, not the caller's working directory.

## Choose the smallest interface

- **Hand-written workflows only:** create `const client = apiClient({ spec, baseUrl })`. Register `.extend(client)` to supply the client and ship the spec. Declare `.use(client)` where you read `await ctx.api`. For Context-based authentication pass `use: [profile]` with `auth`.
- **Named operations:** configure `defineApi({ spec, baseUrl })` and finish with `.command(name, meta?)` or `.command(builder)`. Mount with `.add()` like any command. Don't also install `service.extension`: the command already provides `service.client` and the build hook. Keep entry-only Extensions on the host. In custom commands, `.use(service.client)` from the same authenticated handle.
- **Raw requests:** opt in with `command: apiCommand`. To provide only the service client, build hook and optional raw commands, use `.extend(service.extension)` without generated operations or `.add(group, ...commands)`.

**Raw access bypasses operation exclusions and confirmations.** Leave it off unless intended. Enforce authorization on the server. With MCP, generated and custom application commands are tools by default; exclude unsafe branches with `mcp: false`. Raw `api` and `api preview` are Extension commands and require explicit inclusion.

## Constrain requests

- Use `.each` for broad rules and `.override` by operation ID for exceptions. For a curated CLI exclude by default so a spec upgrade can't silently add commands. Pin sensitive overrides with `expect` (method and path).
- Declare `.use` before `.auth` for Context dependencies. Provide them on the builder or an ancestor. Use `.auth(bearerAuth(auth.token))` for a compatible OAuth client so credentials stay in the resolver, not general fetch logic.
- Pair an operation's `confirm` with `.onConfirm`. Install `confirmation()` on the builder or an ancestor, then chain `.use(confirmation).onConfirm(async (ctx, message) => (await ctx.confirm)(message))` on the API handle. Preview targets are relative to that service and can name generated operations, not hand-written commands.

## Check the assembled CLI

Mount services on separate branches. Copies via `.as()` share build files; give independent file-backed services distinct `id` values to avoid collisions. Parent help doesn't expand a deferred service.

After spec changes, run `crust build` with validation. Check the generated, excluded, deprecated and skipped counts for each mount. Review the example and fix for each skip reason. Exclusions and skips don't fail the build. Check required command paths, flags and schemas in `await snapshot(app)`. The override's `expect` checks the route, not whether a command was generated.

Inject `fetch` to verify denied operations send nothing. Exercise the staged CLI outside the source tree to catch missing spec artifacts.
