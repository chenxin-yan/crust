# crustjs

## 0.17.0

### Minor Changes

- [#1125](https://github.com/chenxin-yan/crust/pull/1125) [`f8cb327`](https://github.com/chenxin-yan/crust/commit/f8cb3275afa99ea4f60ca0beaf5f2d1a78ca2180) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Use `defineError(code, make)` from `crustjs` to create application errors with typed arguments and narrow them with `instanceof`. `--json` shows the code, message and optional JSON details without exposing the cause. Errors default to exit status 1 unless you specify an integer from 1 to 255.
  
  `@crustjs/utils/json` now exports `isErrorCode(value)` to check the same code syntax as `errorCode(error)`.

- [#1126](https://github.com/chenxin-yan/crust/pull/1126) [`a191c19`](https://github.com/chenxin-yan/crust/commit/a191c192939b19445f5f4735690bb0d4e0039d1b) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - **Breaking:** Declare `defineExtension(id, { scope: "root" })` before calling `.renderer()`. Omitting `scope` still means `"subtree"`, even when you attach the Extension at the root. No change is needed for `.extend(json())`.
  
  Narrow a dynamic scope before calling `defineExtension()`. A `.factory()` callback must return an Extension with the same scope as the handle it receives.

- [#1116](https://github.com/chenxin-yan/crust/pull/1116) [`3021c51`](https://github.com/chenxin-yan/crust/commit/3021c51a09f43d1d7af70bea198353601168a3f3) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - **Breaking:** Install the Help and Config commands as independent Extensions. Omit an Extension to keep its implementation out of the bundle.
  
  - Replace `.extend(help({ command: helpCommand }))` with `.extend(help(), helpCommand())`. Use `help()` for `--help` and `helpCommand()` for `help [command...]`. In command gates, compare `command.extension` with `helpCommand.id`. Keep `help` in section filters.
  - Remove `command: configCommand` from `defineConfig()`. Replace `.extend(config.extension)` with `.extend(configFlags(config))` for file-backed flags and the Configuration section. Add `configCommand(config)` where you want `config get`, `set`, `unset` and `list`. Typed `run()` now checks these subcommand paths. In gates, replace `config.extension.id` with the id of the `configCommand(config)` Extension, not `configFlags(config).id`.
  - Rename either command with `helpCommand({ commandName: "guide" })` or `configCommand(config, { commandName: "settings" })`.

- [#1127](https://github.com/chenxin-yan/crust/pull/1127) [`7adf929`](https://github.com/chenxin-yan/crust/commit/7adf92954dd6e29b7b7a3176e01a4809d6e49d45) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `crust build` now reports generated, excluded, deprecated and skipped operations for each OpenAPI service command. Each skip reason includes a count, an example and a fix. Exclusions and skips do not fail the build.
  
  Extension build hooks can use `stderr(message)` from their build context to print diagnostics without adding files to the CLI.

- [#1119](https://github.com/chenxin-yan/crust/pull/1119) [`5fa0d55`](https://github.com/chenxin-yan/crust/commit/5fa0d550e6a271d81c94757f6b4812f5adcb071f) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - **Breaking:** With `strictNullChecks` enabled, TypeScript now reports known missing Extension owners when you pass a command tree to `execute()`, `run()`, `at()` or `snapshot()`. With it disabled, Crust checks ownership during preparation. An import makes a custom definition key visible across the project, but only an Extension on the command or an ancestor can own it. For example, install `prompts()` above a command that sets `prompt` on a flag, or `mcp()` on the root for `mcp` metadata. You can still define reusable commands before installing the owner.
  
  If you explicitly annotate an Extension that calls `.owns()`, preserve its inferred return type or pass the claimed keys as the final `Owned` type argument. For example, use `"flags:hint"` for `.owns({ flags: { hint: true } })`.

- [#1114](https://github.com/chenxin-yan/crust/pull/1114) [`71e88c6`](https://github.com/chenxin-yan/crust/commit/71e88c6fe18bf2798983b46dfc34fe6494931674) Thanks [@dependabot](https://github.com/apps/dependabot)! - **Breaking:** The `skills@1.12.2` registry removes `iflow-cli` and makes Replit project-only. Remove `iflow-cli` from agent selections and use project scope for Replit. Cursor, Goose, Kiro, OpenCode and other agents now read the shared `.agents/skills` directory at both scopes. Uninstall no longer visits their former directories. Remove an old symlink only after checking that it points to the shared skill.
  
  Global installs, detection and removal now follow the active Hermes and OpenClaw profiles.

- [#1129](https://github.com/chenxin-yan/crust/pull/1129) [`19cb12b`](https://github.com/chenxin-yan/crust/commit/19cb12b3a00015c98d793d414fc4dca95a1c9b2d) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Define caller advice with `defineDiagnostic(code, make)` and send it with `report(record)` from actions, Context setups and Extension hooks with I/O. Read `outcome.diagnostics` after `run()` and narrow records with the factory's `.is()`.
  
  Renderers can implement `diagnostic(record)`. With `--json`, reported advice, command-line deprecations and `nextSteps()` suggestions now print as separate JSON records on stderr. Text output, results, events and exit codes stay separate. If you construct test doubles, add `diagnostics` to `RunOutcome`, `report` to `InvocationIO` and `lineEnded` to `OutputStream`.

### Patch Changes

- [#1122](https://github.com/chenxin-yan/crust/pull/1122) [`e97bf59`](https://github.com/chenxin-yan/crust/commit/e97bf59e7baff614146c98214258a27dd27fb6fd) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Clarify in the authoring skill that `yield` is silent in text mode. Show live progress on stderr and return the final result as data.
- Updated dependencies [[`f8cb327`](https://github.com/chenxin-yan/crust/commit/f8cb3275afa99ea4f60ca0beaf5f2d1a78ca2180)]:
  - @crustjs/utils@0.7.0
  - @crustjs/progress@0.4.4
  - @crustjs/prompts@0.7.3
  - @crustjs/store@0.8.4

## 0.16.0

### Patch Changes

- [#1105](https://github.com/chenxin-yan/crust/pull/1105) [`e890056`](https://github.com/chenxin-yan/crust/commit/e89005611741ce0603339adc7ae472f38c0d8271) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Clarify when to defer package and built-in imports in the Crust authoring skill so CLI examples work in Node.js ES modules and avoid loading unused dependencies.

- [#1091](https://github.com/chenxin-yan/crust/pull/1091) [`72aa557`](https://github.com/chenxin-yan/crust/commit/72aa557aae50b559b27fe30384a4800e228f5769) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Reduce TypeScript's work for typed `run()` and `at()` calls. Checking a valid path no longer repeats work for every sibling command.
- Updated dependencies [[`7b1657b`](https://github.com/chenxin-yan/crust/commit/7b1657bbd542065aba775664dcf38cce2caaed54), [`9ba47b3`](https://github.com/chenxin-yan/crust/commit/9ba47b3de3efc43a412ee63a52514e4da49b629e)]:
  - @crustjs/format@0.1.2
  - @crustjs/utils@0.6.1

## 0.15.1

### Patch Changes

- [#1085](https://github.com/chenxin-yan/crust/pull/1085) [`3e5e0a4`](https://github.com/chenxin-yan/crust/commit/3e5e0a49857505b3efd0f9355613889b91a9a8d7) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Set `managedBy` on `telemetry()` to read a companion CLI's saved choice without reserving a local command name.

- [#1079](https://github.com/chenxin-yan/crust/pull/1079) [`85e735b`](https://github.com/chenxin-yan/crust/commit/85e735b26123dfba0838c26cc2e760df6ab63407) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Configure how long `telemetry()` waits for `send` with `timeoutMs` (default 1000). The callback's second argument now includes `interactive`, `stderr` and `decidedBy` alongside `signal`. The usage event is unchanged.

## 0.15.0

### Minor Changes

- [#1042](https://github.com/chenxin-yan/crust/pull/1042) [`833149f`](https://github.com/chenxin-yan/crust/commit/833149f2906b66d5bdfbab9fce285c46e683e97d) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Attach Extensions to a reusable command with `.extend()`. Their handlers and hooks run only on paths through that command. Use `ctx.scope` to locate the attachment, including after `.as()`. Local flags apply at the attachment and global flags throughout its subtree. Build hooks receive the whole snapshot and the current scope.
  
  For `defaults` and `onResult`, the nearest scope gets first choice. Within a scope, registration order still decides. A host can supply missing defaults or handle a result that local hooks decline.
  
  Keep host behavior such as help, version, rendering, completion and MCP on the entry command. Use `defineExtension(id, { scope: "root" })` for Extensions that require the application root. Extensions with required root metadata must pass this option. TypeScript rejects known root-only Extensions on children at `.add()`. Use `ChildCommandDefinition` to keep this check in generic helpers. For root-only factory overloads without Contexts, use `NamedRootExtension` to preserve the id and scope.

- [#1044](https://github.com/chenxin-yan/crust/pull/1044) [`09b450a`](https://github.com/chenxin-yan/crust/commit/09b450a6a7c96b2c5a08aebc275109397f71dde2) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Use `service.command("name")` to run a service or add it to another CLI. Replace `app.extend(service.extension).add(...service.commands)` with `service.command(app)`. Keep `.extend(service.extension)` only for standalone client access without generated commands. To mount a service, install entry-only Extensions such as `help()` on the host, not on the service builder.
  
  Mount services inline with `host.add(service.command("name"))` on TypeScript 5.9 and later. Custom commands must use a client with matching auth Contexts, even with `strictFunctionTypes` disabled.
  
  Import `apiCommand` and pass `command: apiCommand` to `defineApi` to enable raw requests and preview. Preview targets are relative to the service. Generated operations remain application commands; raw commands are not exposed to MCP by default.
  
  For actions that stream output, `rendersResult(stdout)` from `crustjs` reports whether the selected Renderer handles the action’s result.

- [#1043](https://github.com/chenxin-yan/crust/pull/1043) [`56a617d`](https://github.com/chenxin-yan/crust/commit/56a617d7ff937e8e6da4db79cfe87b3b6fd373c2) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Import `apiClient` from `crustjs/openapi` when you only need a typed client. Register it with `.extend(client)` and declare `.use(client)` where you read `ctx.api`. The client ships the pinned spec without generated commands or raw endpoint access.
  
  Typed `run()` no longer accepts arbitrary keys when all flags are conditional. A conditionally installed required flag does not prevent passing the fixed flags.
  
  In `defineApi().auth()`, check conditional Contexts before reading their values. Fixed Contexts keep their required flags across separate `.use()` calls with array spreads.

- [#1040](https://github.com/chenxin-yan/crust/pull/1040) [`a49c520`](https://github.com/chenxin-yan/crust/commit/a49c520f925a0f5a62d0f193ee786b4983ceb94b) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Use `defineCommand(name, metadata?)` for both the CLI root and reusable commands. Replace `new Crust(...)` with `defineCommand(...)` and `.command("list", c => c.action(list))` with `.add(defineCommand("list").action(list))`. Use one nonblank token without a leading hyphen for every command name, including the root. Chain methods directly instead of passing a recipe. Use terminal `.defer(c => ...)` only for expensive declarations; copies made with `.as()` share the successful expansion.
  
  `.provide()` supplies a Context to the whole subtree, regardless of registration order. Declare reads with `.use()` on each consuming command, including root actions and Effect handlers. Only consumers parse Context flags. A local provider overrides an ancestor, and explicit providers override Extension defaults. Duplicate providers at the same tier and scope are rejected. Missing dependencies are checked on the assembled command.

### Patch Changes

- [#1074](https://github.com/chenxin-yan/crust/pull/1074) [`0216892`](https://github.com/chenxin-yan/crust/commit/021689221c246f6a1487efefddd34f7229e0591f) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Reduce TypeScript's work when `.add()` attaches several commands whose Contexts are already provided.

- [#1063](https://github.com/chenxin-yan/crust/pull/1063) [`28b7764`](https://github.com/chenxin-yan/crust/commit/28b7764eb369e19c0c159d0da10cc56852f286db) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Shorten the Crust authoring skill and generated CLI skills. Generated skills keep shared instructions in `SKILL.md` and link to usage in each command's file, including the root.

- [#1069](https://github.com/chenxin-yan/crust/pull/1069) [`4a48bd2`](https://github.com/chenxin-yan/crust/commit/4a48bd2642d6b717128473c1c028605bdf34b8b9) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Reduce TypeScript work when composing many commands that read Contexts with `.use()`.

- [#1050](https://github.com/chenxin-yan/crust/pull/1050) [`b32ed58`](https://github.com/chenxin-yan/crust/commit/b32ed582d1fb01b3beee0da1e6fe8754b96f2255) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Prepare request details on the first `call()` for each OpenAPI operation without converting schemas used only for command generation. Calling an ID shared by several operations still fails before the client sends a request.

- [#1046](https://github.com/chenxin-yan/crust/pull/1046) [`95678b1`](https://github.com/chenxin-yan/crust/commit/95678b11b2c977267c27ce51067f855ef09ff792) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Stop `commandPathOf()` at the first matching parent so a later deferred sibling cannot break a successful lookup.

- [#1049](https://github.com/chenxin-yan/crust/pull/1049) [`1685e52`](https://github.com/chenxin-yan/crust/commit/1685e5231cfd97f098e1ce4cfc82930628373898) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Reading command flags in a built CLI no longer runs documentation callbacks. Reading a parent's metadata also skips unused child snapshots. Full snapshots and validated builds still check every placement.

- [#1068](https://github.com/chenxin-yan/crust/pull/1068) [`b463401`](https://github.com/chenxin-yan/crust/commit/b463401148592a94b3b73607638a3e40096ec1d8) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Reduce TypeScript work when attaching OpenAPI services with `.command()`, especially on TypeScript 5.9 and 6.

- [#1047](https://github.com/chenxin-yan/crust/pull/1047) [`e820984`](https://github.com/chenxin-yan/crust/commit/e820984a70e2a746c16cf0881c30b1cba195877e) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Reduce temporary allocations when declaring arguments and flags. Definitions still keep their own frozen copies of choices, aliases and other flag collections.

- [#1039](https://github.com/chenxin-yan/crust/pull/1039) [`8f23c3c`](https://github.com/chenxin-yan/crust/commit/8f23c3c24c4926e18a76bf3dc75156079d8e9e9b) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Route commands by name or alias without setting up a property getter for every sibling.

- [#1051](https://github.com/chenxin-yan/crust/pull/1051) [`6f227d9`](https://github.com/chenxin-yan/crust/commit/6f227d9c635074532417af68c02b983d0ae7fd75) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Infer local and inherited flags together to reduce the TypeScript work for commands that register several Extensions. When a hook reads a Context with a generic name, chaining `.flags()` or `.extend()` keeps the provider requirement and the other Extensions’ flags.
  
  With `strictFunctionTypes` disabled, TypeScript can now reject `.add()` inside a generic factory that previously lost the hook requirement. If that happens, add the children after calling the factory with a concrete Context name.

- [#1073](https://github.com/chenxin-yan/crust/pull/1073) [`7ac928b`](https://github.com/chenxin-yan/crust/commit/7ac928bb4ac014e98c4e6dd18435f8c1263366cf) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Generate smaller Fish completion scripts for CLIs with many sibling commands by sharing one routing check across their names and aliases. Regenerate saved scripts to pick up the change.
- Updated dependencies [[`28b7764`](https://github.com/chenxin-yan/crust/commit/28b7764eb369e19c0c159d0da10cc56852f286db)]:
  - @crustjs/format@0.1.1
  - @crustjs/progress@0.4.3
  - @crustjs/prompts@0.7.2
  - @crustjs/store@0.8.3
  - @crustjs/style@0.7.1

## 0.14.2

### Patch Changes

- [#1036](https://github.com/chenxin-yan/crust/pull/1036) [`5bae64c`](https://github.com/chenxin-yan/crust/commit/5bae64c765f77b4bfc1e3453a67624cec6525419) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Reading a command's metadata no longer sets up snapshot accessors for every child on the first invocation. This reduces startup work for commands such as subcommand help in large CLIs.

- [#1033](https://github.com/chenxin-yan/crust/pull/1033) [`40701db`](https://github.com/chenxin-yan/crust/commit/40701db123ae011da76327dbf7548753ddb83a9f) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Reduce the work TypeScript does for chained `.args()` calls by checking simple additions against the names and ordering constraints of earlier arguments.

- [#1035](https://github.com/chenxin-yan/crust/pull/1035) [`5883ee9`](https://github.com/chenxin-yan/crust/commit/5883ee909e0647a253fbf847e9a64787d9ae9cbe) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Reduce command registration work by copying metadata for a rename only when you call `.as()`. Extensions can now look up a command definition without scanning every sibling name.

- [#1032](https://github.com/chenxin-yan/crust/pull/1032) [`a852710`](https://github.com/chenxin-yan/crust/commit/a852710ddc19a2fd88d2e731e75be9204f5f09ee) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Reduce TypeScript's work when you pass many commands to one `.add()` call. Each command now supplies the types for its own name and aliases directly.

## 0.14.1

No changes in this release.

## 0.14.0

### Patch Changes

- [#1021](https://github.com/chenxin-yan/crust/pull/1021) [`232f55e`](https://github.com/chenxin-yan/crust/commit/232f55ecdecccb2c9cf8180ba6935467151d26e0) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Follow the `skills@1.11.0` registry. Goose now uses the shared `.agents/skills` folder for project installs, and Zencoder uses it for both project and global installs. For an existing Goose project, remove the old `.goose/skills/<name>` symlink only if it points to the shared `.agents/skills/<name>` entry.

## 0.13.0

### Patch Changes

- Updated dependencies [[`46cdd1e`](https://github.com/chenxin-yan/crust/commit/46cdd1e91fce9351fce42181d85a50cc24308682), [`840cf99`](https://github.com/chenxin-yan/crust/commit/840cf99d6aeabc025caa74389f7ce36251e0a273)]:
  - @crustjs/prompts@0.7.1
  - @crustjs/store@0.8.2

## 0.12.0

### Minor Changes

- [#996](https://github.com/chenxin-yan/crust/pull/996) [`4e42a95`](https://github.com/chenxin-yan/crust/commit/4e42a95fb302559f98c24dd68d3b82c8f1166ce7) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - **Breaking:** An omitted optional `variadic: "afterDoubleDash"` argument without a default now gives `undefined` instead of `[]`. Use `args.extra ?? []` to treat both alike. Schemas also receive `undefined` on omission; accept it or supply a schema default if the argument is optional.
  
  A bare `--` or an explicit `[]` in `run()` supplies an empty array with source `argv` or `run`, respectively. Defaults apply only on omission. Required tails without defaults still need at least one value. Ordinary variadics and `"passthrough"` are unchanged.

- [#997](https://github.com/chenxin-yan/crust/pull/997) [`7a3d218`](https://github.com/chenxin-yan/crust/commit/7a3d2183d81fdd99b690046fe2165c37073fe4e4) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - **Breaking:** Unattended commands no longer accept preselected prompt answers. For `skills`, supply any missing scope, skill and agent choices with `--scope`, `--skill` and `--agent`, or use `--all` for an entire install or uninstall.
  
  For `create-crust`, pass a directory, `--runtime`, `--install` or `--no-install`, and (outside a repository) `--git` or `--no-git`. The runtime still determines the default build output. Overwriting still requires `--overwrite` without a terminal.

- [#998](https://github.com/chenxin-yan/crust/pull/998) [`c992082`](https://github.com/chenxin-yan/crust/commit/c9920823b7521a88313de27a8cb5409c9ba98085) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - **Breaking:** `--json` no longer asks questions, even on a terminal. Supply required arguments and flags, and pass `--yes` explicitly when a command requires confirmation. Missing required input produces a JSON validation error on stderr and exits 2 before the action runs.
  
  Renderers can set `interactive: false` to disallow prompts. `canPrompt()` respects this restriction, including in nested terminal scopes. Ask questions after renderer selection, not in `setup`. Programmatic `run()` never prompts. In a non-interactive scope, `runTui()` rejects with `NonInteractiveError` before opening the full-screen UI.

- [#991](https://github.com/chenxin-yan/crust/pull/991) [`faded4a`](https://github.com/chenxin-yan/crust/commit/faded4a5373b86fbbe8a5e4c7ff9681d50987698) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - **Breaking:** Use integer exit codes from 0 to 255 for actions and `onResult` decisions. Other values now fail the invocation instead of letting the shell truncate the code (for example, 256 became success). A thrown error's `exitCode` overrides the default only for integers from 1 to 255. Return counts as data rather than using them as exit codes.

- [#995](https://github.com/chenxin-yan/crust/pull/995) [`642f0d4`](https://github.com/chenxin-yan/crust/commit/642f0d4f04de799f570afcead3802bff1f43365d) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - **Breaking:** `execute()` now skips Extension `onError` hooks on cancellation, including when disposal fails while unwinding an `AbortError`. A generic error printer can no longer hide cleanup failures: they go to `Renderer.cleanup` or stderr. If you want to print an interruption message, do it in the operation that was cancelled.

- [#990](https://github.com/chenxin-yan/crust/pull/990) [`87256b3`](https://github.com/chenxin-yan/crust/commit/87256b390e23d1b17d0e38e2cfd616e9fe6584d3) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - **Breaking:** Extension `.flags()` now declares root-only flags. Move flags that used the old default or `recursive: true` to `.globalFlags()`. Keep root-only flags in `.flags()` and remove `recursive` from every definition. If a root-only flag `requires` a global flag, call `.globalFlags()` first on the same Extension. Both methods take ordinary `FlagDef` records. Replace `ExtensionFlagDef` with `FlagDef`; when annotating Extension contributions, `ExtensionFlagsDef` now groups records as `{ local?: FlagsDef; global?: FlagsDef }`.
  
  Extension hooks now read only their own in-scope flags and the flags of Contexts they use through `ctx.flags`. A root-only flag is absent on child commands, even when a child reuses its name. Use `ctx.input.flags` for all flags of the selected command, and migrate hook reads of `ctx.args` and `ctx.sources` to `ctx.input.args` and `ctx.input.sources`. The scoped flag view has no prototype: use `Object.hasOwn(ctx.flags, "port")` instead of `ctx.flags.hasOwnProperty("port")`. Command Actions still read `args` and `flags` directly.

- [#994](https://github.com/chenxin-yan/crust/pull/994) [`75ba153`](https://github.com/chenxin-yan/crust/commit/75ba153c03f9409937996ff2093a974c06e88b00) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - **Breaking:** `postRun` receives the command's outcome without an `events` array. Use `onEvent` to consume yields as they arrive, or `run()` / `runCommand()` for a bounded call whose outcome includes the event history. `execute()` no longer retains every event for the lifetime of a streaming command.

### Patch Changes

- [#989](https://github.com/chenxin-yan/crust/pull/989) [`3a5f0cc`](https://github.com/chenxin-yan/crust/commit/3a5f0cc3a79b3e1d7bc08227c67d5f7c4988ad28) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Use `defineExtension("app:checks").onResult(handler)` to share default exit codes and fallback printers across commands. Hooks see the validated result in registration order. Return `undefined` to decline or an object with `exitCode`, `print`, or both. The first decision wins as a whole. An explicit action code wins over the default, and a result renderer or command printer replaces only the fallback printer.

- [#999](https://github.com/chenxin-yan/crust/pull/999) [`400b8a1`](https://github.com/chenxin-yan/crust/commit/400b8a1518c4b8a943ba0455c4ca08813eefa43b) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Project skill links now follow upgrades through `node_modules` when the dependency resolves to the running CLI's own package and skills. Run `skills repair --scope project` to migrate working links out of versioned stores and point agent links through the shared folder. Automatic repair still leaves working links alone.
  
  `skills install` asks all overwrite questions before writing links, so cancelling a question no longer leaves a partial installation. New conflicts are skipped with a warning.
- Updated dependencies [[`7a3d218`](https://github.com/chenxin-yan/crust/commit/7a3d2183d81fdd99b690046fe2165c37073fe4e4), [`c992082`](https://github.com/chenxin-yan/crust/commit/c9920823b7521a88313de27a8cb5409c9ba98085)]:
  - @crustjs/prompts@0.7.0
  - @crustjs/utils@0.6.0
  - @crustjs/progress@0.4.2
  - @crustjs/store@0.8.1

## 0.11.0

### Minor Changes

- [#987](https://github.com/chenxin-yan/crust/pull/987) [`71ac790`](https://github.com/chenxin-yan/crust/commit/71ac79022744e6385a43bd97acb93cd86ff227aa) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - **Breaking:** `Crust` methods now only build an application definition. Import `execute` and `snapshot` from `crustjs` where needed. Replace `await app.execute(options)` with `await execute(app, options)` and `await app.snapshot()` with `await snapshot(app)`. `run(app, ...)` and `at(app, ...)` are unchanged.
  
  Pass a Crust application to `captureExecute`, `runInteractive`, and `writeSkills` rather than an object with an `execute` or `snapshot` method. Replace the `ExecutableApp` type from `crustjs/testing` with `AnyCrust` from `crustjs`. Upgrade `@crustjs/mcp` alongside `crustjs`.

- [#985](https://github.com/chenxin-yan/crust/pull/985) [`047e70f`](https://github.com/chenxin-yan/crust/commit/047e70f90c2fe899fe530c0e944fce40f556155f) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - **Breaking:** Opt into the built-in Help and Config commands by passing the imported command to the base factory. Replace `helpWithCommand()` with `help({ command: helpCommand })` from `crustjs/extensions`, and `defineConfigWithCommand(options)` with `defineConfig({ ...options, command: configCommand })` from `crustjs/config`. Use `help` in section filters. Omit the contribution to leave its implementation out of your bundle.
  
  To rename the command from `completion`, `schema`, `search`, `skills` or `telemetry`, change `command` to `commandName`. For example, use `search({ commandName: "find" })`. Standalone completion renderers ignore `commandName` on shared options and always suggest `completion` in script headers.
  
  Call `skills()` without an empty options object. The factory types `SkillOptions` and `SkillExtension` are now `SkillsOptions` and `SkillsExtension`.

- [#986](https://github.com/chenxin-yan/crust/pull/986) [`6d9b961`](https://github.com/chenxin-yan/crust/commit/6d9b9613caf93b40a84158c30720d54166275a6e) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - **Breaking:** Replace `.output(schema)` with `.result(schema)` and `declareOutput<T>()` with `declareResult<T>()`. A result contract validates or describes data without controlling how it prints.
  
  Replace `rendersResult(stdout)` checks with `.print()` after the action. For example, `.action(() => getUsers()).print((users) => table(users))` builds the table only when no Renderer handles the result. Return text from the printer, or write to its `stdout` directly. Returning data from an action alone still prints nothing.
  
  Under `--json`, the JSON Renderer skips `.print()` and forwards explicit action and Context stdout writes to stderr immediately, even for commands with a result schema. Move human views into `.print()` to avoid duplicate output. Update `@crustjs/mcp` alongside `crustjs` for the new result contract.

## 0.10.0

### Minor Changes

- [#969](https://github.com/chenxin-yan/crust/pull/969) [`2b3a517`](https://github.com/chenxin-yan/crust/commit/2b3a517da6e1146a1fc0fed59b1346076b26b911) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Choose the built-in Help and Config commands by import so CLIs that omit them no longer ship their implementations.
  
  - Replace `help({ command: true })` with `helpWithCommand()` from `crustjs/extensions`.
  - Replace `defineConfig({ ...settings, command: true })` with `defineConfigWithCommand(settings)` from `crustjs/config`.
  - For either factory, remove `command: false` and keep using `help()` or `defineConfig()`. Other options are unchanged.
  
  This release also reduces type-checking work for chains of `.add(command)` calls and avoids repeated flag scans when generating help.

### Patch Changes

- [#970](https://github.com/chenxin-yan/crust/pull/970) [`c29c479`](https://github.com/chenxin-yan/crust/commit/c29c479b70dc5a0283f666f4e520e2f3232250d6) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Registering independent Contexts and reading a Context repeatedly now do less work. A CLI that uses Contexts also ships a smaller minified runtime. No application changes are needed.

## 0.9.0

### Minor Changes

- [#949](https://github.com/chenxin-yan/crust/pull/949) [`0d7bb51`](https://github.com/chenxin-yan/crust/commit/0d7bb51a75bae394661f4816e22b287fb3c1092d) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - **Breaking:** Install `crustjs` for the framework and `@crustjs/cli` for the build tool. Import Core from `crustjs` and the first-party modules from its subpaths. Update module augmentations and the Effect and MCP integrations together. The `crust` executable and `npm create crust` stay the same.

- [#940](https://github.com/chenxin-yan/crust/pull/940) [`6a477a0`](https://github.com/chenxin-yan/crust/commit/6a477a0fbfa231709c57cc4c0fe5a563c4049f59) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - - Core checks every branch of a typed run input for unknown keys. A failed injected stdin close now reports a cleanup error and turns success into exit code 1.
  - With `--json` and `.output()`, fallback text on stderr is limited to 64 KiB of complete writes, with a truncation notice.
  - Bash completion recognizes bundled switches ending in a value-taking short. OpenAPI pagination stops on a repeated URL, method and request init, even across intervening pages.
  - Node binary builds recover interrupted extractions one at a time, retain the lock if cleanup fails, and identify the file blocking interrupted recovery.
  - `fileLock()` and `lockedFile()` no longer take locks by age. They recover only verifiably dead owners and fail with `LOCK` after 40 seconds. Stop all old writers before upgrading; old lock records cannot prove ownership.
  - Node terminal widths use Unicode East Asian Width instead of approximate block ranges. Bun bundles use the native width function and omit the JavaScript fallback.
  - Testing helpers reject unrelated captures during an environment or working-directory override. Awaiting captures inside `withEnv()` still works.

- [#946](https://github.com/chenxin-yan/crust/pull/946) [`3f05160`](https://github.com/chenxin-yan/crust/commit/3f051602640dfd93066cd7e758b1c483035666ad) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - **Breaking:** Import `createPromptIO`, `encodeKey`, `renderPrompt` and the types `Key`, `NamedKey`, `PromptTestIO` and `RenderedPrompt` from `@crustjs/prompts/testing`. Install `@crustjs/prompts` directly to use these helpers without Core. Import `runInteractive`, `InteractiveKey` and `InteractiveRun` from `crustjs/testing/interactive`.

### Patch Changes

- [#948](https://github.com/chenxin-yan/crust/pull/948) [`da237d0`](https://github.com/chenxin-yan/crust/commit/da237d058ce62bb1aa81f23b331ccaffbdb342b4) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - **Breaking:** Compose styles left to right with `pipe`. Replace `style.bold.red` with `pipe(red, bold)` to preserve nesting. `createStyle({ output })` now returns a composer: use `paint(red)` or `paint(red, bold)` instead of methods. The `style` singleton, `createPlainStyle`, instance and chain types, and raw ANSI pairs are removed.
  
  Use `fg(color)(text)`, `bg(color)(text)` and `link(url, options)(text)`. Stored pipes follow stdout and the environment at call time. Configured composers bind built-in styles, including nested pipes, to settings captured at creation.

- [#947](https://github.com/chenxin-yan/crust/pull/947) [`e45893e`](https://github.com/chenxin-yan/crust/commit/e45893efc43ca98791e0dd9a4d93b6f7ba26f67b) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - **Breaking for Style users:** install `@crustjs/format` and move imports of `stringWidth`, `padStart`, `padEnd`, `center`, and `table` there. Replace `table(headers, rows, options)` with `table(rows, { columns })`. Use scalar keys or `{ header, value: (row) => cell, align? }` columns and set `border: true` to keep pipe borders. Crust's terminal consumers now depend directly on Format for layout.

- [#951](https://github.com/chenxin-yan/crust/pull/951) [`e488b6a`](https://github.com/chenxin-yan/crust/commit/e488b6ae632bfd5a986847ce6afe067f2a258bf3) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Ship authoring skills and their references with the packages they teach. Run `npx skills sync --dry-run` to preview the skills from installed dependencies, then `npx skills sync` to link them into a project. No install hook or runtime dependency is required.
- Updated dependencies [[`da237d0`](https://github.com/chenxin-yan/crust/commit/da237d058ce62bb1aa81f23b331ccaffbdb342b4), [`e45893e`](https://github.com/chenxin-yan/crust/commit/e45893efc43ca98791e0dd9a4d93b6f7ba26f67b), [`e488b6a`](https://github.com/chenxin-yan/crust/commit/e488b6ae632bfd5a986847ce6afe067f2a258bf3), [`6a477a0`](https://github.com/chenxin-yan/crust/commit/6a477a0fbfa231709c57cc4c0fe5a563c4049f59), [`3f05160`](https://github.com/chenxin-yan/crust/commit/3f051602640dfd93066cd7e758b1c483035666ad), [`e45893e`](https://github.com/chenxin-yan/crust/commit/e45893efc43ca98791e0dd9a4d93b6f7ba26f67b)]:
  - @crustjs/style@0.7.0
  - @crustjs/progress@0.4.1
  - @crustjs/prompts@0.6.0
  - @crustjs/format@0.1.0
  - @crustjs/store@0.8.0
