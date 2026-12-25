# Test the right boundary

Import the assembled app without its executable entry. Choose the narrowest boundary that can reproduce the bug.

## Does the action return the right value?

Use `run` from `crustjs` with a path below the root (`[]` for the root), not argv. For the fleet command, `await run(app, ["status"], { args: { service: "api" }, flags: { verbose: true } })` binds the values directly. Pass raw inputs to custom parsers and schemas. Narrow on `status`: assert `result` for `completed`, inspect `error` for `failed`, and expect `handled` when a flag takes over. Check `exitCode` separately; a completed command may set a nonzero code.

Typed runs don't render errors or change process exit status. Inject test Contexts or stdin in the fourth argument. Pass an empty input object before options when no values are needed.

## What does a shell see?

Use `captureExecute` from `crustjs/testing`. For `await captureExecute(app, ["status", "api", "-v", "--json"])` assert exit code zero, parse the entire stdout as one object and compare stderr separately. Check a malformed argv case for status 2 and an actionable error. Pass tokens as separate strings, omitting the executable. Compare final newlines. Escape codes are stripped unless `raw: true`.

Pass `provide: [factory.of(fake)]` to `run`, `captureExecute` or `runInteractive` to replace a Context for one invocation. `env` replaces the environment; for typed runs use `withEnv(env, fn)` from `crustjs/testing`. Run environment and working-directory overrides sequentially because they change process-wide state.

**`env: {}` doesn't isolate the home directory.** Before testing writes, point `XDG_CONFIG_HOME`, `XDG_DATA_HOME`, `XDG_STATE_HOME` and `XDG_CACHE_HOME` (`APPDATA` and `LOCALAPPDATA` on Windows) at absolute temporary paths.

## Does the user see and answer the prompt?

Use `runInteractive` from `crustjs/testing/interactive`. Merely giving capture a TTY output doesn't supply keys. In an app with a `greet` command that asks for a name:

```ts
import { input } from "@crustjs/prompts";
import { defineCommand } from "crustjs";
import { runInteractive } from "crustjs/testing/interactive";

const greet = defineCommand("greet").action(async ({ stdout }) => {
	const name = await input({ message: "Name?" });
	stdout(`Hello, ${name}`);
});

const app = defineCommand("my-cli").add(greet);

const session = runInteractive(app, ["greet"]);
await session.waitFor(/Name/);
session.type("Ada");
session.keys("return");
const { stdout, exitCode } = await session.done;
console.log(session.screen()); // ✓ Name? Ada
console.log(JSON.stringify(stdout), exitCode); // "Hello, Ada\n" 0
```

Check prompt frames on `screen()`, not in the command's stdout. Test cancellation too. If a test exits early, call `session.cancel()` and await `session.done` so the next test inherits no overrides. To drive just one prompt use `renderPrompt` from `@crustjs/prompts/testing` instead.
