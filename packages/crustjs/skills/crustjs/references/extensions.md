# Add behavior across commands

Use a function for shared logic, a [Context](contexts.md) for a dependency an action requests, and an Extension for behavior that runs independently of the action or contributes flags, commands or metadata.

## Prefer built-ins

Import from `crustjs/extensions` unless noted.

- Attach `help()` at the root for `--help`, `helpCommand()` for `app help deploy`, or both with `.extend(help(), helpCommand())`. Unlike `--help`, the command runs `preRun` gates; check `command.extension === helpCommand.id` to identify it. Rename contributed commands with a literal `commandName` where supported so typed paths stay checked.
- For missing arguments or flags, install `prompts()` from `crustjs/extensions/prompts` and declare a `prompt` on the input. Supplied values skip the question; a default can still be offered. Typed and noninteractive calls use normal validation. For a conversation inside the action, use `canPrompt()` from `@crustjs/prompts`. Never treat a noninteractive run as consent.
- Before a mutation, install `confirmation()` on the command or an ancestor and declare `.use(confirmation)` on the command. Return previews first. Then `const ask = await ctx.confirm` and `await ask(message)` before writing. Refusal throws. Noninteractive callers need explicit approval (`--yes`).
- For agents, use `schema()` for `--llms` and per-command schemas, `search()` when the index is too large, and `nextSteps()` for follow-ups or recovery. Suggestions go to stderr even under `--json`; keep secrets out.
- For usage reporting, attach `telemetry({ env, enabled, send })` at the root. Choose `"opt-in"` or `"opt-out"`. For a companion CLI, `managedBy` names the root CLI whose preference it reads instead of installing a local command. Match `env` and `enabled` on both. Keep delivery policy in `send(event, ctx)`: use `ctx.interactive` and `event.ci` separately, write notices through `ctx.stderr` and pass `ctx.signal` to the transport. `timeoutMs` bounds the wait, not the lifetime of a socket.
- `jsonInput()` takes a flat object of argument and flag names, not the nested `run()` shape. Keep Extension switches on argv. Configure [JSON output](io.md) separately with `json()`.

## Place the policy

Attach with `.extend(...)`. Keep entry-only Extensions such as `help()`, `version()` and `json()` on the host so reusable commands can mount under another CLI.

- Start with `defineExtension("acme:policy")` from `crustjs`. The default scope is the attached subtree. Reuse an ID on disjoint branches, never twice along one path. Pass `{ scope: "root" }` to `defineExtension` for `.renderer()` or required root metadata. Only one Extension can set `.renderer()`. Narrow a dynamic scope before declaration. Return a chain on the supplied handle in `.factory()` to preserve its ID and scope.
- `.flags()`, `.add()` and local handlers belong to the attachment command. Use `.globalFlags()` for descendants too. Hook Contexts, provider defaults and lifecycle hooks follow the subtree. Pair module augmentation with `.owns()` on the same definition kind. Install the owner on the command or an ancestor: imports make the key visible project-wide, but TypeScript checks known missing owners at entry and preparation checks dynamic registrations.
- Read owned flags from `ctx.flags`. Inspect `ctx.input.args`, `ctx.input.flags` and `ctx.input.sources` for the routed command; re-read after binding. Don't coordinate through another Extension's flags. Use `ctx.scope` for the attachment point. Section targets are relative to it; `ctx.commandPathOf(def)` and `ctx.parseCommandArgv(path, argv)` use absolute canonical paths including the root.

## Choose the hook

Import `bindDefaults`, `bindText` and `bindInput` from `crustjs`.

- Apply settings in `setup` and restore them with `defer`. Use `handle` for a flag that takes over. Supply stored values with `defaults` and `bindDefaults` so explicit and environment input win.
- Gate actions in `preRun`. Exempt routes such as login itself. Return a callback for interaction that should wait until all gates pass. Use `bindText` or `bindInput` instead of mutating flags. Hook inputs are pre-validation values; reading a flag-owning Context before validation rejects. Bare groups, handled flags and early failures can skip validation.
- In `onResult`, narrow the validated result without mutating it. Return `undefined` to decline or a decision with `exitCode`, `print` or both. The first decision wins as a whole. Order specific handlers before fallbacks. An action's exit code wins; a result renderer or command printer replaces only the fallback printer.
- Observe outcomes in `postRun`. Enrich errors in `onError`; return a printer only to replace the error line. The renderer's error handler takes precedence. Test with `captureExecute`: typed `run` skips error rendering. Cover invalid argv, handled flags and cancellation. Cancellation skips `onError` and `Renderer.error`.
- Generate files with `.build(({ snapshot, scope, stderr }) => …)`. Each placement sees the frozen root tree and its own scope. Use `stderr(message)` for build notes; throw to fail the build. Use an Extension-specific directory. Repeated placements may share an identical path only with identical bytes; duplicate paths within one placement fail.

Setup, gates and error hooks run from host to child. Defaults and result handlers start at the child so the host can supply fallbacks. Within a scope these follow registration order. Post-run unwinds entered scopes in reverse order, then cleanup runs last-in, first-out.
