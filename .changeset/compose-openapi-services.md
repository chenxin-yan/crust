---
"crustjs": minor
---

Use `service.command("name")` to run a service or add it to another CLI. Replace `app.extend(service.extension).add(...service.commands)` with `service.command(app)`. Keep `.extend(service.extension)` only for standalone client access without generated commands. To mount a service, install entry-only Extensions such as `help()` on the host, not on the service builder.

Mount services inline with `host.add(service.command("name"))` on TypeScript 5.9 and later. Custom commands must use a client with matching auth Contexts, even with `strictFunctionTypes` disabled.

Import `apiCommand` and pass `command: apiCommand` to `defineApi` to enable raw requests and preview. Preview targets are relative to the service. Generated operations remain application commands; raw commands are not exposed to MCP by default.

For actions that stream output, `rendersResult(stdout)` from `crustjs` reports whether the selected Renderer handles the action’s result.
