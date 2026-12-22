# Add behavior across commands

Use a Context when the action chooses to pull a dependency. Use an Extension when behavior must run without the action asking, contributes commands or flags, or owns definition metadata. Install it once on the application with `.extend(...)`.

## Prefer existing contracts

- For `--help` use `help()`. To also support `app help deploy`, import `helpCommand` from `crustjs/extensions` and pass `help({ command: helpCommand })`. The command runs `preRun` hooks; the flag does not.
- To rename a built-in command, pass a literal `commandName` (e.g. `search({ commandName: "find" })`) so `run()` keeps checking paths.
- For a missing argument or flag on an interactive command, install `prompts()` from `crustjs/extensions/prompts` and give the definition a `prompt` question. Supplied values skip the question; a declared default can still be offered. Typed `run` and noninteractive execution use normal validation instead. For a conditional conversation inside the action, use `canPrompt()` from `@crustjs/prompts`. It is false while a renderer decision is pending and when the renderer sets `interactive: false`, including `--json`. Never infer consent from that restriction.
- To confirm a mutation, install `confirmation()` from `crustjs/extensions`. Declare `.use(confirmation)` on each command (including the root) that asks for confirmation. Finish any preview branch first, then `const ask = await ctx.confirm` and `await ask(message)` before the write. Refusal throws. Noninteractive callers must confirm explicitly with `--yes`.
- For structured input use `jsonInput()` from `crustjs/extensions`. It accepts a flat object keyed by argument and flag names, not the nested typed-run shape. Extension switches stay on argv. Use `schema()` for introspection and `json()` independently for output.

## Choose a hook by when its inputs are ready

Create a stable, unique ID with `defineExtension("acme:policy")` from `crustjs`. If adding a definition key, register its runtime owner as well as its TypeScript augmentation. Merely declaring a key won't install an Extension.

- Use `.flags(record)` for root-only switches like `--version` and `.globalFlags(record)` for switches like `--help` on every command. Both take ordinary flag definitions. Declare globals first if a root-only flag `requires` them. For shared command inputs use a Context, not an Extension switch.
- In hooks, `ctx.flags` follows the Extension's declarations and the Contexts it uses. A root-only flag is absent on children even when a child reuses its name. For command-wide reads use `ctx.input.args`, `ctx.input.flags` and `ctx.input.sources`; re-read them after binding. Command Actions still use `args` and `flags` directly.
- Apply invocation settings in `setup` and register restoration with `defer`. Use `handle` for a flag that takes over, like help. Use `defaults` with `bindDefaults` for stored values that must lose to explicit and environment input.
- Gate actions in `preRun`. It sees pre-validation values and runs for Extension commands too. Exempt the intended routes, such as login itself. Return a callback for interaction that should wait until all checks pass. Bind raw text with `bindText` or structured input with `bindInput` instead of mutating flags.
- For shared command results, narrow the validated `unknown` in `.onResult((result, ctx) => …)` without mutating it. Return `undefined` to decline or a decision with `exitCode`, `print`, or both. Register specific handlers before general ones: the first decision wins as a whole. Only `print` gets output streams. An explicit action code wins; a result renderer or command `.print()` replaces only the fallback printer.
- Observe outcomes in `postRun`, in reverse Extension order. In `onError` enrich the failure and let the selected renderer print it. Return a printer only to replace the line. A renderer's error handler takes precedence. Cancellation skips both `onError` and `Renderer.error`; `postRun` still sees the failed outcome. Use `Renderer.cleanup` to format cleanup failures during cancellation.

Keep each Extension independent of other Extensions' flags. Share services through Contexts. Only one Extension can install a renderer; Extension writers bypass it. Verify normal, handled and failed invocations, including argv errors with and without machine output. Use terminal capture for `onError`: typed `run` does not invoke it.
