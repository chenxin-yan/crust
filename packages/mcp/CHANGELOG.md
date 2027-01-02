# @crustjs/mcp

## 0.7.0

### Minor Changes

- [#1116](https://github.com/chenxin-yan/crust/pull/1116) [`3021c51`](https://github.com/chenxin-yan/crust/commit/3021c51a09f43d1d7af70bea198353601168a3f3) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Rename the MCP server with `mcp({ commandName: "serve-mcp" })`. The `config` subcommand moves with it and uses the new name in generated launches. Explicit `launch` arguments are unchanged.
  
  **Type change:** Options annotated as `McpExtensionOptions` can now include a dynamic command name, so `run()` no longer checks command paths for that app. Pass options inline or use `as const satisfies McpExtensionOptions` to preserve a literal or omitted name.

- [#1119](https://github.com/chenxin-yan/crust/pull/1119) [`5fa0d55`](https://github.com/chenxin-yan/crust/commit/5fa0d550e6a271d81c94757f6b4812f5adcb071f) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - **Breaking:** With `strictNullChecks` enabled, TypeScript now reports known missing Extension owners when you pass a command tree to `execute()`, `run()`, `at()` or `snapshot()`. With it disabled, Crust checks ownership during preparation. An import makes a custom definition key visible across the project, but only an Extension on the command or an ancestor can own it. For example, install `prompts()` above a command that sets `prompt` on a flag, or `mcp()` on the root for `mcp` metadata. You can still define reusable commands before installing the owner.
  
  If you explicitly annotate an Extension that calls `.owns()`, preserve its inferred return type or pass the claimed keys as the final `Owned` type argument. For example, use `"flags:hint"` for `.owns({ flags: { hint: true } })`.

### Patch Changes

- Updated dependencies [[`f8cb327`](https://github.com/chenxin-yan/crust/commit/f8cb3275afa99ea4f60ca0beaf5f2d1a78ca2180), [`a191c19`](https://github.com/chenxin-yan/crust/commit/a191c192939b19445f5f4735690bb0d4e0039d1b), [`3021c51`](https://github.com/chenxin-yan/crust/commit/3021c51a09f43d1d7af70bea198353601168a3f3), [`7adf929`](https://github.com/chenxin-yan/crust/commit/7adf92954dd6e29b7b7a3176e01a4809d6e49d45), [`5fa0d55`](https://github.com/chenxin-yan/crust/commit/5fa0d550e6a271d81c94757f6b4812f5adcb071f), [`71e88c6`](https://github.com/chenxin-yan/crust/commit/71e88c6fe18bf2798983b46dfc34fe6494931674), [`19cb12b`](https://github.com/chenxin-yan/crust/commit/19cb12b3a00015c98d793d414fc4dca95a1c9b2d), [`e97bf59`](https://github.com/chenxin-yan/crust/commit/e97bf59e7baff614146c98214258a27dd27fb6fd)]:
  - crustjs@0.17.0
  - @crustjs/utils@0.7.0

## 0.6.1

### Patch Changes

- Updated dependencies [[`e890056`](https://github.com/chenxin-yan/crust/commit/e89005611741ce0603339adc7ae472f38c0d8271), [`72aa557`](https://github.com/chenxin-yan/crust/commit/72aa557aae50b559b27fe30384a4800e228f5769), [`9ba47b3`](https://github.com/chenxin-yan/crust/commit/9ba47b3de3efc43a412ee63a52514e4da49b629e)]:
  - crustjs@0.16.0
  - @crustjs/utils@0.6.1

## 0.6.0

### Minor Changes

- [#1042](https://github.com/chenxin-yan/crust/pull/1042) [`833149f`](https://github.com/chenxin-yan/crust/commit/833149f2906b66d5bdfbab9fce285c46e683e97d) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Attach Extensions to a reusable command with `.extend()`. Their handlers and hooks run only on paths through that command. Use `ctx.scope` to locate the attachment, including after `.as()`. Local flags apply at the attachment and global flags throughout its subtree. Build hooks receive the whole snapshot and the current scope.
  
  For `defaults` and `onResult`, the nearest scope gets first choice. Within a scope, registration order still decides. A host can supply missing defaults or handle a result that local hooks decline.
  
  Keep host behavior such as help, version, rendering, completion and MCP on the entry command. Use `defineExtension(id, { scope: "root" })` for Extensions that require the application root. Extensions with required root metadata must pass this option. TypeScript rejects known root-only Extensions on children at `.add()`. Use `ChildCommandDefinition` to keep this check in generic helpers. For root-only factory overloads without Contexts, use `NamedRootExtension` to preserve the id and scope.

- [#1040](https://github.com/chenxin-yan/crust/pull/1040) [`a49c520`](https://github.com/chenxin-yan/crust/commit/a49c520f925a0f5a62d0f193ee786b4983ceb94b) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Use `defineCommand(name, metadata?)` for both the CLI root and reusable commands. Replace `new Crust(...)` with `defineCommand(...)` and `.command("list", c => c.action(list))` with `.add(defineCommand("list").action(list))`. Use one nonblank token without a leading hyphen for every command name, including the root. Chain methods directly instead of passing a recipe. Use terminal `.defer(c => ...)` only for expensive declarations; copies made with `.as()` share the successful expansion.
  
  `.provide()` supplies a Context to the whole subtree, regardless of registration order. Declare reads with `.use()` on each consuming command, including root actions and Effect handlers. Only consumers parse Context flags. A local provider overrides an ancestor, and explicit providers override Extension defaults. Duplicate providers at the same tier and scope are rejected. Missing dependencies are checked on the assembled command.

### Patch Changes

- [#1063](https://github.com/chenxin-yan/crust/pull/1063) [`28b7764`](https://github.com/chenxin-yan/crust/commit/28b7764eb369e19c0c159d0da10cc56852f286db) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Tighten the bundled authoring skills. They explain when to choose each API, why it fits, and how to check the result, including unattended runs and failure cases.
- Updated dependencies [[`0216892`](https://github.com/chenxin-yan/crust/commit/021689221c246f6a1487efefddd34f7229e0591f), [`833149f`](https://github.com/chenxin-yan/crust/commit/833149f2906b66d5bdfbab9fce285c46e683e97d), [`28b7764`](https://github.com/chenxin-yan/crust/commit/28b7764eb369e19c0c159d0da10cc56852f286db), [`09b450a`](https://github.com/chenxin-yan/crust/commit/09b450a6a7c96b2c5a08aebc275109397f71dde2), [`4a48bd2`](https://github.com/chenxin-yan/crust/commit/4a48bd2642d6b717128473c1c028605bdf34b8b9), [`56a617d`](https://github.com/chenxin-yan/crust/commit/56a617d7ff937e8e6da4db79cfe87b3b6fd373c2), [`b32ed58`](https://github.com/chenxin-yan/crust/commit/b32ed582d1fb01b3beee0da1e6fe8754b96f2255), [`95678b1`](https://github.com/chenxin-yan/crust/commit/95678b11b2c977267c27ce51067f855ef09ff792), [`1685e52`](https://github.com/chenxin-yan/crust/commit/1685e5231cfd97f098e1ce4cfc82930628373898), [`b463401`](https://github.com/chenxin-yan/crust/commit/b463401148592a94b3b73607638a3e40096ec1d8), [`e820984`](https://github.com/chenxin-yan/crust/commit/e820984a70e2a746c16cf0881c30b1cba195877e), [`8f23c3c`](https://github.com/chenxin-yan/crust/commit/8f23c3c24c4926e18a76bf3dc75156079d8e9e9b), [`6f227d9`](https://github.com/chenxin-yan/crust/commit/6f227d9c635074532417af68c02b983d0ae7fd75), [`7ac928b`](https://github.com/chenxin-yan/crust/commit/7ac928bb4ac014e98c4e6dd18435f8c1263366cf), [`a49c520`](https://github.com/chenxin-yan/crust/commit/a49c520f925a0f5a62d0f193ee786b4983ceb94b)]:
  - crustjs@0.15.0

## 0.5.3

### Patch Changes

- [#1021](https://github.com/chenxin-yan/crust/pull/1021) [`232f55e`](https://github.com/chenxin-yan/crust/commit/232f55ecdecccb2c9cf8180ba6935467151d26e0) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Update the MCP server SDK to 2.6.0. Requests with invalid protocol parameters now return `InvalidParams` (`-32602`) instead of an internal error.
- Updated dependencies [[`232f55e`](https://github.com/chenxin-yan/crust/commit/232f55ecdecccb2c9cf8180ba6935467151d26e0)]:
  - crustjs@0.14.0

## 0.5.2

### Patch Changes

- Updated dependencies []:
  - crustjs@0.13.0

## 0.5.1

### Patch Changes

- Updated dependencies [[`4e42a95`](https://github.com/chenxin-yan/crust/commit/4e42a95fb302559f98c24dd68d3b82c8f1166ce7), [`7a3d218`](https://github.com/chenxin-yan/crust/commit/7a3d2183d81fdd99b690046fe2165c37073fe4e4), [`3a5f0cc`](https://github.com/chenxin-yan/crust/commit/3a5f0cc3a79b3e1d7bc08227c67d5f7c4988ad28), [`c992082`](https://github.com/chenxin-yan/crust/commit/c9920823b7521a88313de27a8cb5409c9ba98085), [`faded4a`](https://github.com/chenxin-yan/crust/commit/faded4a5373b86fbbe8a5e4c7ff9681d50987698), [`642f0d4`](https://github.com/chenxin-yan/crust/commit/642f0d4f04de799f570afcead3802bff1f43365d), [`87256b3`](https://github.com/chenxin-yan/crust/commit/87256b390e23d1b17d0e38e2cfd616e9fe6584d3), [`400b8a1`](https://github.com/chenxin-yan/crust/commit/400b8a1518c4b8a943ba0455c4ca08813eefa43b), [`75ba153`](https://github.com/chenxin-yan/crust/commit/75ba153c03f9409937996ff2093a974c06e88b00)]:
  - crustjs@0.12.0
  - @crustjs/utils@0.6.0

## 0.5.0

### Minor Changes

- [#987](https://github.com/chenxin-yan/crust/pull/987) [`71ac790`](https://github.com/chenxin-yan/crust/commit/71ac79022744e6385a43bd97acb93cd86ff227aa) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - **Breaking:** `Crust` methods now only build an application definition. Import `execute` and `snapshot` from `crustjs` where needed. Replace `await app.execute(options)` with `await execute(app, options)` and `await app.snapshot()` with `await snapshot(app)`. `run(app, ...)` and `at(app, ...)` are unchanged.
  
  Pass a Crust application to `captureExecute`, `runInteractive`, and `writeSkills` rather than an object with an `execute` or `snapshot` method. Replace the `ExecutableApp` type from `crustjs/testing` with `AnyCrust` from `crustjs`. Upgrade `@crustjs/mcp` alongside `crustjs`.

- [#980](https://github.com/chenxin-yan/crust/pull/980) [`e8c9159`](https://github.com/chenxin-yan/crust/commit/e8c9159d326862d05e41c1483ef0152b315b69e7) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - **Breaking:** Each eligible command is now always listed and called by its own MCP tool name. Remove the `discovery` option from `mcp()`, `createMcpServer()` and `serveStdio()`. Clients handle discovery instead of using `search_tools`, `get_tool_details` and `call_tool`.
  
  Use `McpToolsOptions` instead of `McpServerOptions`. `toolsFromSnapshot()` no longer returns `argNames` or `urlFields` on `McpTool`; use `commandInputFields(command)` from `crustjs/tooling` if you need them.

- [#986](https://github.com/chenxin-yan/crust/pull/986) [`6d9b961`](https://github.com/chenxin-yan/crust/commit/6d9b9613caf93b40a84158c30720d54166275a6e) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - **Breaking:** Replace `.output(schema)` with `.result(schema)` and `declareOutput<T>()` with `declareResult<T>()`. A result contract validates or describes data without controlling how it prints.
  
  Replace `rendersResult(stdout)` checks with `.print()` after the action. For example, `.action(() => getUsers()).print((users) => table(users))` builds the table only when no Renderer handles the result. Return text from the printer, or write to its `stdout` directly. Returning data from an action alone still prints nothing.
  
  Under `--json`, the JSON Renderer skips `.print()` and forwards explicit action and Context stdout writes to stderr immediately, even for commands with a result schema. Move human views into `.print()` to avoid duplicate output. Update `@crustjs/mcp` alongside `crustjs` for the new result contract.

### Patch Changes

- Updated dependencies [[`71ac790`](https://github.com/chenxin-yan/crust/commit/71ac79022744e6385a43bd97acb93cd86ff227aa), [`047e70f`](https://github.com/chenxin-yan/crust/commit/047e70f90c2fe899fe530c0e944fce40f556155f), [`6d9b961`](https://github.com/chenxin-yan/crust/commit/6d9b9613caf93b40a84158c30720d54166275a6e)]:
  - crustjs@0.11.0

## 0.4.1

### Patch Changes

- Updated dependencies [[`c29c479`](https://github.com/chenxin-yan/crust/commit/c29c479b70dc5a0283f666f4e520e2f3232250d6), [`2b3a517`](https://github.com/chenxin-yan/crust/commit/2b3a517da6e1146a1fc0fed59b1346076b26b911)]:
  - crustjs@0.10.0

## 0.4.0

### Minor Changes

- [#949](https://github.com/chenxin-yan/crust/pull/949) [`0d7bb51`](https://github.com/chenxin-yan/crust/commit/0d7bb51a75bae394661f4816e22b287fb3c1092d) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - **Breaking:** Install `crustjs` for the framework and `@crustjs/cli` for the build tool. Import Core from `crustjs` and the first-party modules from its subpaths. Update module augmentations and the Effect and MCP integrations together. The `crust` executable and `npm create crust` stay the same.

### Patch Changes

- [#951](https://github.com/chenxin-yan/crust/pull/951) [`e488b6a`](https://github.com/chenxin-yan/crust/commit/e488b6ae632bfd5a986847ce6afe067f2a258bf3) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Ship authoring skills and their references with the packages they teach. Run `npx skills sync --dry-run` to preview the skills from installed dependencies, then `npx skills sync` to link them into a project. No install hook or runtime dependency is required.
- Updated dependencies [[`0d7bb51`](https://github.com/chenxin-yan/crust/commit/0d7bb51a75bae394661f4816e22b287fb3c1092d), [`da237d0`](https://github.com/chenxin-yan/crust/commit/da237d058ce62bb1aa81f23b331ccaffbdb342b4), [`e45893e`](https://github.com/chenxin-yan/crust/commit/e45893efc43ca98791e0dd9a4d93b6f7ba26f67b), [`e488b6a`](https://github.com/chenxin-yan/crust/commit/e488b6ae632bfd5a986847ce6afe067f2a258bf3), [`6a477a0`](https://github.com/chenxin-yan/crust/commit/6a477a0fbfa231709c57cc4c0fe5a563c4049f59), [`3f05160`](https://github.com/chenxin-yan/crust/commit/3f051602640dfd93066cd7e758b1c483035666ad)]:
  - crustjs@0.9.0

## 0.3.2

### Patch Changes

- [#909](https://github.com/chenxin-yan/crust/pull/909) [`29585a1`](https://github.com/chenxin-yan/crust/commit/29585a1ccc48ecf650137602da40afe02485407b) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - **Breaking change in a patch release:** An install that allows `@crustjs/core@^0.8.0` can pick up this change without a manifest edit. Existing `app.run()` calls will fail, including tool calls from older versions of `@crustjs/mcp`. Upgrade MCP alongside Core, or pin Core to `0.8.0` until you migrate.
  
  Import `run`, `at`, and `runCommand` from `@crustjs/core` instead of calling them as methods. Use `run(app, path, input, options)`, `at(app, path)`, or `runCommand(context, path, input, options)` inside an action. Bound handles still use `handle.run(input, options)`. Terminal-only apps keep calling `app.execute()` without bundling the programmatic runner.

- [#903](https://github.com/chenxin-yan/crust/pull/903) [`2e631ba`](https://github.com/chenxin-yan/crust/commit/2e631babd022648f2415be9f18ab67fdcd036d7d) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Let bundlers drop unused Extension and Context factories. Built CLIs skip definition checks already made at build time and freezing of internal prepared nodes, while still copying the caller's argument and flag definitions.
- Updated dependencies [[`f1a5b87`](https://github.com/chenxin-yan/crust/commit/f1a5b87ad1ea56f6a0124c0fdaef65678e551357)]:
  - @crustjs/utils@0.5.1

## 0.3.1

### Patch Changes

- [#837](https://github.com/chenxin-yan/crust/pull/837) [`75e8a77`](https://github.com/chenxin-yan/crust/commit/75e8a77d4708e554bef9dc5f2c222dd8fa12739a) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `mcp` no longer loads the command modules of `hidden` and `mcp: false` commands when it starts. It read every command to check `include` paths, which in a CLI built by `crust build` loaded every module that otherwise loads on use. It now reads only the commands it serves as tools, and those on an `include` path.

- [#859](https://github.com/chenxin-yan/crust/pull/859) [`6510d79`](https://github.com/chenxin-yan/crust/commit/6510d79676e9036ca220824cc85e4d17b977029e) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `<cli> mcp` closes its server on the first SIGINT or SIGTERM, even while the client keeps stdin open; it used to keep serving until the client disconnected.

- [#789](https://github.com/chenxin-yan/crust/pull/789) [`9598b12`](https://github.com/chenxin-yan/crust/commit/9598b123474edda00f32556ecb1df1e8a4784a54) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Tighten Extension-owned definition keys and add inline Standard Schema validation for `prompts()`:
  
  - **`@crustjs/core`:**
    - `.owns({ args?, flags?, commands? })` scopes owned definition keys per surface, detects conflicting owners across Extensions (`duplicate-owner`) unless both opt into `shared: true`, and supports per-key validators (`invalid-owned-key`) that run from source and in `crust build` (stripped from built artifacts).
    - New `ValueFlagExtras` augmentation interface for keys valid only on value-taking flags (`boolean`, `count`, and `exclusive` flags reject them at compile time).
    - `ExtensionContext.bindText(input, { validate: true })` validates Standard Schemas on the supplied arguments and flags before committing them.
  - **`@crustjs/extensions/prompts`:** `prompts()` now validates Standard Schemas inline during `input()` prompts so users can fix invalid answers immediately, and rejects `prompt` on unsupported definitions (`count`, `exclusive` groups/members, repeatable/variadic lists without `choices`) during definition checks.
  - **`@crustjs/completion`:** `complete` now augments `ValueFlagExtras` (rejected on `boolean`, `count`, and `exclusive` flags at compile time) and validates definitions via `.owns()`.
  - **`@crustjs/config` & `@crustjs/mcp`:** scope `config` to flags (`shared: true`) and `mcp` to commands.
- Updated dependencies [[`0f39a63`](https://github.com/chenxin-yan/crust/commit/0f39a637928ca8cc761ece3259d377cb809da749), [`2c94b7a`](https://github.com/chenxin-yan/crust/commit/2c94b7a708f067fea0abadab381d05d681c501f6), [`2c94b7a`](https://github.com/chenxin-yan/crust/commit/2c94b7a708f067fea0abadab381d05d681c501f6), [`d4d601e`](https://github.com/chenxin-yan/crust/commit/d4d601e82e029e4bec3b49309d938c4e7f497674), [`384951a`](https://github.com/chenxin-yan/crust/commit/384951aa2242c319c5a94e8632522009602ef3c0), [`66ca27b`](https://github.com/chenxin-yan/crust/commit/66ca27b35a4635bc33af04ea3f178b8f1d7033c2), [`66ca27b`](https://github.com/chenxin-yan/crust/commit/66ca27b35a4635bc33af04ea3f178b8f1d7033c2), [`66ca27b`](https://github.com/chenxin-yan/crust/commit/66ca27b35a4635bc33af04ea3f178b8f1d7033c2), [`d4d601e`](https://github.com/chenxin-yan/crust/commit/d4d601e82e029e4bec3b49309d938c4e7f497674), [`d4d601e`](https://github.com/chenxin-yan/crust/commit/d4d601e82e029e4bec3b49309d938c4e7f497674), [`d4d601e`](https://github.com/chenxin-yan/crust/commit/d4d601e82e029e4bec3b49309d938c4e7f497674), [`dd3950b`](https://github.com/chenxin-yan/crust/commit/dd3950b218d38fd59bedb81f435d25ea90af99a5), [`d4d601e`](https://github.com/chenxin-yan/crust/commit/d4d601e82e029e4bec3b49309d938c4e7f497674), [`047fc12`](https://github.com/chenxin-yan/crust/commit/047fc123becf6f7f109291a6792065037adc4cf9), [`7396214`](https://github.com/chenxin-yan/crust/commit/7396214126d3fa7f5034f2da3d473d06e50d9a77), [`075231f`](https://github.com/chenxin-yan/crust/commit/075231ff6927040c4afa4dd418674e82e25edbc5), [`acb7e2c`](https://github.com/chenxin-yan/crust/commit/acb7e2c6aee236653964107a833368ffe66ced44), [`f98ca6b`](https://github.com/chenxin-yan/crust/commit/f98ca6b2299874d3ed8192f6756fd4390dfbc99c), [`d4d601e`](https://github.com/chenxin-yan/crust/commit/d4d601e82e029e4bec3b49309d938c4e7f497674), [`075231f`](https://github.com/chenxin-yan/crust/commit/075231ff6927040c4afa4dd418674e82e25edbc5), [`a771665`](https://github.com/chenxin-yan/crust/commit/a7716652cf381a9cbd15d5537c43a4c7bf2b25e6), [`81f1c9c`](https://github.com/chenxin-yan/crust/commit/81f1c9c6a7f3b1d9e36803b650e54b765a9c51db), [`15c3481`](https://github.com/chenxin-yan/crust/commit/15c3481a59d578dea5e40afe18f3ce8e2e71c6f8), [`7aae764`](https://github.com/chenxin-yan/crust/commit/7aae764e3128247d040805d8fcd91373fc7ff49f), [`bf196c7`](https://github.com/chenxin-yan/crust/commit/bf196c7effa2c5c0072a74dc25e0bf41f37a663f), [`93537dc`](https://github.com/chenxin-yan/crust/commit/93537dc988166c029c3b421099021d499a0f0561), [`79ffe51`](https://github.com/chenxin-yan/crust/commit/79ffe51b62e0380f22fcf995748d2144d1e378ae), [`e4f1340`](https://github.com/chenxin-yan/crust/commit/e4f134040db3dad0c957cf437939c3a38ef30ed9), [`551430b`](https://github.com/chenxin-yan/crust/commit/551430b93a5a3fb4331fa0c1898a280d21498e6c), [`9598b12`](https://github.com/chenxin-yan/crust/commit/9598b123474edda00f32556ecb1df1e8a4784a54), [`66ca27b`](https://github.com/chenxin-yan/crust/commit/66ca27b35a4635bc33af04ea3f178b8f1d7033c2), [`1b9d213`](https://github.com/chenxin-yan/crust/commit/1b9d21361b87cdb2de0baefeb17d995b1aa5730c), [`f8e65c6`](https://github.com/chenxin-yan/crust/commit/f8e65c63d4bcbf342d93e6510993d77a1cd89a71), [`f98ca6b`](https://github.com/chenxin-yan/crust/commit/f98ca6b2299874d3ed8192f6756fd4390dfbc99c), [`e27038e`](https://github.com/chenxin-yan/crust/commit/e27038e54ae30d1a739552018cf4f6f47ba70c50), [`69c13eb`](https://github.com/chenxin-yan/crust/commit/69c13ebfd9e1fe981d453aba765566442ba45ee0), [`e4f1340`](https://github.com/chenxin-yan/crust/commit/e4f134040db3dad0c957cf437939c3a38ef30ed9), [`bf196c7`](https://github.com/chenxin-yan/crust/commit/bf196c7effa2c5c0072a74dc25e0bf41f37a663f), [`fd9c9c8`](https://github.com/chenxin-yan/crust/commit/fd9c9c8e28308c8a14489e039db3f0cc58731c81), [`f98ca6b`](https://github.com/chenxin-yan/crust/commit/f98ca6b2299874d3ed8192f6756fd4390dfbc99c), [`e4f1340`](https://github.com/chenxin-yan/crust/commit/e4f134040db3dad0c957cf437939c3a38ef30ed9), [`075231f`](https://github.com/chenxin-yan/crust/commit/075231ff6927040c4afa4dd418674e82e25edbc5)]:
  - @crustjs/utils@0.5.0
  - @crustjs/core@0.8.0

## 0.3.0

### Minor Changes

- [#768](https://github.com/chenxin-yan/crust/pull/768) [`9c974d5`](https://github.com/chenxin-yan/crust/commit/9c974d55627926643762fce87f3a2d7546c20c0e) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - An agent can branch on a failure's code, and the indexes it reads no longer repeat the flags every command shares.
  
  - `json()` prints an error's `code` when it is an identifier-like string, such as Node's `ENOENT` or your own `NOT_FOUND`: `{"code":"NOT_FOUND","message":"No item 2"}`. An MCP tool failure starts with that code instead of the error's class name. Only the shape is checked, so a code of that shape set by a library you call is printed too. `ConfirmationRequiredError` has the code `CONFIRMATION_REQUIRED`, and the `NonInteractiveError` of `@crustjs/prompts` and `@crustjs/tui` has `NON_INTERACTIVE`. `@crustjs/utils/json` exports `errorCode(error)`, which reads it.
  - An unknown command prints as JSON when `--json` is typed before any `--`: `my-cli delpoy --json` writes `{"code":"COMMAND_NOT_FOUND","message":"Unknown command \"delpoy\".","details":{…}}` to stderr, where `json()` alone printed Core's plain `Error:` line and `didYouMean()` printed its own text. With `didYouMean()` the JSON message ends with its suggestion, whatever the `.extend()` order.
  
  **Behavior change:** `details.parentCommand`, the parent's whole Command Snapshot, is no longer enumerable on a `COMMAND_NOT_FOUND` `CrustError`: the constructor hides it on the details it is given. `JSON.stringify(error)`, `json()`, a spread, and `Object.keys(error.details)` leave it out, and serializing the error no longer builds every lazy command; read it as `error.details.parentCommand`. `details.available` still names the commands.
  
  **Behavior change:** the `--llms` index of two or more commands lists a flag once, under "Global flags" before the commands, when every command inherits it with the same definition, such as `--help` or `--json`. Each command still lists the rest of its flags.
  
  **Behavior change:** a generated skill documents such a flag once, under "Global Flags" in `SKILL.md`, and each command's file links there instead of repeating it.
  
  `@crustjs/core/tooling` exports `sharedInheritedFlags(commands)`, which both renderers use: the flags every one of two or more given commands inherits with one definition. A flag that two Contexts define differently under one name is not shared, even where the two print alike, and a member of an exclusive group is shared only when the whole group is the same.

- [#743](https://github.com/chenxin-yan/crust/pull/743) [`c8faa53`](https://github.com/chenxin-yan/crust/commit/c8faa536016ec50c22d94d543b68c25886098d11) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - **Breaking:** an Extension's id is the string passed to `defineExtension()`. `defineExtensionId()` and the `ExtensionId` type are removed.
  
  - Replace `defineExtension(defineExtensionId("acme:preview"))` with `defineExtension("acme:preview")`, and drop the `defineExtensionId` import. The literal id is still inferred, so a later registration of the same id still removes the earlier one's flags from the types. A blank or untrimmed id throws the same `DEFINITION` error (`empty-id`), now from `defineExtension()`.
  - Where a type said `ExtensionId`, it says `string`: `outcome.by`, `command.extension` and `flag.extension` in snapshots, the build report's ids, and section audiences.
  - `sectionsFor()` and `visibleSectionsFor()` from `@crustjs/core/tooling` accept an Extension as well as an id, as `only` and `except` do. An Extension can name itself in its own hook: `visibleSectionsFor(snapshot, webDocs)` inside `webDocs`'s own `.build()`. An audience id given as a string must be non-empty and trimmed, as an Extension's id is.
  - Refer to an Extension by the Extension itself, not a separate id variable: `only: [help]`, `outcome.by === help.id`.
  - `@crustjs/mcp`: **Breaking:** the `MCP` id constant is no longer exported; use `mcp.id`.
  
  See [Extensions](https://crustjs.com/docs/guide/extensions#ids-and-builders).

- [#725](https://github.com/chenxin-yan/crust/pull/725) [`2b026a7`](https://github.com/chenxin-yan/crust/commit/2b026a7f3d5ae19d7e0d7217cab66f03f8e87191) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Flags can be hidden, deprecated, grouped as mutually exclusive, and made to need another flag, and `integer` and `number` flags take a negative number as the next word. See [Arguments and flags](https://crustjs.com/docs/guide/arguments-and-flags#one-of-several-flags). **Breaking:** `FlagDef` gains `type: "exclusive"`, `UsageSegment` gains `kind: "exclusive"`, and `RunInputValue` gains the group's `{ flag, value }`, so code that switches over them needs a case.
  
  - New `type: "exclusive"` flag groups: one entry whose `flags` are the members, each a single-value flag with its own spellings, and optional `required: true`. The value is `{ flag, value }` for the member given, or `{ flag }` for a boolean member; typed `run()`, `--input`, and MCP take the same shape. Two members, or none when required, is a usage error (exit status 2), and sources are compared level by level: the command line, then the environment. Usage shows the group as `(--org-id <string> | --all)`; help, man pages, completion, and skills list the members. Member names share the flag namespace, checked like other collisions when the CLI runs from source or in `crust build`.
  - New `requires: ["json"]` on a flag: given without the named flags of the same record, the invocation is a usage error (`Flag "--jq" requires "--json"`). Names are type-checked.
  - New `hidden: true` on flags: parsed as usual, and left out of help, man pages, completion, skills, search, and command input schemas.
  - New `deprecated: "message"` on flags and in command config: given on the command line, it prints `Warning: flag "--name" is deprecated. message` (or `command "app db"`) on stderr once, and help, man pages, skills, and the schema index append `[deprecated: message]`. Command input schemas mark such a flag `deprecated: true`, and an MCP tool's description carries the command's marker. `CommandDocumentation` and `DocumentationFlag` gain `deprecated`, `DocumentationFlag` gains `group`, and `FlagSnapshot` gains `hidden`, `deprecated`, and the group's `flags`. `formatDescription()` takes the deprecation message as a sixth argument.
  - `integer` and `number` flags take a negative number as the next word (`head -n -5`); other value-taking flags still refuse a word that starts with `-` and say to write `--flag=<value>`.
  - A short flag keeps the `=` of an attached value (`-d=` is `=`), as POSIX tools do. When such a value is rejected, the error says what to write: `Invalid value for --template. Expected one of: vue, react. Write -t vue or --template=vue.` `-D=1` on a boolean short now says `Flag "-D" does not take a value.` instead of `Unknown flag "-="`.
  - `@crustjs/env` rejects `deprecated`, `requires`, and `type: "exclusive"` at compile time, as argv-only vocabulary. `@crustjs/config` settings take `hidden` and `deprecated`.
  
  ```ts
  new Crust("deploy").flags({
    scope: {
      type: "exclusive",
      required: true,
      flags: { "org-id": { type: "string", env: "DEPLOY_ORG_ID" }, all: { type: "boolean" } },
    },
    jq: { type: "string", requires: ["json"] },
    json: { type: "boolean" },
    "kernel-memory": { type: "string", hidden: true, deprecated: "Use --memory instead." },
  });
  ```

- [#738](https://github.com/chenxin-yan/crust/pull/738) [`5dbb450`](https://github.com/chenxin-yan/crust/commit/5dbb45029a4ebb44cd37a3c832c3d3b3b97fc2e4) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - The root command's metadata takes the keys packages add through `CommandExtras`, as every other command does: `new Crust("my-cli", { mcp: { readOnlyHint: true } })` compiles once `@crustjs/mcp` is in the project. `RootCommandMeta` is now an interface that extends `CommandExtras`. On the root, `mcp: false` keeps every command out of the tools, and hints become the root tool's annotations. A root key no installed Extension owns is a `DEFINITION` error (`unowned-key`) from source and in `crust build`, as on any command.

- [#738](https://github.com/chenxin-yan/crust/pull/738) [`5dbb450`](https://github.com/chenxin-yan/crust/commit/5dbb45029a4ebb44cd37a3c832c3d3b3b97fc2e4) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - **Breaking:** `run()` and the action's `runCommand()` capture output exactly as written. `RunOutcome.stdout` and `.stderr` no longer drop a final newline, so `stdout("done")` captures `"done\n"`, as `captureExecute()` already does: one rule for every capture. Compare `outcome.stdout` against text that ends in the newline, such as `"done\n"`. An MCP tool's text content is the captured output as it is, so a text result or stderr block now ends in its newline.

- [#723](https://github.com/chenxin-yan/crust/pull/723) [`9c4ae2c`](https://github.com/chenxin-yan/crust/commit/9c4ae2cad5fe3600ea39028f20fd2993a6b4a758) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - One property says how a list argument collects its words: `variadic: true | "afterDoubleDash" | "passthrough"`. Wrapper commands such as `docker run <image> <command...>` now take the other program's words as typed, without `--`. See [Wrapper commands](https://crustjs.com/docs/guide/arguments-and-flags#wrapper-commands). **Breaking:** `afterDoubleDash: true` is replaced by `variadic: "afterDoubleDash"`, `rawArgs` and `raw` are removed, and a word no argument takes is a usage error after `--` too.
  
  - `variadic: "passthrough"`: the command reads flags only before its first positional. From there on every word is kept as typed, flags and a later `--` included, so `run --rm alpine ls -la --color` gives `command` the words `ls -la --color`. A `--` before the first positional still ends flags. Help shows `[options]` before every argument, and shell completion offers no flags after the first positional and completes every later word as the argument it fills. Bash and fish completion also treat a lone `-` (stdin) as a positional, as Core does.
  - `variadic: "afterDoubleDash"` replaces `afterDoubleDash: true` and takes every word after `--`. The single-word form (`afterDoubleDash: true` without `variadic`) is gone.
  - Words after `--` fill arguments like any other positional values, and a word no argument takes is `Unexpected positional argument` (`VALIDATION`, exit 2): `app ps -- anything` fails instead of running `ps`. A list of words after `--` too long to spread as call arguments (about 135,000 words on Node) no longer overflows the call stack.
  - `rawArgs` is removed from the action and Extension contexts and from `ParsedCommandArgv`, and `ParseResult.rawArgs` with it; `excessArgs` now holds the leftover words on both sides of `--`. `raw` is removed from typed `run()` input, `bindInput()`, `sources`, `--input`, `commandInputSchema()`, `parseCommandInput()`, and MCP tool inputs; `RAW_INPUT_PROPERTY` is no longer exported from `@crustjs/core/tooling`, and `raw` is an ordinary argument or flag name. Declare a `"passthrough"` or `"afterDoubleDash"` argument for words meant for another program.
  - The argument-list rules are TypeScript errors only: an `"afterDoubleDash"` or `"passthrough"` argument must be last (`FIX_LAST_ARGUMENT_POSITION`); a `variadic: true` argument must be last or directly before a final `"afterDoubleDash"` one (`FIX_VARIADIC_POSITION`); and, new, a required argument cannot follow an optional one (`FIX_REQUIRED_AFTER_OPTIONAL`), which could never be left out. `ArgSnapshot.afterDoubleDash` and `DocumentationArg.afterDoubleDash` are removed; `variadic` carries the mode. The new `VariadicMode` type is exported.
  - `@crustjs/openapi`: the `reserved-input-name` lint rule is removed, since `raw` is no longer reserved.
  
  ```ts
  new Crust("run")
    .flags({ rm: { type: "boolean" } })
    .args(
      { name: "image", type: "string", required: true },
      { name: "command", type: "string", variadic: "passthrough" },
    )
    .action(({ args, stdout }) => stdout(`${args.image}: ${args.command.join(" ")}`));
  // run --rm alpine ls -la --color  →  alpine: ls -la --color
  ```

- [#729](https://github.com/chenxin-yan/crust/pull/729) [`1f7c8c0`](https://github.com/chenxin-yan/crust/commit/1f7c8c0ea4504b0ac2b833f436fe46077600ee4d) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `--json` handles more of what a command returns or fails with.
  
  - An object property holding `undefined` is left out, as `JSON.stringify` leaves it out, instead of failing with "the command result is not JSON data". An optional field such as `z.string().optional()` no longer breaks `--json` depending on the data. MCP tool results and `nextSteps` json values follow the same rule, through `parseJsonValue()` in `@crustjs/utils/json`.
  - A value that is not JSON data is reported with where it sits: `--json: the command result is not JSON data (items[3].createdAt: Not a plain object).`
  - An argv syntax error, such as an unknown flag or a flag missing its value, is written to stderr as JSON when `--json` is its own word before any `--`, with Core's `details` (the flag's name and the reason). It printed Core's `Error:` line before. The exit code stays 2.
  - The `help` command of `help({ command: true })`, `completion <shell>`, and `@crustjs/mcp`'s `mcp config` return the text they print, so `--json` prints it once as a JSON string, where stdout used to be empty.

- [#738](https://github.com/chenxin-yan/crust/pull/738) [`5dbb450`](https://github.com/chenxin-yan/crust/commit/5dbb45029a4ebb44cd37a3c832c3d3b3b97fc2e4) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - **Breaking:** a tool call whose command completed with a non-zero exit code, set with `exitCode(n)`, now returns `isError: true`, as the MCP specification asks for business-logic failures. Its content is unchanged: the text, `structuredContent`, and stderr are the same as before. It used to look like a success, so an agent could not tell `grep`-style "no match" or a failed check from a passing one. `toolResultFromOutcome()` applies the rule, so a custom server gets it too.

- [#733](https://github.com/chenxin-yan/crust/pull/733) [`8b35a10`](https://github.com/chenxin-yan/crust/commit/8b35a101a4ed2b0e1dd66a73697eb175226cac88) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - **Breaking:** `mcpExtension()` is renamed `mcp()`, takes no `app` option, and a command's own `mcp` key replaces the `exclude` option.
  
  - `mcp` serves the application it runs in, read from its action's `rootCommand` and run through `runCommand`. Replace `.extend(mcpExtension({ app: (): AnyCrust => app }))` with `.extend(mcp())`; the self-reference and its annotation go away, and commands added after `.extend(mcp())` are tools too. `createMcpServer(app)` and `serveStdio(app)` still take the application, for serving outside a CLI.
  - `mcp?: false | { title?, readOnlyHint?, destructiveHint?, idempotentHint?, openWorldHint? }` on command metadata, for `defineCommand()` and inline `.command()`. `mcp: false` keeps the command and everything under it out of the tools; replace `exclude: [["wipe"]]` with `mcp: false` on `wipe`. An object becomes the tool's MCP `annotations`, which Crust could not set before. A command that sets the key in an application that does not install `mcp()` is a `DEFINITION` error (`unowned-key`), also when served with `createMcpServer()`.
  - `include` stays, and `mcp: false` wins over it. `McpTool` gains `annotations`, and `McpToolAnnotations` is exported.
  
  See [MCP](https://crustjs.com/docs/modules/mcp).

- [#754](https://github.com/chenxin-yan/crust/pull/754) [`f8a4e14`](https://github.com/chenxin-yan/crust/commit/f8a4e1456f9bd1c6868f8c7878162217774934c1) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `McpToolOutputSchema` types its keywords as `JsonValue` instead of `unknown`, matching the `Readonly<JsonObject>` output schema of a Command Snapshot it is built from.

- [#688](https://github.com/chenxin-yan/crust/pull/688) [`829a63e`](https://github.com/chenxin-yan/crust/commit/829a63ecbd719d51d784584eec40fedc5dd1a670) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `discovery: "progressive"` (on `mcp()`, `serveStdio()`, and `createMcpServer()`, typed `McpServerOptions`; `toolsFromSnapshot()` does not take it) makes `tools/list` return three fixed tools instead of one per command: `search_tools({ query, limit? })` returns the best-matching tools' names and descriptions (command names, then descriptions, then argument and flag names by descending base weight, all else equal, with words most tools share weighing least), `get_tool_details({ name })` returns one tool as `tools/list` would list it, and `call_tool({ name, arguments? })` calls it with the same result as `tools/call`. The default, `"direct"`, is unchanged. Unknown, hidden, `mcp: false`, and unincluded Extension tool names stay `InvalidParams` protocol errors.

### Patch Changes

- [#739](https://github.com/chenxin-yan/crust/pull/739) [`442bb7a`](https://github.com/chenxin-yan/crust/commit/442bb7a5111e29e57278b2fa37853cf7112c78c0) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Optional options and definition keys accept an explicit `undefined` under `exactOptionalPropertyTypes`, so a value that may be absent, such as an optional flag's, can be passed on as it is: `{ env: flags.env }` instead of `...(flags.env ? { env: flags.env } : {})`. This covers the options of exported functions, constructors and builder methods, argument, flag and command definitions with the keys packages add to them, and configuration types. Without the option nothing changes. `updateNotifier()` also accepts a `latestVersion` that may be `undefined` when no `registryUrl` is given.

- [#767](https://github.com/chenxin-yan/crust/pull/767) [`0e7d514`](https://github.com/chenxin-yan/crust/commit/0e7d514a42dd20fcb67224548f520de5038f9443) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - A built CLI carries less code it does not use.
  
  - A program that defines no Context is bundled without the code that serves Contexts, about 2 KB gzip. Each Context carries that code with it, so a bundler drops it when nothing calls `defineContext()`. There is nothing to configure. A CLI that uses a Context is about 0.3 KB larger.
  - A Context or Extension defined by another copy of `@crustjs/core`, such as a second installed version, is refused where it is handed to an app, with a `DEFINITION` error of reason `foreign-handle`. Before, it failed inside Core with a `TypeError`.
  - A CLI that uses `man()` no longer carries the page renderer: `crust build` runs it, the built CLI never does. About 2.7 KB gzip.
  - Bundled with esbuild and the build marker defined, a CLI no longer carries the snapshot protocol, about 1.2 KB gzip. Output from `crust build` is unchanged.
  - Core no longer makes a Node runtime package carry Bun's helper for `await using`.
  - Importing a helper from `@crustjs/man`, `@crustjs/mcp`, or `@crustjs/skills` without calling its Extension no longer bundles the Extension.
- Updated dependencies [[`9c974d5`](https://github.com/chenxin-yan/crust/commit/9c974d55627926643762fce87f3a2d7546c20c0e), [`2ff8367`](https://github.com/chenxin-yan/crust/commit/2ff8367098e6fced79f7f56409745ba88c58452f), [`aa64910`](https://github.com/chenxin-yan/crust/commit/aa64910af94f0659c2790fb4ea3a5729852d3520), [`6a90c7e`](https://github.com/chenxin-yan/crust/commit/6a90c7ed3e2ab915497a55b5c56b0c0bd2307e5b), [`aa64910`](https://github.com/chenxin-yan/crust/commit/aa64910af94f0659c2790fb4ea3a5729852d3520), [`2301bb3`](https://github.com/chenxin-yan/crust/commit/2301bb3426ca621e51cdd0b2c1d2ba20059ff8ab), [`673fcfb`](https://github.com/chenxin-yan/crust/commit/673fcfbbb53b51bafc76e79659d52d384dad1b7f), [`e9d4b03`](https://github.com/chenxin-yan/crust/commit/e9d4b039f23eb923e10347cbdd62fcd14a1218c1), [`e9d4b03`](https://github.com/chenxin-yan/crust/commit/e9d4b039f23eb923e10347cbdd62fcd14a1218c1), [`7c784bc`](https://github.com/chenxin-yan/crust/commit/7c784bcae98346a3f53dee54469e5c80527df039), [`e9d4b03`](https://github.com/chenxin-yan/crust/commit/e9d4b039f23eb923e10347cbdd62fcd14a1218c1), [`d59860e`](https://github.com/chenxin-yan/crust/commit/d59860e96475c339381e048e82b3e4a906da7ad9), [`5dbb450`](https://github.com/chenxin-yan/crust/commit/5dbb45029a4ebb44cd37a3c832c3d3b3b97fc2e4), [`cc222e5`](https://github.com/chenxin-yan/crust/commit/cc222e5df58dbb5b9a564d71b4c56fa157bd6298), [`c8faa53`](https://github.com/chenxin-yan/crust/commit/c8faa536016ec50c22d94d543b68c25886098d11), [`a2bf260`](https://github.com/chenxin-yan/crust/commit/a2bf260e384be38f4a6ed031b26041b6a6ca74ab), [`209f46e`](https://github.com/chenxin-yan/crust/commit/209f46e06bff20368dda2c114c79ce47858cb68a), [`2b026a7`](https://github.com/chenxin-yan/crust/commit/2b026a7f3d5ae19d7e0d7217cab66f03f8e87191), [`40cafaa`](https://github.com/chenxin-yan/crust/commit/40cafaa9d2bc6829c37603c3ff2c47537a42da44), [`3adc7a5`](https://github.com/chenxin-yan/crust/commit/3adc7a5b73b847fd8ef3a663066be8e48b7c2923), [`40867cf`](https://github.com/chenxin-yan/crust/commit/40867cf6a325be0b6659bb91ba6ec74b58c5e507), [`e9d4b03`](https://github.com/chenxin-yan/crust/commit/e9d4b039f23eb923e10347cbdd62fcd14a1218c1), [`79fc33a`](https://github.com/chenxin-yan/crust/commit/79fc33a844e5a6327d6b67e5ca24697f2ec316b7), [`40cafaa`](https://github.com/chenxin-yan/crust/commit/40cafaa9d2bc6829c37603c3ff2c47537a42da44), [`f33da63`](https://github.com/chenxin-yan/crust/commit/f33da63cfb00fda51e6011b8aa7beb081fc42ead), [`3994884`](https://github.com/chenxin-yan/crust/commit/3994884d2099611723c7821c49a1ebe247ddd3d8), [`7587690`](https://github.com/chenxin-yan/crust/commit/75876906d0fec3637cc8649a032c871c0ff49d76), [`5dbb450`](https://github.com/chenxin-yan/crust/commit/5dbb45029a4ebb44cd37a3c832c3d3b3b97fc2e4), [`5dbb450`](https://github.com/chenxin-yan/crust/commit/5dbb45029a4ebb44cd37a3c832c3d3b3b97fc2e4), [`a01d6e9`](https://github.com/chenxin-yan/crust/commit/a01d6e99886183a5dd52ec13712d5ba4fdcf353e), [`40cafaa`](https://github.com/chenxin-yan/crust/commit/40cafaa9d2bc6829c37603c3ff2c47537a42da44), [`d59860e`](https://github.com/chenxin-yan/crust/commit/d59860e96475c339381e048e82b3e4a906da7ad9), [`40cafaa`](https://github.com/chenxin-yan/crust/commit/40cafaa9d2bc6829c37603c3ff2c47537a42da44), [`822f480`](https://github.com/chenxin-yan/crust/commit/822f480b1ab4db31b4c0f83903b81d612bd99b67), [`e8f1e5a`](https://github.com/chenxin-yan/crust/commit/e8f1e5abaaaf802e4a3ffcb613c3c4f0181bcd95), [`bf57699`](https://github.com/chenxin-yan/crust/commit/bf57699ac02ff54eee86b6964d9ce68a164e637c), [`5875326`](https://github.com/chenxin-yan/crust/commit/587532604fea8f191aff23d897d4fc8e49526381), [`224c684`](https://github.com/chenxin-yan/crust/commit/224c684dfc59be282a1ef4319ade4c017b62283b), [`9c4ae2c`](https://github.com/chenxin-yan/crust/commit/9c4ae2cad5fe3600ea39028f20fd2993a6b4a758), [`920bd71`](https://github.com/chenxin-yan/crust/commit/920bd715368d3abaa65f36c632f0e48954301466), [`442bb7a`](https://github.com/chenxin-yan/crust/commit/442bb7a5111e29e57278b2fa37853cf7112c78c0), [`1f7c8c0`](https://github.com/chenxin-yan/crust/commit/1f7c8c0ea4504b0ac2b833f436fe46077600ee4d), [`9a872e7`](https://github.com/chenxin-yan/crust/commit/9a872e72e5377ed9a690e9a3be204a9a5e05070d), [`5dbb450`](https://github.com/chenxin-yan/crust/commit/5dbb45029a4ebb44cd37a3c832c3d3b3b97fc2e4), [`9707347`](https://github.com/chenxin-yan/crust/commit/9707347f1e907527b275cb1d28a2965ad43c6a93), [`f73b7df`](https://github.com/chenxin-yan/crust/commit/f73b7df5d91c407c6db7da77b69093bee4889cbd), [`0e7d514`](https://github.com/chenxin-yan/crust/commit/0e7d514a42dd20fcb67224548f520de5038f9443), [`4280430`](https://github.com/chenxin-yan/crust/commit/4280430065cc30bbf6ed16ea62008ddd4ab0169f), [`edb6671`](https://github.com/chenxin-yan/crust/commit/edb66715c2462bdc11a6032054dc759eb48ceb5b), [`e9d4b03`](https://github.com/chenxin-yan/crust/commit/e9d4b039f23eb923e10347cbdd62fcd14a1218c1), [`87f44c7`](https://github.com/chenxin-yan/crust/commit/87f44c7aabd291f18a602f8abd8545c677921311), [`72a8a6c`](https://github.com/chenxin-yan/crust/commit/72a8a6c7af61fc57c167d8a2325fb828e34ffab7), [`2301bb3`](https://github.com/chenxin-yan/crust/commit/2301bb3426ca621e51cdd0b2c1d2ba20059ff8ab), [`829a63e`](https://github.com/chenxin-yan/crust/commit/829a63ecbd719d51d784584eec40fedc5dd1a670)]:
  - @crustjs/utils@0.4.0
  - @crustjs/core@0.7.0

## 0.2.1

### Patch Changes

- [#659](https://github.com/chenxin-yan/crust/pull/659) [`23f140f`](https://github.com/chenxin-yan/crust/commit/23f140fd1aa0898eff6389d9e2e77f142e77d876) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - MCP tools and command input now match what a command actually receives.
  
  - Tool input schemas and `schema <cmd>` no longer list flags an Extension declares, such as `help`, `json`, `input`, `llms`, or `color`; Context-owned flags such as `confirm()`'s `yes` stay. `CommandSnapshot` and `FlagSnapshot` gain an `extension` field naming the Extension that contributed a command or flag. Sending such a key in a tool call or in `--input` JSON fails with `Flag "--json" is not command input: set it on the command line`, so `{"input": "-"}` can no longer read the MCP server's stdin and stall the session. An argument that shares an Extension flag's name, such as `<input>` next to `input()`, is now valid command input instead of an error.
  - MCP tool calls now apply flag `env` fallbacks: a flag the input omits reads its variable from the server's `process.env`, then its default, as on the command line, so an MCP client's `env` configuration reaches tool calls. Env-backed flags are optional in tool input schemas, with the variable named in their description.
  - `run()` now applies flag `env` fallbacks from `process.env`, like the command line, and gains an `env` option that replaces it: `app.run(path, input, { env: {} })` keeps results independent of the caller's shell, e.g. in tests. `execute()` gains the same `env` option. Env-backed flags are optional in typed `run()` input.
  - `mcpExtension()`, `createMcpServer()`, and `toolsFromSnapshot()` serve only the application's own commands. Extension commands such as `completion`, `schema`, `skills uninstall`, and `@crustjs/openapi`'s `api` become tools only when the new `include` option names them.
  - `readStdin()` from `@crustjs/utils/process` rejects with `stdin is in use by another reader` while another reader, such as the MCP stdio transport, consumes stdin.
  
  **Behavior change:** `run()` results now depend on `process.env` for flags with an `env` binding that the input omits, and an invalid value there fails the run; pass `{ env: {} }` to keep the 0.6.0 behavior. `--input` JSON that set `json` or `help` now fails; pass those flags on argv. MCP clients lose the Extension commands from their tool list unless `include` names them.

- [#668](https://github.com/chenxin-yan/crust/pull/668) [`2175a31`](https://github.com/chenxin-yan/crust/commit/2175a31cf2317445f912b4196f60540b3756c583) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `<cli> mcp` now speaks MCP protocol revision 2026-07-28, on version 2 of the MCP TypeScript SDK (`@modelcontextprotocol/server`, which replaces `@modelcontextprotocol/sdk`).
  
  - A client that supports 2026-07-28 is served that revision: `server/discover` instead of the `initialize` handshake, `resultType` on every result, and `ttlMs` and `cacheScope` on `tools/list`.
  - A client that opens with `initialize` is served the revision it asks for, 2025-11-25 or earlier, as before. The opening exchange decides; there is nothing to configure.
  - Tools, schemas, results, and progress notifications are the same under every revision. Arrays and primitives stay wrapped as `{ "result": value }` in `structuredContent`, which revisions before 2026-07-28 require.
  
  **Behavior change:** `serveStdio()` takes the application instead of a server, because the SDK builds the server for the revision the client opens with: write `serveStdio(app, options)` where you wrote `serveStdio(await createMcpServer(app, options))`. `createMcpServer()` returns the `Server` class of `@modelcontextprotocol/server`, which speaks 2025-11-25 and earlier only when you connect it to a transport yourself. Applications that only use `mcpExtension()` need no change.
  
  **Behavior change:** the error for an unknown tool reads `Tool <name> not found` where it read `MCP error -32602: Tool <name> not found`; its code is still `-32602`. A protocol message larger than 10 MB now closes the connection. The SDK dependency is licensed Apache-2.0 where version 1 was MIT.

- [#662](https://github.com/chenxin-yan/crust/pull/662) [`08ede40`](https://github.com/chenxin-yan/crust/commit/08ede40377c4749f73e5c4dd8130321b17b8890a) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - The optional `typescript` peer dependency now accepts TypeScript 5.9 and later (`>=5.9.0`) instead of only 7.x, so `npm install` no longer fails with `ERESOLVE` in projects on TypeScript 5.9 or 6. Before TypeScript 7, a one-character emoji `short` flag is rejected, and on 5.9 a `@crustjs/store` field's `validate` callback needs an explicit parameter type.
- Updated dependencies [[`23f140f`](https://github.com/chenxin-yan/crust/commit/23f140fd1aa0898eff6389d9e2e77f142e77d876), [`efdf932`](https://github.com/chenxin-yan/crust/commit/efdf932eac278054e173dd1b433923b11e25345c), [`bebf191`](https://github.com/chenxin-yan/crust/commit/bebf1913993f866b0a583580bf4f28b0622c64f9), [`63f7e76`](https://github.com/chenxin-yan/crust/commit/63f7e76a25741c42224e3268b90962bde6d8a529)]:
  - @crustjs/utils@0.3.1

## 0.2.0

### Minor Changes

- [#611](https://github.com/chenxin-yan/crust/pull/611) [`3f6a973`](https://github.com/chenxin-yan/crust/commit/3f6a973e7765856a36444c7a14e96b96a6faee14) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Tools advertise more agent metadata: commands with a representable `.output()` schema carry an `outputSchema` matching their `structuredContent` (object schemas as is, non-object schemas wrapped as `{ result }`; a schema that may describe an object or not, such as one without a top-level `type`, and a non-object schema that wrapping would break, such as one with a `$ref` outside `#/$defs/` or an `$id`, are not advertised), and their calls that end with only captured stdout return `isError`, since MCP requires `structuredContent` from them; calls with a `progressToken` receive a `notifications/progress` for each event an async generator action yields (string events become the `message`). Schema-backed args and flags are now described by their schema's input JSON Schema when `run()` accepts that shape, through `commandInputSchema()`.

- [#567](https://github.com/chenxin-yan/crust/pull/567) [`2821b47`](https://github.com/chenxin-yan/crust/commit/2821b479175e77e513330ac5100b50ac159573a7) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Breaking: the `McpServerOptions` alias is removed; `createMcpServer()` takes `McpToolsOptions`, the type it already was.

- [#617](https://github.com/chenxin-yan/crust/pull/617) [`02f1acc`](https://github.com/chenxin-yan/crust/commit/02f1acc0f165aac94ba60fc90c33f54d622c998b) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Tool results now include what the command wrote to stderr: non-empty captured stderr follows the result as one more text block, for completed, handled, and failed calls alike, so warnings and `nextSteps()` blocks (recovery steps included) reach MCP clients. `structuredContent` and `isError` are unchanged, and calls that write nothing to stderr return the same result as before.

### Patch Changes

- [#586](https://github.com/chenxin-yan/crust/pull/586) [`484e055`](https://github.com/chenxin-yan/crust/commit/484e0552aeadbaa4103bc61553f1183ee25b212c) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Tokens after `--` now fill positional arguments. A positional value that starts with `-` can be passed after `--`, so `seek -- -5` binds `-5` to the first positional argument. Before, `seek -5` failed with `Unknown flag`, and `seek -- -5` left `-5` in `rawArgs`, so a required positional argument was reported missing. Tokens after `--` still never parse as flags.
  
  **Behavior change:** declared positional arguments that are still unfilled take tokens after `--` first, and only the remaining tokens reach the action as `rawArgs`. A command without positional arguments keeps receiving every token after `--` in `rawArgs`. A command with an optional or variadic positional argument now binds the first token after `--` (or all of them, for a variadic argument) to that argument. For example, `wrap [target] -- --watch src` now sets `target` to `--watch` and `rawArgs` to `["src"]`, where `target` used to be `undefined` and `rawArgs` held both tokens. To keep forwarding everything after `--`, pass every non-variadic positional value before `--`, or read them from `rawArgs` and drop the positional argument. A variadic positional argument now takes every token after `--` (`wrap src -- --watch` with `files...` sets `files` to `["src", "--watch"]`), so a command that forwards `rawArgs` should not declare one. `run()`'s `raw` input is unchanged and never fills `args`.
  
  The MCP tool schema's `raw` description no longer says its values act as if written after `--`; they are received as `rawArgs` and never fill arguments.

- [#539](https://github.com/chenxin-yan/crust/pull/539) [`ce12aed`](https://github.com/chenxin-yan/crust/commit/ce12aed7a34275c49b54340d1995378afedfa2a6) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Drop Deno support. Crust now targets Bun and Node.js only.
  
  - `@crustjs/crust`: `crust.runtime: "deno"` and Deno targets are removed; `deno.json`/`deno.jsonc` no longer selects a runtime. `--minify` now defaults to `true` in `--help`.
  - `create-crust`: `--runtime deno` is no longer accepted.
  - `@crustjs/utils`: `PACKAGED_BUILD_KEY` and `isPackagedBuild` are removed from `@crustjs/utils/artifacts`, and Deno compiled executables are no longer detected.
  - `@crustjs/core`: the snapshot protocol no longer checks the packaged-build marker.
  - `@crustjs/mcp`: Deno standalone builds are no longer detected as compiled executables.

- [#517](https://github.com/chenxin-yan/crust/pull/517) [`4a4386d`](https://github.com/chenxin-yan/crust/commit/4a4386d64fdef5440e77cebd8b9ac85e7a1d7350) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `createMcpServer()` and `toolsFromSnapshot()` now throw when an `exclude` path is not a canonical command path, listing each unknown path, so a bad `mcpExtension({ exclude })` path fails when the `mcp` server starts. Previously a misspelled path or an alias was silently ignored and the command stayed exposed as an MCP tool.
  
  `mcp config` now detects a Node single executable application as a compiled executable and prints `<executable> mcp` instead of passing the executable path back to itself as an entry.
  
  `@crustjs/mcp` loads the MCP SDK only when the server starts, so importing the package (and every command of a CLI using `mcpExtension`) no longer pays the SDK's load time.

- [#595](https://github.com/chenxin-yan/crust/pull/595) [`516bb0a`](https://github.com/chenxin-yan/crust/commit/516bb0a6bff1aa10c31080b799ef76c54ec12331) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Build tool input schemas and parse tool arguments with `@crustjs/core/tooling`'s `commandInputSchema()` and `parseCommandInput()`. Tool listings and argument handling are unchanged; the error for an arg and a flag sharing a name, or a definition named `raw`, now ends with "command input is one flat object" instead of "MCP tool input is one flat object".

- [#511](https://github.com/chenxin-yan/crust/pull/511) [`27f5832`](https://github.com/chenxin-yan/crust/commit/27f583260be2ad90544dd85d5653f7ab23255cff) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Read whether a tool input is required from the command snapshot, like help, man pages, skills, and completion. The snapshot now omits `required` when a default makes the value optional, so MCP no longer repeats that rule itself.
- Updated dependencies [[`6fdb8a6`](https://github.com/chenxin-yan/crust/commit/6fdb8a642b79a176d60d9a3d4be3431493201052), [`6a7e073`](https://github.com/chenxin-yan/crust/commit/6a7e073c4cb59452a03f41cbe656fd03e2b56dc9), [`a805be3`](https://github.com/chenxin-yan/crust/commit/a805be3923e60e64e34fb3ac49a41b9f4b7cf71a), [`fd54147`](https://github.com/chenxin-yan/crust/commit/fd541473c362c3f0c1054513ca00bbd681287d78), [`3c78cc9`](https://github.com/chenxin-yan/crust/commit/3c78cc9cc461be383551f599e838cb1e7253a4a1), [`f935d7a`](https://github.com/chenxin-yan/crust/commit/f935d7a2a71bebbb1da8201c112d3c688ed50f53), [`4f4d9e9`](https://github.com/chenxin-yan/crust/commit/4f4d9e9eb44a7f43577bfd883ae7959dd112ac64), [`80a8c62`](https://github.com/chenxin-yan/crust/commit/80a8c62389994bd5368c96464e4f7d7b74ef222a), [`8bf19e2`](https://github.com/chenxin-yan/crust/commit/8bf19e2627ccf49a74792ae84d363718ebc04b9f), [`0cdd29f`](https://github.com/chenxin-yan/crust/commit/0cdd29fb72ff71e67348f5d7e8cae75753cfaed5), [`324fb81`](https://github.com/chenxin-yan/crust/commit/324fb814c9ee55d3824e520f719e80de010fd83e), [`cc3048c`](https://github.com/chenxin-yan/crust/commit/cc3048cb281e4f6cf556e81ed7358d7e2fb0e52c), [`484e055`](https://github.com/chenxin-yan/crust/commit/484e0552aeadbaa4103bc61553f1183ee25b212c), [`2821b47`](https://github.com/chenxin-yan/crust/commit/2821b479175e77e513330ac5100b50ac159573a7), [`6e4e59b`](https://github.com/chenxin-yan/crust/commit/6e4e59bfa71d72daf39ceebc752e27d29b0449af), [`014d5aa`](https://github.com/chenxin-yan/crust/commit/014d5aa41499d1a0cc69f83589a0ff7a0f0432c7), [`46ab354`](https://github.com/chenxin-yan/crust/commit/46ab3549974b98b36329471cf212e3171e8fdf5e), [`da6dace`](https://github.com/chenxin-yan/crust/commit/da6dacef13b95abcbe5472ebaf1de441cddb0003), [`0a2c6b1`](https://github.com/chenxin-yan/crust/commit/0a2c6b198b07b693789f10a4c0532f27b94a6a9d), [`8544498`](https://github.com/chenxin-yan/crust/commit/854449869f795f00505952dc04d653f2e7f6f923), [`d5a9522`](https://github.com/chenxin-yan/crust/commit/d5a9522f11836b7c6beac79901f87f6d74d608a2), [`4208178`](https://github.com/chenxin-yan/crust/commit/420817832f065c875e836b86deac832f84d86828), [`7e2da48`](https://github.com/chenxin-yan/crust/commit/7e2da482af5a21d27a2d32839a051cc6e0c36974), [`e974d05`](https://github.com/chenxin-yan/crust/commit/e974d05834785604ed16551613baec9e7a961c4a), [`8876005`](https://github.com/chenxin-yan/crust/commit/887600526c5a01229f00c26cd81ba86bf1305001), [`9592652`](https://github.com/chenxin-yan/crust/commit/95926524d877ebc6d20307095408bac2f5fa95d4), [`0ab1ca1`](https://github.com/chenxin-yan/crust/commit/0ab1ca1e69caa38a872a2cf36266b200664d5228), [`2209085`](https://github.com/chenxin-yan/crust/commit/22090852b5d212756be2ed9d1a2411dbb688f912), [`8ff9c6a`](https://github.com/chenxin-yan/crust/commit/8ff9c6abeaf3b89adb90f72c533d98d5c13ccce9), [`a074f45`](https://github.com/chenxin-yan/crust/commit/a074f454a28611f0a0a1f3d0bab8df50b235960d), [`48823e8`](https://github.com/chenxin-yan/crust/commit/48823e82c50f583b990b99f49f5441bcf0280723), [`9a0d85c`](https://github.com/chenxin-yan/crust/commit/9a0d85c70560a394781f976949a517cba6515bcb), [`09a6808`](https://github.com/chenxin-yan/crust/commit/09a68080e8809b507dbcd0c581bd9942b186f44b), [`02993c7`](https://github.com/chenxin-yan/crust/commit/02993c71a43cafa1cbbd9853bf00e991efccb1cb), [`3273ceb`](https://github.com/chenxin-yan/crust/commit/3273ceb045554c446ac7da4937885700bf349d17), [`97e8def`](https://github.com/chenxin-yan/crust/commit/97e8def311a44507f4c06f16843f840bfa587d12), [`d863ca6`](https://github.com/chenxin-yan/crust/commit/d863ca674800fe6a1595187378129c2bef86a9f6), [`75555f3`](https://github.com/chenxin-yan/crust/commit/75555f37d8624114c02cf8af3cace0e6826aef02), [`76c59f8`](https://github.com/chenxin-yan/crust/commit/76c59f8df5e91ae09e96cd1e6fe8f85d22ecb6d7), [`de79812`](https://github.com/chenxin-yan/crust/commit/de798128f888f9525fd7b58adce9366f4c8f9610), [`5530b8f`](https://github.com/chenxin-yan/crust/commit/5530b8f67b329928696a4102efc73e9a3f6153cf), [`3f6a973`](https://github.com/chenxin-yan/crust/commit/3f6a973e7765856a36444c7a14e96b96a6faee14), [`25b631d`](https://github.com/chenxin-yan/crust/commit/25b631d0236c7b3c99eb69d19fb52c24a2f65043), [`516bb0a`](https://github.com/chenxin-yan/crust/commit/516bb0a6bff1aa10c31080b799ef76c54ec12331), [`34df0c6`](https://github.com/chenxin-yan/crust/commit/34df0c604910ceab083a7e88910cc510da4a5c5a), [`83d1670`](https://github.com/chenxin-yan/crust/commit/83d16708c0e107f264f3b7089228c562d74abfd3), [`a411ccb`](https://github.com/chenxin-yan/crust/commit/a411ccb1b09eb05dd372757549631f429587981f), [`6fdb8a6`](https://github.com/chenxin-yan/crust/commit/6fdb8a642b79a176d60d9a3d4be3431493201052), [`27f5832`](https://github.com/chenxin-yan/crust/commit/27f583260be2ad90544dd85d5653f7ab23255cff), [`ce12aed`](https://github.com/chenxin-yan/crust/commit/ce12aed7a34275c49b54340d1995378afedfa2a6), [`1880c41`](https://github.com/chenxin-yan/crust/commit/1880c4108324d215baca5528a39ac779ec99329d), [`643beb2`](https://github.com/chenxin-yan/crust/commit/643beb264f5b206177110dd947b258f47cc68073), [`3f0db61`](https://github.com/chenxin-yan/crust/commit/3f0db6189a1e33d3c5e9dbee44624feadc8a7cb0), [`aad9c15`](https://github.com/chenxin-yan/crust/commit/aad9c156dd89b3283e73cb420aac724d2f3598eb), [`708e181`](https://github.com/chenxin-yan/crust/commit/708e181f0de97b81b77d64261f754e2649af1761), [`4e2c3d7`](https://github.com/chenxin-yan/crust/commit/4e2c3d73577561d447e0ef58f7fc521b8a6fa3fa), [`1880c41`](https://github.com/chenxin-yan/crust/commit/1880c4108324d215baca5528a39ac779ec99329d), [`4a4386d`](https://github.com/chenxin-yan/crust/commit/4a4386d64fdef5440e77cebd8b9ac85e7a1d7350), [`4208178`](https://github.com/chenxin-yan/crust/commit/420817832f065c875e836b86deac832f84d86828), [`0cf0914`](https://github.com/chenxin-yan/crust/commit/0cf091408ad9e1251b6e8f42712b20299e591309), [`71cd6dd`](https://github.com/chenxin-yan/crust/commit/71cd6dd8b0e5af788e11ccd68616b3c7b1c693ba), [`d64f307`](https://github.com/chenxin-yan/crust/commit/d64f30727fd3d28dcb26b7edeb6aed929a3efe19), [`e802ec7`](https://github.com/chenxin-yan/crust/commit/e802ec7c09c6635d77716e3c1c545faa99fe7759), [`7811b12`](https://github.com/chenxin-yan/crust/commit/7811b12f73827e1d47a1574c4b88736eb82632b0), [`3a6dbb1`](https://github.com/chenxin-yan/crust/commit/3a6dbb1702cff684c17054cd476ddef0b5d56f99), [`a411ccb`](https://github.com/chenxin-yan/crust/commit/a411ccb1b09eb05dd372757549631f429587981f), [`0cdd29f`](https://github.com/chenxin-yan/crust/commit/0cdd29fb72ff71e67348f5d7e8cae75753cfaed5)]:
  - @crustjs/utils@0.3.0
  - @crustjs/core@0.6.0

## 0.1.4

### Patch Changes

- [#494](https://github.com/chenxin-yan/crust/pull/494) [`f88cb79`](https://github.com/chenxin-yan/crust/commit/f88cb7961993b0db60fe2376bd33ae1d8e34837d) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Require `@modelcontextprotocol/sdk` ^1.32.1.

## 0.1.3

### Patch Changes

- [#483](https://github.com/chenxin-yan/crust/pull/483) [`e7db3a0`](https://github.com/chenxin-yan/crust/commit/e7db3a0dec77bd5bff375275daa3c83e5a350444) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Tool input schemas now omit defaults containing `Infinity`, `-Infinity`, or `NaN` instead of advertising them as `null`.

## 0.1.2

### Patch Changes

- [`3b9245a`](https://github.com/chenxin-yan/crust/commit/3b9245a765fd48ef0625c22d1991b7cd6a91dc45) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Update MCP SDK and the supported Effect RC and OpenTUI dependency versions.

- [#469](https://github.com/chenxin-yan/crust/pull/469) [`1984299`](https://github.com/chenxin-yan/crust/commit/1984299962d29641ed1b9741f1ed252a1b3f8e1b) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Raise the minimum supported Node.js version to 24. Remove the Node 22 disposal-stack fallback and use native AsyncDisposableStack on all supported runtimes. Update generated Node projects to require Node 24 and use @types/node 24.

## 0.1.1

### Patch Changes

- [#453](https://github.com/chenxin-yan/crust/pull/453) [`801b72c`](https://github.com/chenxin-yan/crust/commit/801b72cac514f4715e477fea187d07a39cc3fc44) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Fall back to captured stdout instead of returning lossy structuredContent for completed results containing -0, array holes, named or symbol array keys, Array subclasses, or non-enumerable object keys. Result getters are now read exactly once into a detached copy, so a getter that changes between reads can no longer produce structured content that differs from what was validated. New own keys or array-length changes detected during an object's capture also fall back to stdout.
- Updated dependencies [[`bc3cbb2`](https://github.com/chenxin-yan/crust/commit/bc3cbb250974fcdba4ce2f50ee4b6b90a1f16c30), [`c4f44d6`](https://github.com/chenxin-yan/crust/commit/c4f44d6f9e3dd206154d0b18a84fb75464dc2dfe), [`0b835c2`](https://github.com/chenxin-yan/crust/commit/0b835c20b9bcf09e9dea7f179eeecd43a9c50763), [`eb9928d`](https://github.com/chenxin-yan/crust/commit/eb9928d60edc3033652ad55a3a019e790dafdf06), [`4977f33`](https://github.com/chenxin-yan/crust/commit/4977f33e87a928d968202af40f9729e390b7df93)]:
  - @crustjs/core@0.5.0

## 0.1.0

### Minor Changes

- [#439](https://github.com/chenxin-yan/crust/pull/439) [`852d4e2`](https://github.com/chenxin-yan/crust/commit/852d4e20c43edf8b5072673e917daeb32cc8bfca) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Add `@crustjs/mcp`: serve a Crust CLI as MCP tools over stdio. `mcpExtension({ app })` contributes `mcp` (stdio server whose tools are the visible, action-bearing commands, called through typed `run()`) and `mcp config --client claude|cursor|vscode` (client configuration snippet with the launch identity of the running process). `createMcpServer(app)`, `serveStdio(server)`, and the pure `toolsFromSnapshot(snapshot)` JSON Schema manifest are exported for headless use.

### Patch Changes

- [#439](https://github.com/chenxin-yan/crust/pull/439) [`852d4e2`](https://github.com/chenxin-yan/crust/commit/852d4e20c43edf8b5072673e917daeb32cc8bfca) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Omit unserializable tool defaults and preserve captured stdout when action-result inspection or serialization throws. Detach serialized metadata and results before passing them to the MCP transport.

- [#439](https://github.com/chenxin-yan/crust/pull/439) [`852d4e2`](https://github.com/chenxin-yan/crust/commit/852d4e20c43edf8b5072673e917daeb32cc8bfca) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Forward MCP request cancellation to command invocations and preserve source runtime arguments in generated client configurations. Add an explicit launch override for custom runtime setup.
- Updated dependencies [[`0e1799b`](https://github.com/chenxin-yan/crust/commit/0e1799bb99cfcc73fa24bf288068600fc01dc7bb), [`0e1799b`](https://github.com/chenxin-yan/crust/commit/0e1799bb99cfcc73fa24bf288068600fc01dc7bb)]:
  - @crustjs/core@0.4.0
