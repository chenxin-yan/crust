# @crustjs/crust

## 0.17.0

### Patch Changes

- [#1134](https://github.com/chenxin-yan/crust/pull/1134) [`301e174`](https://github.com/chenxin-yan/crust/commit/301e174774853bbe5138d3482212455ae58d605e) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Fix missing internal exception reports when running `crust` with Bun. Recognize failures in more CLI helpers on Node.js and Bun without sending error messages, file paths or raw stacks.

- [#1131](https://github.com/chenxin-yan/crust/pull/1131) [`7cf3648`](https://github.com/chenxin-yan/crust/commit/7cf3648de13e7eae2f50fa0c3b691653d54aa1ff) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Count monthly activity only for `crust` outside CI and include the first reported CLI version that month. `create-crust` reports successful project creation only.
- Updated dependencies [[`f8cb327`](https://github.com/chenxin-yan/crust/commit/f8cb3275afa99ea4f60ca0beaf5f2d1a78ca2180), [`a191c19`](https://github.com/chenxin-yan/crust/commit/a191c192939b19445f5f4735690bb0d4e0039d1b), [`3021c51`](https://github.com/chenxin-yan/crust/commit/3021c51a09f43d1d7af70bea198353601168a3f3), [`7adf929`](https://github.com/chenxin-yan/crust/commit/7adf92954dd6e29b7b7a3176e01a4809d6e49d45), [`5fa0d55`](https://github.com/chenxin-yan/crust/commit/5fa0d550e6a271d81c94757f6b4812f5adcb071f), [`71e88c6`](https://github.com/chenxin-yan/crust/commit/71e88c6fe18bf2798983b46dfc34fe6494931674), [`19cb12b`](https://github.com/chenxin-yan/crust/commit/19cb12b3a00015c98d793d414fc4dca95a1c9b2d), [`e97bf59`](https://github.com/chenxin-yan/crust/commit/e97bf59e7baff614146c98214258a27dd27fb6fd)]:
  - crustjs@0.17.0
  - @crustjs/utils@0.7.0
  - @crustjs/store@0.8.4

## 0.16.0

### Minor Changes

- [#1097](https://github.com/chenxin-yan/crust/pull/1097) [`6c716d5`](https://github.com/chenxin-yan/crust/commit/6c716d5619412f5fa4a5ba6d4cc677fc9ec44527) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Set `"codeCache": true` under `crust` in `package.json` to speed up repeated launches of a Bun runtime package. **Earlier releases ignored this setting on Bun.** If you already set it to `true`, your next build can include `bin/_<command>.cjs` beside the launcher. Omit it or set it to `false` to keep the plain bundle. Node.js packages still enable caching by default.
  
  The second eligible launch writes the cache and can take several times as long. Leave caching off for short-lived installations or if the CLI imports sensitive modules: Bun can store their source, including a user's configuration file. Users can bypass the cache with `NODE_DISABLE_COMPILE_CACHE=1`. Explicit `--bytecode` takes precedence.

### Patch Changes

- [#1096](https://github.com/chenxin-yan/crust/pull/1096) [`c31b73d`](https://github.com/chenxin-yan/crust/commit/c31b73d6760d6d834aa4776571cddcfa253af4e6) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - A Bun package built with `--bytecode` ships its bundle once instead of twice. A Bun version that cannot use the bytecode runs that bundle from source. Bundles that import built-ins statically, such as `node:fs`, now get bytecode too.

- [#1095](https://github.com/chenxin-yan/crust/pull/1095) [`8efcb1b`](https://github.com/chenxin-yan/crust/commit/8efcb1b94439f740e724266d506d8a613d27574d) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Node.js packages now keep their code cache when the bundle uses `eval` or `Function`, as bundles with Zod or TypeScript do. A bundle that calls `eval` directly, or visibly passes an `import()` to either, stays plain. If an `import()` still runs in generated code, Node.js prints its experimental loader warning; set `crust.codeCache` to `false` to avoid it.
- Updated dependencies [[`e890056`](https://github.com/chenxin-yan/crust/commit/e89005611741ce0603339adc7ae472f38c0d8271), [`72aa557`](https://github.com/chenxin-yan/crust/commit/72aa557aae50b559b27fe30384a4800e228f5769), [`7b1657b`](https://github.com/chenxin-yan/crust/commit/7b1657bbd542065aba775664dcf38cce2caaed54), [`9ba47b3`](https://github.com/chenxin-yan/crust/commit/9ba47b3de3efc43a412ee63a52514e4da49b629e)]:
  - crustjs@0.16.0
  - @crustjs/format@0.1.2
  - @crustjs/utils@0.6.1

## 0.15.1

### Patch Changes

- [#1078](https://github.com/chenxin-yan/crust/pull/1078) [`3532434`](https://github.com/chenxin-yan/crust/commit/3532434d4da078dd1ab6b32f21f3c65b356dcf61) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `crust build`, `combine` and `publish` now send [anonymous telemetry](https://crustjs.com/docs/modules/crust#telemetry) by default from the first run, including CI, pipelines and JSON mode. Set `CRUST_TELEMETRY=0` or `DO_NOT_TRACK=1` before running, or use `crust telemetry disable` to opt out of both `crust` and `create-crust`. The first interactive run outside CI shows a notice.
  
  Reports include the host platform and runtime, command outcome, timings, build settings, output size, publish mode and failure stage. Unexpected Crust faults can include a diagnostic code, error type and location in Crust, but not error messages, paths, source text or stack traces. Outside CI, both tools share a monthly activity count without sending an installation ID. CLIs you build with Crust do not send this telemetry.

## 0.15.0

### Minor Changes

- [#1040](https://github.com/chenxin-yan/crust/pull/1040) [`a49c520`](https://github.com/chenxin-yan/crust/commit/a49c520f925a0f5a62d0f193ee786b4983ceb94b) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Use `defineCommand(name, metadata?)` for both the CLI root and reusable commands. Replace `new Crust(...)` with `defineCommand(...)` and `.command("list", c => c.action(list))` with `.add(defineCommand("list").action(list))`. Use one nonblank token without a leading hyphen for every command name, including the root. Chain methods directly instead of passing a recipe. Use terminal `.defer(c => ...)` only for expensive declarations; copies made with `.as()` share the successful expansion.
  
  `.provide()` supplies a Context to the whole subtree, regardless of registration order. Declare reads with `.use()` on each consuming command, including root actions and Effect handlers. Only consumers parse Context flags. A local provider overrides an ancestor, and explicit providers override Extension defaults. Duplicate providers at the same tier and scope are rejected. Missing dependencies are checked on the assembled command.

### Patch Changes

- Updated dependencies [[`0216892`](https://github.com/chenxin-yan/crust/commit/021689221c246f6a1487efefddd34f7229e0591f), [`833149f`](https://github.com/chenxin-yan/crust/commit/833149f2906b66d5bdfbab9fce285c46e683e97d), [`28b7764`](https://github.com/chenxin-yan/crust/commit/28b7764eb369e19c0c159d0da10cc56852f286db), [`09b450a`](https://github.com/chenxin-yan/crust/commit/09b450a6a7c96b2c5a08aebc275109397f71dde2), [`4a48bd2`](https://github.com/chenxin-yan/crust/commit/4a48bd2642d6b717128473c1c028605bdf34b8b9), [`28b7764`](https://github.com/chenxin-yan/crust/commit/28b7764eb369e19c0c159d0da10cc56852f286db), [`56a617d`](https://github.com/chenxin-yan/crust/commit/56a617d7ff937e8e6da4db79cfe87b3b6fd373c2), [`b32ed58`](https://github.com/chenxin-yan/crust/commit/b32ed582d1fb01b3beee0da1e6fe8754b96f2255), [`95678b1`](https://github.com/chenxin-yan/crust/commit/95678b11b2c977267c27ce51067f855ef09ff792), [`1685e52`](https://github.com/chenxin-yan/crust/commit/1685e5231cfd97f098e1ce4cfc82930628373898), [`b463401`](https://github.com/chenxin-yan/crust/commit/b463401148592a94b3b73607638a3e40096ec1d8), [`e820984`](https://github.com/chenxin-yan/crust/commit/e820984a70e2a746c16cf0881c30b1cba195877e), [`8f23c3c`](https://github.com/chenxin-yan/crust/commit/8f23c3c24c4926e18a76bf3dc75156079d8e9e9b), [`6f227d9`](https://github.com/chenxin-yan/crust/commit/6f227d9c635074532417af68c02b983d0ae7fd75), [`7ac928b`](https://github.com/chenxin-yan/crust/commit/7ac928bb4ac014e98c4e6dd18435f8c1263366cf), [`a49c520`](https://github.com/chenxin-yan/crust/commit/a49c520f925a0f5a62d0f193ee786b4983ceb94b)]:
  - crustjs@0.15.0
  - @crustjs/format@0.1.1
  - @crustjs/style@0.7.1

## 0.14.2

No changes in this release.

## 0.14.1

### Patch Changes

- [#1029](https://github.com/chenxin-yan/crust/pull/1029) [`ee6148c`](https://github.com/chenxin-yan/crust/commit/ee6148c0c95fa37684faea6b0e8c03f61cba5e68) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Omit `publishConfig.directory` and `publishConfig.linkDirectory` from staged manifests so pnpm can pack a CLI from `.crust/root` without looking for a second directory inside it.

## 0.14.0

### Minor Changes

- [#1021](https://github.com/chenxin-yan/crust/pull/1021) [`232f55e`](https://github.com/chenxin-yan/crust/commit/232f55ecdecccb2c9cf8180ba6935467151d26e0) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - **Breaking for Node.js binary builds:** The CLI now requires `tsdown` and `@tsdown/exe` 0.23.10. Update both dev dependencies together. New projects use TypeScript 7.1.2 or later in the 7.x series and pin both build packages when targeting Node.js binaries.

### Patch Changes

- Updated dependencies [[`232f55e`](https://github.com/chenxin-yan/crust/commit/232f55ecdecccb2c9cf8180ba6935467151d26e0)]:
  - crustjs@0.14.0

## 0.13.0

### Minor Changes

- [#501](https://github.com/chenxin-yan/crust/pull/501) [`209fae8`](https://github.com/chenxin-yan/crust/commit/209fae8820b0a46ed4e3b9532ae9e8631e317062) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - **Breaking:** Standalone binaries built with Bun 1.5+ now trim the embedded Bun CLI tools by default. Use `--no-trim` or set `crust.trim` to `false` to keep them. Bun 1.4 builds, Node.js builds and runtime packages keep their defaults.
  
  Opt into host-only machine code with `--aot` instead of bytecode. With AOT, trimming also removes unused APIs. Bun considers both features experimental. Binaries that rely on `BUN_BE_BUN=1` should use `--no-aot --no-trim`.

- [#1003](https://github.com/chenxin-yan/crust/pull/1003) [`5b70dbb`](https://github.com/chenxin-yan/crust/commit/5b70dbb3442572e1875c1a56944c64ba07bfb33e) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Use `crust combine <stages...>` to assemble a Bun or Node.js binary release from separate runners before `crust publish`. The command validates the configured target set, rebuilds the launchers and replaces `.crust/` only after validation succeeds.

- [#1007](https://github.com/chenxin-yan/crust/pull/1007) [`6846b9c`](https://github.com/chenxin-yan/crust/commit/6846b9c43d4f445642ca75779f284f31181fad63) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Use `crust build --target host` or `build({ targets: ["host"] })` to build a standalone executable for the current machine without changing the release platforms in `crust.targets`. If a stage is incomplete and `crust.aot` is enabled, `crust publish` now explains how to combine builds from matching hosts.

- [#1006](https://github.com/chenxin-yan/crust/pull/1006) [`352e20c`](https://github.com/chenxin-yan/crust/commit/352e20c0c6d80368dc31d63dc03ae5b709eefa43) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - **Breaking:** `@crustjs/cli` now ships as a single Node.js 24+ package instead of installing a platform binary with an embedded Bun compiler. Install Bun 1.4+ on `PATH` on developer machines and CI runners that call `crust build` or `build()`, including for Node.js targets. AOT and trimming require Bun 1.5+.
  
  The CLI no longer preloads `.env`. Export registry settings before publishing and use `crust publish --dry-run` to preview. Pass `--env-file .env` explicitly if you rely on it alongside other build env files.
  
  `crust combine` and `crust publish` do not require Bun. This change does not affect the runtime requirements of the applications you build.

### Patch Changes

- Updated dependencies []:
  - crustjs@0.13.0

## 0.12.0

### Patch Changes

- Updated dependencies [[`4e42a95`](https://github.com/chenxin-yan/crust/commit/4e42a95fb302559f98c24dd68d3b82c8f1166ce7), [`7a3d218`](https://github.com/chenxin-yan/crust/commit/7a3d2183d81fdd99b690046fe2165c37073fe4e4), [`3a5f0cc`](https://github.com/chenxin-yan/crust/commit/3a5f0cc3a79b3e1d7bc08227c67d5f7c4988ad28), [`c992082`](https://github.com/chenxin-yan/crust/commit/c9920823b7521a88313de27a8cb5409c9ba98085), [`faded4a`](https://github.com/chenxin-yan/crust/commit/faded4a5373b86fbbe8a5e4c7ff9681d50987698), [`642f0d4`](https://github.com/chenxin-yan/crust/commit/642f0d4f04de799f570afcead3802bff1f43365d), [`87256b3`](https://github.com/chenxin-yan/crust/commit/87256b390e23d1b17d0e38e2cfd616e9fe6584d3), [`400b8a1`](https://github.com/chenxin-yan/crust/commit/400b8a1518c4b8a943ba0455c4ca08813eefa43b), [`75ba153`](https://github.com/chenxin-yan/crust/commit/75ba153c03f9409937996ff2093a974c06e88b00)]:
  - crustjs@0.12.0
  - @crustjs/utils@0.6.0

## 0.11.0

### Patch Changes

- Updated dependencies [[`71ac790`](https://github.com/chenxin-yan/crust/commit/71ac79022744e6385a43bd97acb93cd86ff227aa), [`047e70f`](https://github.com/chenxin-yan/crust/commit/047e70f90c2fe899fe530c0e944fce40f556155f), [`6d9b961`](https://github.com/chenxin-yan/crust/commit/6d9b9613caf93b40a84158c30720d54166275a6e)]:
  - crustjs@0.11.0

## 0.10.0

### Patch Changes

- Updated dependencies [[`c29c479`](https://github.com/chenxin-yan/crust/commit/c29c479b70dc5a0283f666f4e520e2f3232250d6), [`2b3a517`](https://github.com/chenxin-yan/crust/commit/2b3a517da6e1146a1fc0fed59b1346076b26b911)]:
  - crustjs@0.10.0

## 0.9.0

### Minor Changes

- [#949](https://github.com/chenxin-yan/crust/pull/949) [`0d7bb51`](https://github.com/chenxin-yan/crust/commit/0d7bb51a75bae394661f4816e22b287fb3c1092d) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - **Breaking:** Install `crustjs` for the framework and `@crustjs/cli` for the build tool. Import Core from `crustjs` and the first-party modules from its subpaths. Update module augmentations and the Effect and MCP integrations together. The `crust` executable and `npm create crust` stay the same.

### Patch Changes

- [#947](https://github.com/chenxin-yan/crust/pull/947) [`e45893e`](https://github.com/chenxin-yan/crust/commit/e45893efc43ca98791e0dd9a4d93b6f7ba26f67b) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - **Breaking for Style users:** install `@crustjs/format` and move imports of `stringWidth`, `padStart`, `padEnd`, `center`, and `table` there. Replace `table(headers, rows, options)` with `table(rows, { columns })`. Use scalar keys or `{ header, value: (row) => cell, align? }` columns and set `border: true` to keep pipe borders. Crust's terminal consumers now depend directly on Format for layout.

- [#940](https://github.com/chenxin-yan/crust/pull/940) [`6a477a0`](https://github.com/chenxin-yan/crust/commit/6a477a0fbfa231709c57cc4c0fe5a563c4049f59) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - - Core checks every branch of a typed run input for unknown keys. A failed injected stdin close now reports a cleanup error and turns success into exit code 1.
  - With `--json` and `.output()`, fallback text on stderr is limited to 64 KiB of complete writes, with a truncation notice.
  - Bash completion recognizes bundled switches ending in a value-taking short. OpenAPI pagination stops on a repeated URL, method and request init, even across intervening pages.
  - Node binary builds recover interrupted extractions one at a time, retain the lock if cleanup fails, and identify the file blocking interrupted recovery.
  - `fileLock()` and `lockedFile()` no longer take locks by age. They recover only verifiably dead owners and fail with `LOCK` after 40 seconds. Stop all old writers before upgrading; old lock records cannot prove ownership.
  - Node terminal widths use Unicode East Asian Width instead of approximate block ranges. Bun bundles use the native width function and omit the JavaScript fallback.
  - Testing helpers reject unrelated captures during an environment or working-directory override. Awaiting captures inside `withEnv()` still works.
- Updated dependencies [[`0d7bb51`](https://github.com/chenxin-yan/crust/commit/0d7bb51a75bae394661f4816e22b287fb3c1092d), [`da237d0`](https://github.com/chenxin-yan/crust/commit/da237d058ce62bb1aa81f23b331ccaffbdb342b4), [`e45893e`](https://github.com/chenxin-yan/crust/commit/e45893efc43ca98791e0dd9a4d93b6f7ba26f67b), [`e488b6a`](https://github.com/chenxin-yan/crust/commit/e488b6ae632bfd5a986847ce6afe067f2a258bf3), [`6a477a0`](https://github.com/chenxin-yan/crust/commit/6a477a0fbfa231709c57cc4c0fe5a563c4049f59), [`3f05160`](https://github.com/chenxin-yan/crust/commit/3f051602640dfd93066cd7e758b1c483035666ad), [`e45893e`](https://github.com/chenxin-yan/crust/commit/e45893efc43ca98791e0dd9a4d93b6f7ba26f67b)]:
  - crustjs@0.9.0
  - @crustjs/style@0.7.0
  - @crustjs/format@0.1.0

## 0.8.1

### Patch Changes

- [#920](https://github.com/chenxin-yan/crust/pull/920) [`6858c6e`](https://github.com/chenxin-yan/crust/commit/6858c6e7dcf368b19314143520f8eaa5c2f0f7ee) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Node.js runtime packages now scan the shared code cache for files older than 30 days at most once per UTC day, rather than on every cache write. This speeds up writes when many CLIs share the cache directory.

- [#921](https://github.com/chenxin-yan/crust/pull/921) [`d2dbf36`](https://github.com/chenxin-yan/crust/commit/d2dbf361c6caa0bf912c1dcbdeab9016aaadfd48) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `crust build` no longer rewrites statically imported command modules to load on first use. Their top-level code now runs at startup, as it does from source. Remove `crust.lazy` from `package.json` and move expensive action-only imports into the action with `await import()`. Command recipes still run on demand. The build tree shows snapshot sources instead of predicted load times.

- [#926](https://github.com/chenxin-yan/crust/pull/926) [`3be1d88`](https://github.com/chenxin-yan/crust/commit/3be1d88942060ed8a7accd0892a2cb1d9a9c175f) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `crust build` now shows file counts under `Generated` for each command instead of on the `Snapshot` line. Extensions that wrote no files stay in the build report but no longer appear in the summary.

- [#906](https://github.com/chenxin-yan/crust/pull/906) [`f8c8bef`](https://github.com/chenxin-yan/crust/commit/f8c8bef6c02beb1f6c21b68404cd6c429a98eee7) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Use the Node.js code cache for bundles with dynamic `import()` calls. Skip parsing bundles that need no launcher rewrites or checks for generated code. The launcher resolves dynamic imports relative to the installed command, including import attributes. Bundles referencing `eval` or capturing `Function` keep the plain module. Node handles imports in indirectly generated code.

- [#924](https://github.com/chenxin-yan/crust/pull/924) [`690ac46`](https://github.com/chenxin-yan/crust/commit/690ac46744d5f29e003645e00451faac40a19194) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Validated Bun runtime packages without bundler plugins reuse the completion scripts they already ship. Keep the app selected at build time stable at launch. Missing scripts and other targets render live. Live value callbacks still run on demand. Upgrade Core alongside completion: the new `builtEntryName(context)` helper in `@crustjs/core/tooling` identifies the app whose build hooks ran. `__CRUST_ENTRY__` is reserved for the build.
- Updated dependencies [[`f14d772`](https://github.com/chenxin-yan/crust/commit/f14d772d62bb0b79dd6878d2e05b593d366e0b67), [`2e631ba`](https://github.com/chenxin-yan/crust/commit/2e631babd022648f2415be9f18ab67fdcd036d7d), [`f1a5b87`](https://github.com/chenxin-yan/crust/commit/f1a5b87ad1ea56f6a0124c0fdaef65678e551357), [`99c2286`](https://github.com/chenxin-yan/crust/commit/99c2286f72fdb5d8b44c45d1b6e8cb419cf46eb2), [`6fda98b`](https://github.com/chenxin-yan/crust/commit/6fda98b4046d0954e06bc5b9caab3d2aef05b932), [`690ac46`](https://github.com/chenxin-yan/crust/commit/690ac46744d5f29e003645e00451faac40a19194), [`7b2f4f4`](https://github.com/chenxin-yan/crust/commit/7b2f4f466af97401c0bc89744635e456d348b15f), [`86ef5b8`](https://github.com/chenxin-yan/crust/commit/86ef5b839023bb9d2116bef50eddfc8856525bb4), [`0e2dd7f`](https://github.com/chenxin-yan/crust/commit/0e2dd7f7825e7836c1503d59c985ed17078bbc91)]:
  - @crustjs/extensions@0.8.1
  - @crustjs/completion@0.8.1
  - @crustjs/man@0.8.1
  - @crustjs/skills@0.8.1
  - @crustjs/utils@0.5.1
  - @crustjs/style@0.6.1

## 0.8.0

### Minor Changes

- [#803](https://github.com/chenxin-yan/crust/pull/803) [`829fd90`](https://github.com/chenxin-yan/crust/commit/829fd90e8af04507b61442d2bc8ddc67ba37d1de) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `crust build --bytecode` now works for Bun runtime packages, where it stays off by default. Each command ships a launcher that runs a bytecode build on the Bun that built the package and the plain bundle on any other Bun. In a 30-command benchmark CLI, a run on that Bun executed about 60% fewer instructions at start-up, and the package grew by about 0.4 MB. When a bundle cannot run from bytecode, the build ships the plain bundle and its `Bytecode:` line says why.

- [#804](https://github.com/chenxin-yan/crust/pull/804) [`384951a`](https://github.com/chenxin-yan/crust/commit/384951aa2242c319c5a94e8632522009602ef3c0) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `crust build` now marks the code it bundles by defining `__CRUST_BUILT__` as `true`, instead of `process.env.CRUST_INTERNAL_BUILD` as `"1"`. If you bundle a Crust CLI with a bundler of your own, define `__CRUST_BUILT__` as `true` to leave the definition checks and build hooks out of it.

- [#812](https://github.com/chenxin-yan/crust/pull/812) [`abc6b07`](https://github.com/chenxin-yan/crust/commit/abc6b07629d2eda6631b794a3806847b1ed7c815) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Add build-time constants to `crust build`: `--define KEY=VALUE` (repeatable), `package.json` `crust.define`, and the `define` option of `build()`.
  
  - Each key is an expression to replace, such as `process.env.APP_RELEASE`. Its constant replaces it in every bundle and binary, and in the entry while its Command Snapshot is prepared, so generated skills and man pages agree with what the built CLI reports. No environment variable changes a replaced read when the CLI runs; a `crust.external` package is not bundled and keeps its own reads.
  - The flag's value is always a string. `crust.define` and the `define` option also take numbers, booleans, and `null` for a key that is not a `process.env.NAME`; the flag and the option override `crust.define` per key.
  - `process.env.PUBLIC_*` keys are rejected, because a set `PUBLIC_*` variable is embedded ahead of a constant of the same name; `process.env.CRUST_INTERNAL_*` keys and `__CRUST_BUILT__` are reserved.

- [#828](https://github.com/chenxin-yan/crust/pull/828) [`81f1c9c`](https://github.com/chenxin-yan/crust/commit/81f1c9c6a7f3b1d9e36803b650e54b765a9c51db) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `crust build` prints one line per step with what it took, and the command tree of each bin.
  
  ```text
  crust build  my-cli 1.4.0 · bun binary · 2 targets
  
  ✓ Type check   typescript 7.0.2 (tsc --noEmit)                          134 ms
  ✓ Compiler     bun 1.4.4 (/usr/local/bin/bun) · bytecode                  8 ms
  ✓ Snapshot     my-cli · crust:man 11 files · crust:skills 13 files       65 ms
  ✓ Compile      linux-x64     .crust/linux-x64/bin/my-cli-bun-linux-x64  111.2 MB  300 ms
  ✓ Compile      darwin-arm64  .crust/darwin-arm64/bin/my-cli-bun-darwin-arm64  91.2 MB  495 ms
  
  Commands · my-cli
  ┌ ○ deploy       src/commands/deploy.ts
  ├ ● logs         src/commands/logs.ts
  ├ ○ db           src/commands/db.ts
  │ └ ○ migrate    src/commands/db/migrate.ts
  └ · skills       crust:skills
  
  ○ lazy (loaded on use)   ● eager (loaded at startup)   · not checked
  
  Kept eager
    src/commands/logs.ts  runs code as it loads (const started)
  
  ✓ Staged 3 packages in .crust/ (root, linux-x64, darwin-arm64) · 1.2 s
  ```
  
  - Every command is listed with the file that defines it and whether it loads on use or at startup. A command the build did not check is marked `·`: one an Extension adds, named with the Extension's id, or one whose file the build cannot place. Commands with the same name in different groups are told apart.
  - Which command modules load on use is decided once per bin and shown in its tree, not under the first target. A `Commands` line says what the check found when there is no tree: one reason keeps every module eager, or the CLI has no subcommands.
  - Outputs are shown by their path from the project, with their size and build time. A runtime package's line says `code cache on` or `bytecode on`, or that it is off and why.
  - Several reasons a command module stays eager are shorter, such as `runs code as it loads (const started)`; the build guide explains each rule.
  - **Breaking** for scripts that read this output: the `Runtime:`, `Artifact:`, `Type check:`, `Compiler:`, `Staging …`, `Kept eager:`, `Lazy commands:`, `Code cache:`, `Bytecode:` and `Manifest:` lines are gone. `build()` returns the same result, and `.crust/manifest.json` is where it was.

- [#869](https://github.com/chenxin-yan/crust/pull/869) [`002d741`](https://github.com/chenxin-yan/crust/commit/002d741f3927292b79eb7d92c0da99106d852235) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `@crustjs/crust/metadata` exports the compile target names (`BUN_TARGET_NAMES`, `NODE_TARGET_NAMES`), the tsdown versions a Node binary build needs (`NODE_BINARY_BACKEND`), and `isNewNpmPackageName()`, the package name check `crust build` applies. `@crustjs/testing` exports `./package.json`.

- [#799](https://github.com/chenxin-yan/crust/pull/799) [`df5bfb1`](https://github.com/chenxin-yan/crust/commit/df5bfb198ebeb3e69dabbce42dda7f7b989fdbd6) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Node.js runtime packages now start faster from the third run: each bundle that can run as a script runs from a small launcher with a V8 code cache kept in `crust-code-cache` under the user's cache directory, so a run skips compiling the code it runs. Any other bundle ships as before, and the build's `Code cache:` line says why. Set `"crust": { "codeCache": false }` to ship the plain bundle, or `NODE_DISABLE_COMPILE_CACHE` to run without the cache.

- [#856](https://github.com/chenxin-yan/crust/pull/856) [`b43638a`](https://github.com/chenxin-yan/crust/commit/b43638ac67426ca147349e826c4fea299bd1a04f) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - **Breaking:** `crust build` and `crust publish` require package.json `name` to be a name npm accepts for a new package, such as `my-cli` or `@scope/my-cli`. A bare scope such as `"@acme"` used to stage platform packages named `@acme/undefined-linux-x64`, and a name such as `"../evil"` or one with uppercase letters was built and refused only by npm. Rename the package to a name npm accepts.

- [#830](https://github.com/chenxin-yan/crust/pull/830) [`e0a9fd1`](https://github.com/chenxin-yan/crust/commit/e0a9fd1797d1351f443359bdff3f75fb54d7af20) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - The `crust` and `create-crust` CLIs use more of Crust's own Extensions.
  
  - **`crust`:**
    - `crust build --json` prints the build result as one line of JSON on stdout, `{ "stageDir", "artifacts", "reports" }`, and sends progress to stderr. The `build` command now returns what `build()` resolves to.
    - `crust completion <shell>` prints a tab-completion script for bash, zsh, fish, or PowerShell.
    - `crust skills install` links a skill that teaches a coding agent the `crust` commands. The packages also ship man pages.
    - On a terminal, `crust publish` sends what `npm publish` prints to stderr, so stdout carries only the command's own lines and, with `--json`, nothing else.
  - **`create-crust`:**
    - A mistyped flag is answered with the closest one: `Unknown flag "--runtme". Did you mean "--runtime"?`
    - The closing `Next steps:` block comes from `nextSteps()`, so it is written to stderr and stdout ends with `Created <name>!`.

- [#801](https://github.com/chenxin-yan/crust/pull/801) [`4e4ce62`](https://github.com/chenxin-yan/crust/commit/4e4ce6266485e2a9a278f932961542c714527b67) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `crust build` now loads a command module (a file that only exports `defineCommand()` commands) when one of its commands runs, so other commands no longer load its dependencies at startup. Its top-level code, and that of the modules it imports, runs only then: a dependency that registers a global or a polyfill as it loads no longer does so for the other commands. The build prints each command with whether its module loads on use, and under `Kept eager` the reason for each command module it leaves as it was, or one line for all of them, such as when `crust.bunPlugins` is set. Set `"crust": { "lazy": false }` to turn it off; `--no-validate` also builds without it.

- [#833](https://github.com/chenxin-yan/crust/pull/833) [`545b6a1`](https://github.com/chenxin-yan/crust/commit/545b6a1b5a6b30e1beb3c2ae51636eb2bf5294f2) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - **Breaking:** `@crustjs/crust` no longer depends on `tsdown` and `@tsdown/exe`, which build Node.js binaries. `crust build` uses the project's own copies.
  
  - **Node.js binary projects:** add both to `devDependencies` at the exact versions the build asks for. Without them, or with other versions, the build stops before it replaces `.crust/` and prints the versions to install.
  - **Every other project:** installing `@crustjs/crust` no longer downloads tsdown and its native bundler, about 29 MB on Linux x64. It also installs with npm older than 11.6, which crashes on any package that depends on tsdown 0.23.8.
  - **`create-crust`:** a project created with `--runtime node --artifact binary` lists both packages in `devDependencies`.

### Patch Changes

- [#785](https://github.com/chenxin-yan/crust/pull/785) [`c39d1a2`](https://github.com/chenxin-yan/crust/commit/c39d1a289b6105dd052084e3982854df1958dd00) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Bun binary builds no longer copy `engines.bun` into the platform packages or a binary-only root package, since the executables embed Bun. A binary root package that publishes library `exports` without its own `engines.node` now declares the npm launcher's Node.js requirement (`>=24`).

- [#808](https://github.com/chenxin-yan/crust/pull/808) [`4d77b2d`](https://github.com/chenxin-yan/crust/commit/4d77b2d97595545886fe093766cc7c43feb8a160) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - A Node.js package's code cache and a Bun package's `--bytecode` build now stay on when the bundle still reads `import.meta` after bundling, such as a dependency's `import.meta?.env`, unless the parser that finds those reads (acorn) cannot parse the bundle: each read takes the launcher's `import.meta`, which has the plain bundle's values. In a 20-command app whose lazily loaded commands import `effect`, a light command ran about 56% fewer instructions on Node.js once its cache was written.

- [#856](https://github.com/chenxin-yan/crust/pull/856) [`b43638a`](https://github.com/chenxin-yan/crust/commit/b43638ac67426ca147349e826c4fea299bd1a04f) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `crust build` now rejects a package.json `bin` entry inside `.crust/`, written there or reached through a symlink. A successful build used to delete such an entry along with the previous stage, so the next build had no source to build.

- [#834](https://github.com/chenxin-yan/crust/pull/834) [`70c32ea`](https://github.com/chenxin-yan/crust/commit/70c32eaa51a9e6178b4d2261a02e5cfb596e4b1e) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Fixes to the command tree `crust build` prints:
  
  - A command module kept eager that only lazy modules import is marked `○` with `loads with its importer`: it stays out of startup, but loads whenever that module does, not only for its own command.
  - A project file whose name starts with two dots, such as `..config.ts`, is a project file again: it can load on use and is named in the tree. A file on another Windows drive is no longer taken for one.
  - A `Kept eager` line keeps the file and the reason apart for a path that holds `": "`.

- [#876](https://github.com/chenxin-yan/crust/pull/876) [`acb7e2c`](https://github.com/chenxin-yan/crust/commit/acb7e2c6aee236653964107a833368ffe66ced44) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - An unknown `crust` command now prints `Error: Unknown command "…"`, with its suggestion, and the help after it on stderr, not stdout.

- [#856](https://github.com/chenxin-yan/crust/pull/856) [`b43638a`](https://github.com/chenxin-yan/crust/commit/b43638ac67426ca147349e826c4fea299bd1a04f) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `crust build` now rejects a `crust.include` directory that reaches `.crust/` or the stage in `.crust.lock/` through a symlink. Such a link used to copy the previous build into the new root and every platform package, growing the release on each rebuild.

- [#880](https://github.com/chenxin-yan/crust/pull/880) [`46eed9d`](https://github.com/chenxin-yan/crust/commit/46eed9daf996873d0539f9875f38ce736a0ca323) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - The npm launcher of a binary CLI starts only the platform package of its own name and version: it reads each candidate's `package.json` and skips one that another version of the CLI installed. Besides the CLI's own `node_modules` and the folder beside it, it looks in each `node_modules` above, where npm puts the platform package when another version of the CLI holds the top-level place. It used to start the first binary it found, which could be another version's, and missed one hoisted higher. When none matches, "Missing platform package" names the `name@version` it needs. Rebuild to get the new launcher.

- [#796](https://github.com/chenxin-yan/crust/pull/796) [`8bce858`](https://github.com/chenxin-yan/crust/commit/8bce858ab2a8d1c8bb387e807085476ba6a33f7d) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `crust --help`, `crust --version` and other commands that do not build or publish start faster: `crust` now loads its build and publish code only when you run `crust build` or `crust publish`.

- [#827](https://github.com/chenxin-yan/crust/pull/827) [`a918385`](https://github.com/chenxin-yan/crust/commit/a918385c72c785e09ffa6031cd073c99ccdfe103) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `crust build` no longer fails when the run that imports command modules to decide which load on use (`crust.lazy`) ends before it reports, as when a module calls `process.exit()` unless the entry's set-up code ran first. Every command module is then bundled eagerly, and the build says so with the first line the process printed, when it printed one.

- [#836](https://github.com/chenxin-yan/crust/pull/836) [`df3c854`](https://github.com/chenxin-yan/crust/commit/df3c85476c54c6cce92a319b961687edd95f7c1f) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `crust build` loads more command modules on use, and says more precisely why it keeps one eager:
  
  - A signed literal, such as `const RETRIES = -1` or `priority: -1` in command metadata, no longer counts as code that runs as the module loads.
  - A metadata key set to `undefined`, such as `description: undefined`, no longer keeps its module eager with `its command metadata is not plain data`. Deeper in a key's value it still does.
  - `core.defineCommand()` on `import * as core from "@crustjs/core"` is a command definition like `defineCommand()`. Such a module stayed eager without a reason.
  - The build error for a static import that would load at start-up names a lazy command module by its file, not by an internal `crust-lazy-real:` path.
  - The check keeps its reports and import script in the system's temporary directory, so a build that is killed leaves fewer files in the project.

- [#856](https://github.com/chenxin-yan/crust/pull/856) [`b43638a`](https://github.com/chenxin-yan/crust/commit/b43638ac67426ca147349e826c4fea299bd1a04f) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `crust publish` now holds the `.crust.lock` that `crust build` takes, from reading the stage to its last npm call, so a build cannot replace `.crust/` between two uploads, and a publish refuses to start while a build runs. A publish therefore needs to write in the project directory, and says so when it cannot; `crust publish --dry-run` uploads nothing and takes no lock.

- [#880](https://github.com/chenxin-yan/crust/pull/880) [`46eed9d`](https://github.com/chenxin-yan/crust/commit/46eed9daf996873d0539f9875f38ce736a0ca323) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `crust publish` now refuses to publish while npm's own `dry-run` setting is on (`npm_config_dry_run=true`, or `dry-run=true` in an `.npmrc`). It reads the setting with `npm config get dry-run` before the first upload, once for the staged package directories it will upload and again in each of them that has its own `.npmrc`, and stops with "Nothing was published"; under that setting `npm publish` uploads nothing and exits 0, and `crust publish` used to report the packages as published. Unset the setting to publish, or run `crust publish --dry-run` to preview, which stays offline as before.

- [#856](https://github.com/chenxin-yan/crust/pull/856) [`b43638a`](https://github.com/chenxin-yan/crust/commit/b43638ac67426ca147349e826c4fea299bd1a04f) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `crust publish` now checks, before it contacts npm, that every command's `bin/<command>.js`, the files a runtime package's launcher runs from (such as its code cache or bytecode bundle), and every platform binary the launcher starts are regular files in their staged package. `manifest.json` now records those launcher files as `root.beside`. A stage missing one used to publish a version with no runnable command, which a rerun then skipped as already published. `crust publish` refuses a runtime package staged by an older version: run `crust build` again.

- [#856](https://github.com/chenxin-yan/crust/pull/856) [`b43638a`](https://github.com/chenxin-yan/crust/commit/b43638ac67426ca147349e826c4fea299bd1a04f) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `crust publish` now refuses a stage whose artifact kind differs from package.json `crust.artifact`, such as a runtime package staged with `--artifact package` for a project that ships binaries.

- [#835](https://github.com/chenxin-yan/crust/pull/835) [`bcb3ac7`](https://github.com/chenxin-yan/crust/commit/bcb3ac7e20a7c5bc45718832329dceff0b11ef46) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Update the bundled Node executable backend to `tsdown` and `@tsdown/exe` 0.23.8.

- [#875](https://github.com/chenxin-yan/crust/pull/875) [`1468903`](https://github.com/chenxin-yan/crust/commit/14689038fff58221108ac05666bfa093ac3e1492) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `@crustjs/crust` is about 34 kB smaller (7 kB gzip): `crust build` checks `engines` ranges and compiler versions with `verkit` instead of `semver`.

- [#886](https://github.com/chenxin-yan/crust/pull/886) [`833cb22`](https://github.com/chenxin-yan/crust/commit/833cb22c6c93fd5b5235c5b826ec23af71fbbafb) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `crust build`, `writeSkills()` and `installSkill()` stop with an error naming a path they check for links but cannot follow, although the filesystem finds it, such as an extended UNC path (`\\?\UNC\server\share\…`) on Windows. Spell such a path as `\\server\share\…` instead.

- [#785](https://github.com/chenxin-yan/crust/pull/785) [`c39d1a2`](https://github.com/chenxin-yan/crust/commit/c39d1a289b6105dd052084e3982854df1958dd00) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - A runtime package with `crust.external` now builds each command as one bundle file, so its modules run in the order they do from source: Bun's code splitting could run a module the entry shares with an `import()`ed module before the entry's own imports. The build fails, naming the module, the import and the fix, when a module reached only through `import()` or `require()` statically imports an external, or a module the target runtime lacks such as `bun:sqlite` in a Node package or `node:sea` in a Bun package (Bun's built-ins are those the building Bun loads as built-in, Node's those every Node.js 24 or later lists), that the statically imported modules do not import, because one file would load it at startup; load it with `await import("pkg")` where it is used. An import used only as a type does not count.

- [#785](https://github.com/chenxin-yan/crust/pull/785) [`c39d1a2`](https://github.com/chenxin-yan/crust/commit/c39d1a289b6105dd052084e3982854df1958dd00) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `crust build` for Node.js binaries bundles each command with Bun once and reuses that bundle for every target, instead of bundling it again per target. The executables are unchanged.

- [#785](https://github.com/chenxin-yan/crust/pull/785) [`c39d1a2`](https://github.com/chenxin-yan/crust/commit/c39d1a289b6105dd052084e3982854df1958dd00) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Two `crust build`s that download the same Node binary at once no longer embed a partly unpacked one: the second build now waits for the first. Before, such a binary built without error and crashed on start.
- Updated dependencies [[`0f39a63`](https://github.com/chenxin-yan/crust/commit/0f39a637928ca8cc761ece3259d377cb809da749), [`2c94b7a`](https://github.com/chenxin-yan/crust/commit/2c94b7a708f067fea0abadab381d05d681c501f6), [`6510d79`](https://github.com/chenxin-yan/crust/commit/6510d79676e9036ca220824cc85e4d17b977029e), [`bf196c7`](https://github.com/chenxin-yan/crust/commit/bf196c7effa2c5c0072a74dc25e0bf41f37a663f), [`eb30655`](https://github.com/chenxin-yan/crust/commit/eb30655dee9df991c9b34e6f9b40e5f7df748b69), [`6510d79`](https://github.com/chenxin-yan/crust/commit/6510d79676e9036ca220824cc85e4d17b977029e), [`6510d79`](https://github.com/chenxin-yan/crust/commit/6510d79676e9036ca220824cc85e4d17b977029e), [`2c94b7a`](https://github.com/chenxin-yan/crust/commit/2c94b7a708f067fea0abadab381d05d681c501f6), [`d4d601e`](https://github.com/chenxin-yan/crust/commit/d4d601e82e029e4bec3b49309d938c4e7f497674), [`384951a`](https://github.com/chenxin-yan/crust/commit/384951aa2242c319c5a94e8632522009602ef3c0), [`66ca27b`](https://github.com/chenxin-yan/crust/commit/66ca27b35a4635bc33af04ea3f178b8f1d7033c2), [`66ca27b`](https://github.com/chenxin-yan/crust/commit/66ca27b35a4635bc33af04ea3f178b8f1d7033c2), [`66ca27b`](https://github.com/chenxin-yan/crust/commit/66ca27b35a4635bc33af04ea3f178b8f1d7033c2), [`d4d601e`](https://github.com/chenxin-yan/crust/commit/d4d601e82e029e4bec3b49309d938c4e7f497674), [`d4d601e`](https://github.com/chenxin-yan/crust/commit/d4d601e82e029e4bec3b49309d938c4e7f497674), [`d4d601e`](https://github.com/chenxin-yan/crust/commit/d4d601e82e029e4bec3b49309d938c4e7f497674), [`dd3950b`](https://github.com/chenxin-yan/crust/commit/dd3950b218d38fd59bedb81f435d25ea90af99a5), [`d4d601e`](https://github.com/chenxin-yan/crust/commit/d4d601e82e029e4bec3b49309d938c4e7f497674), [`047fc12`](https://github.com/chenxin-yan/crust/commit/047fc123becf6f7f109291a6792065037adc4cf9), [`7396214`](https://github.com/chenxin-yan/crust/commit/7396214126d3fa7f5034f2da3d473d06e50d9a77), [`075231f`](https://github.com/chenxin-yan/crust/commit/075231ff6927040c4afa4dd418674e82e25edbc5), [`acb7e2c`](https://github.com/chenxin-yan/crust/commit/acb7e2c6aee236653964107a833368ffe66ced44), [`f98ca6b`](https://github.com/chenxin-yan/crust/commit/f98ca6b2299874d3ed8192f6756fd4390dfbc99c), [`d4d601e`](https://github.com/chenxin-yan/crust/commit/d4d601e82e029e4bec3b49309d938c4e7f497674), [`075231f`](https://github.com/chenxin-yan/crust/commit/075231ff6927040c4afa4dd418674e82e25edbc5), [`a771665`](https://github.com/chenxin-yan/crust/commit/a7716652cf381a9cbd15d5537c43a4c7bf2b25e6), [`81f1c9c`](https://github.com/chenxin-yan/crust/commit/81f1c9c6a7f3b1d9e36803b650e54b765a9c51db), [`15c3481`](https://github.com/chenxin-yan/crust/commit/15c3481a59d578dea5e40afe18f3ce8e2e71c6f8), [`f8e65c6`](https://github.com/chenxin-yan/crust/commit/f8e65c63d4bcbf342d93e6510993d77a1cd89a71), [`7aae764`](https://github.com/chenxin-yan/crust/commit/7aae764e3128247d040805d8fcd91373fc7ff49f), [`833cb22`](https://github.com/chenxin-yan/crust/commit/833cb22c6c93fd5b5235c5b826ec23af71fbbafb), [`bf196c7`](https://github.com/chenxin-yan/crust/commit/bf196c7effa2c5c0072a74dc25e0bf41f37a663f), [`047fc12`](https://github.com/chenxin-yan/crust/commit/047fc123becf6f7f109291a6792065037adc4cf9), [`acb7e2c`](https://github.com/chenxin-yan/crust/commit/acb7e2c6aee236653964107a833368ffe66ced44), [`f8e65c6`](https://github.com/chenxin-yan/crust/commit/f8e65c63d4bcbf342d93e6510993d77a1cd89a71), [`93537dc`](https://github.com/chenxin-yan/crust/commit/93537dc988166c029c3b421099021d499a0f0561), [`79ffe51`](https://github.com/chenxin-yan/crust/commit/79ffe51b62e0380f22fcf995748d2144d1e378ae), [`f98ca6b`](https://github.com/chenxin-yan/crust/commit/f98ca6b2299874d3ed8192f6756fd4390dfbc99c), [`0f39a63`](https://github.com/chenxin-yan/crust/commit/0f39a637928ca8cc761ece3259d377cb809da749), [`e4f1340`](https://github.com/chenxin-yan/crust/commit/e4f134040db3dad0c957cf437939c3a38ef30ed9), [`6510d79`](https://github.com/chenxin-yan/crust/commit/6510d79676e9036ca220824cc85e4d17b977029e), [`e4f1340`](https://github.com/chenxin-yan/crust/commit/e4f134040db3dad0c957cf437939c3a38ef30ed9), [`551430b`](https://github.com/chenxin-yan/crust/commit/551430b93a5a3fb4331fa0c1898a280d21498e6c), [`317a40a`](https://github.com/chenxin-yan/crust/commit/317a40ae1d73ca77cc56204119e1480260ba5c75), [`9598b12`](https://github.com/chenxin-yan/crust/commit/9598b123474edda00f32556ecb1df1e8a4784a54), [`002d741`](https://github.com/chenxin-yan/crust/commit/002d741f3927292b79eb7d92c0da99106d852235), [`66ca27b`](https://github.com/chenxin-yan/crust/commit/66ca27b35a4635bc33af04ea3f178b8f1d7033c2), [`1b9d213`](https://github.com/chenxin-yan/crust/commit/1b9d21361b87cdb2de0baefeb17d995b1aa5730c), [`f8e65c6`](https://github.com/chenxin-yan/crust/commit/f8e65c63d4bcbf342d93e6510993d77a1cd89a71), [`f98ca6b`](https://github.com/chenxin-yan/crust/commit/f98ca6b2299874d3ed8192f6756fd4390dfbc99c), [`fd9c9c8`](https://github.com/chenxin-yan/crust/commit/fd9c9c8e28308c8a14489e039db3f0cc58731c81), [`e4f1340`](https://github.com/chenxin-yan/crust/commit/e4f134040db3dad0c957cf437939c3a38ef30ed9), [`51629b9`](https://github.com/chenxin-yan/crust/commit/51629b96f2c6a6206e4663161b3049129e4af4c3), [`317a40a`](https://github.com/chenxin-yan/crust/commit/317a40ae1d73ca77cc56204119e1480260ba5c75), [`09f9b8c`](https://github.com/chenxin-yan/crust/commit/09f9b8c3bed95f730d702116343473b0d8e3da26), [`65a32ba`](https://github.com/chenxin-yan/crust/commit/65a32bac3af9f82e6c5e391080b7ed7b6d3bac7f), [`10f11fa`](https://github.com/chenxin-yan/crust/commit/10f11faeb0066546b190289bdef97b32891c350c), [`09f9b8c`](https://github.com/chenxin-yan/crust/commit/09f9b8c3bed95f730d702116343473b0d8e3da26), [`2096f1d`](https://github.com/chenxin-yan/crust/commit/2096f1d48aaf86d14ce4b9cd507653258966e974), [`918c9dd`](https://github.com/chenxin-yan/crust/commit/918c9dd0bf0ba496541febb523cc24a01f699c23), [`ca400e1`](https://github.com/chenxin-yan/crust/commit/ca400e1465c81290830160da6b2b4ee534712329), [`918c9dd`](https://github.com/chenxin-yan/crust/commit/918c9dd0bf0ba496541febb523cc24a01f699c23), [`93537dc`](https://github.com/chenxin-yan/crust/commit/93537dc988166c029c3b421099021d499a0f0561), [`e27038e`](https://github.com/chenxin-yan/crust/commit/e27038e54ae30d1a739552018cf4f6f47ba70c50), [`69c13eb`](https://github.com/chenxin-yan/crust/commit/69c13ebfd9e1fe981d453aba765566442ba45ee0), [`e4f1340`](https://github.com/chenxin-yan/crust/commit/e4f134040db3dad0c957cf437939c3a38ef30ed9), [`bf196c7`](https://github.com/chenxin-yan/crust/commit/bf196c7effa2c5c0072a74dc25e0bf41f37a663f), [`2c94b7a`](https://github.com/chenxin-yan/crust/commit/2c94b7a708f067fea0abadab381d05d681c501f6), [`2c94b7a`](https://github.com/chenxin-yan/crust/commit/2c94b7a708f067fea0abadab381d05d681c501f6), [`fd9c9c8`](https://github.com/chenxin-yan/crust/commit/fd9c9c8e28308c8a14489e039db3f0cc58731c81), [`f98ca6b`](https://github.com/chenxin-yan/crust/commit/f98ca6b2299874d3ed8192f6756fd4390dfbc99c), [`e4f1340`](https://github.com/chenxin-yan/crust/commit/e4f134040db3dad0c957cf437939c3a38ef30ed9), [`075231f`](https://github.com/chenxin-yan/crust/commit/075231ff6927040c4afa4dd418674e82e25edbc5)]:
  - @crustjs/utils@0.5.0
  - @crustjs/core@0.8.0
  - @crustjs/completion@0.8.0
  - @crustjs/extensions@0.8.0
  - @crustjs/skills@0.8.0
  - @crustjs/man@0.8.0
  - @crustjs/style@0.6.0

## 0.7.0

### Minor Changes

- [#724](https://github.com/chenxin-yan/crust/pull/724) [`673fcfb`](https://github.com/chenxin-yan/crust/commit/673fcfbbb53b51bafc76e79659d52d384dad1b7f) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Booleans, numbers, and environment variables follow common CLI conventions, and flags gain `type: "integer"`, `type: "count"`, and `min`/`max`. See [Arguments and flags](https://crustjs.com/docs/guide/arguments-and-flags#aliases-and-negation). **Breaking:** `--no-<name>` exists only when a flag asks for it, `noNegate` is removed, `type: "number"` is stricter, boolean text is strict, and `env` takes a name or a list of names instead of `{ name, delimiter }`.
  
  - Negation is opt-in. A boolean flag accepts `--no-<name>` and `--no-<alias>` only with `default: true` or the new `negatable: true`; for any other flag it is a `PARSE` error. Help, man pages, completion, and generated skills list the negations only for `default: true` flags. `noNegate` is removed; `negatable` on a non-boolean is a compile error. `noColor()` declares `--color` negatable, so `--no-color` works as before; so do `create-crust`'s `--no-install`, `--no-git`, and `--no-overwrite`, `crust build --no-bytecode`, and `--no-<name>` on an OpenAPI boolean parameter, which sends `false`.
  - A boolean still takes no value, as in GNU tools, clap, and Node.js `util.parseArgs`; the error now says what to write: `Flag "--rm" does not take a value; write --rm, or leave it out`.
  - `type: "number"` reads only a finite decimal (`-1.5`, `2e3`): `0x10`, `Infinity`, `1_000`, and padded text such as `" 7 "` are `PARSE` errors, as is a non-finite number in typed `run()` input.
  - New `type: "integer"`: digits with an optional leading minus, typed `number`. New `min` and `max` on `number` and `integer` flags, arguments, and config settings: inclusive bounds checked on argv, environment, typed `run()`, and config file values, not on the `default`. `commandInputSchema()` and the config file schema publish them as `minimum` and `maximum`.
  - New `type: "count"` for flags: `-vvv` is `3` and an omitted flag is `0`, typed `number`. It takes no value, negation, `default`, `required`, `multiple`, or `env`.
  - Boolean text, from an environment variable or a positional argument, is `true`, `1`, `yes`, or `on`, or `false`, `0`, `no`, or `off`, in any letter case. Any other text is a `PARSE` error naming the variable (`Expected a boolean (true, false, 1, 0, yes, no, on, off) for --frozen (from $FROZEN).`) instead of `false`. An empty boolean variable counts as unset, in `@crustjs/env` too.
  - `env` on a flag or setting is a variable name or a list of names, where the first one that is set wins: `env: "ACME_ORG"`, `env: ["CPNPM_REGISTRY", "npm_config_registry"]`. The `{ name, delimiter }` object is removed; the flag's own `delimiter` now also splits the variable's text. `FlagSnapshot.env` and `DocumentationFlag.env` hold the name or list, help shows `[env: A, B]`, and `FlagSnapshot.noNegate` is removed.
  - `nextSteps()` skips a step that gives `false` to a boolean flag that is not negatable but has an `env` binding or is `required`, since the printed command would leave the flag to that variable or fail without it.
  - `defineEnv()` rejects a key a variable definition does not have, such as `noNegate` or a misspelling, at compile time; it was accepted and ignored.
  - `@crustjs/utils/primitive`: `coerceBooleanString()` is replaced by `tryCoerceBoolean()`, which reads the words above and returns `undefined` for any other text.
  
  ```ts
  new Crust("serve").flags({
    port: { type: "integer", min: 1, max: 65535, default: 3000, env: ["SERVE_PORT", "PORT"] },
    verbose: { type: "count", short: "v" },
    cache: { type: "boolean", default: true }, // --no-cache
    color: { type: "boolean", negatable: true }, // --color, --no-color
  });
  ```

- [#717](https://github.com/chenxin-yan/crust/pull/717) [`2ff8367`](https://github.com/chenxin-yan/crust/commit/2ff8367098e6fced79f7f56409745ba88c58452f) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - A binary release ships exactly the targets `crust.targets` lists, and build targets are always target names. `crust build` stages the targets `--target` names, else those in `crust.targets`, else this machine's target only, so a local build without `crust.targets` no longer compiles every platform. `crust publish` of binaries requires `crust.targets`, and fails with `Stage is incomplete`, naming the missing targets, when the stage lacks one of them. A staged target that `crust.targets` does not list fails with `Stage is stale`. The JSON schema for the `crust` block lists the target names.
  
  **Breaking:** list the platforms you release in `crust.targets`, by name; `crust publish` of binaries fails without it:
  
  ```json
  { "crust": { "artifact": "binary", "targets": ["bun-linux-x64", "bun-darwin-arm64", "bun-windows-x64"] } }
  ```
  
  `host` is no longer a target, in `--target` or `crust.targets`: replace `--target host` with this machine's target name, such as `--target bun-linux-x64`, or omit `--target` in a project without `crust.targets`.

- [#741](https://github.com/chenxin-yan/crust/pull/741) [`14f3792`](https://github.com/chenxin-yan/crust/commit/14f379253e826dca445f0aa9da5b1c4c98eeb9b1) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `crust build` type-checks the project first: it runs the project's own `tsc --noEmit` on the `tsconfig.json` in the project root, after the configuration is checked and before anything is compiled or staged. A type error fails the build with `tsc`'s output and keeps the previous `.crust/`. `--no-typecheck` (or `typecheck: false` for `build()`) skips the check.
  
  `typescript` (`>=5.9.0`) is now a required peer dependency of `@crustjs/crust`.
  
  **Breaking:** a project with type errors, without `typescript` installed, or without a `tsconfig.json` in its root no longer builds. Fix the errors, install `typescript` and add a `tsconfig.json`, or pass `--no-typecheck`. A project that needs other `tsc` flags, such as `--runExternalCode` for `@crustjs/openapi`'s content mapper, passes them after `--`: `crust build -- --runExternalCode` (`tscArgs` for `build()`).

- [#744](https://github.com/chenxin-yan/crust/pull/744) [`cc70931`](https://github.com/chenxin-yan/crust/commit/cc70931b5e690412318dc9379452968fbe92c71a) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - **Breaking:** a platform package of a binary release no longer declares a `bin`. Users install the root package, whose launcher starts the binary; a platform package installed on its own provides no command. This also fixes npm 10, which dropped the root's command when an optional platform package it skipped declared a `bin` of the same name, so the npm installation caveat is gone from the docs. `crust publish` refuses a staged platform package that declares a `bin`, leaves the project's `publishConfig.bin` out of every staged package, and warns when Linux or macOS binaries are published from Windows, where they are packed without execute permission.

- [#694](https://github.com/chenxin-yan/crust/pull/694) [`653f8f5`](https://github.com/chenxin-yan/crust/commit/653f8f5f01323e56cb48351479c467458db716a5) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `crust build` keeps one copy of a build artifact that several bins write at the same path with the same bytes, such as the data files of one API they share. Different bytes at the same path still fail the build, naming both bins.

### Patch Changes

- [#707](https://github.com/chenxin-yan/crust/pull/707) [`aa64910`](https://github.com/chenxin-yan/crust/commit/aa64910af94f0659c2790fb4ea3a5729852d3520) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Paths now follow one rule everywhere: a relative path resolves against the place it was written.
  
  - A path the user types resolves against the working directory, with a leading `~` as the home directory. That now covers `create-crust [directory]` and its prompt, `completion --output-dir`, `--input @path`, and `api --body @path`, so `--output-dir=~/completions` and `--input @~/args.json` work where they used to name a directory called `~`.
  - `type: "path"` also expands `~\` on Windows.
  - A path passed in code resolves against the working directory, as Node's `fs` does.
  
  **Behavior change:** in `@crustjs/skills`, a relative `sourceDir` (`installSkill()`, `getSkillStatus()`) or `extras` entry (`skills()`, `writeSkills()`) resolves against the working directory. It used to resolve against the nearest `package.json` above the CLI's entry file, which depended on how the CLI was distributed. During `crust build` the working directory is the project root, so `skills({ extras })` is unaffected there. Elsewhere, pass a path under `artifactPath()`, an absolute path, or a `file:` URL.
  
  **Behavior change:** in `@crustjs/create`, a `command` step's relative `cwd` resolves against the directory passed to `runSteps()`, where it used to resolve against the process working directory. `scaffold()` rejects an empty `copy`, and a `copy` URL that is not `file:` fails with `Path URL must use the file: protocol`.
  
  **Behavior change:** the `create-crust` prompt accepts the same directory paths as the positional argument, including `:` and `\`, so a Windows path such as `C:\projects\my-cli` can be typed. Only the basename is checked.
  
  **Behavior change:** `resolveSourceDir()` is removed from `@crustjs/utils/source`. Use `resolvePathLike()` from `@crustjs/utils/path`.

- [#717](https://github.com/chenxin-yan/crust/pull/717) [`2ff8367`](https://github.com/chenxin-yan/crust/commit/2ff8367098e6fced79f7f56409745ba88c58452f) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `crust build` fixes:
  
  - A failed build keeps the previous `.crust/`: the build is staged in a temporary folder and replaces `.crust/` only when it succeeds.
  - In a runtime package with `crust.external`, a module loaded with `await import()` keeps its external imports to itself. The bundle is split at each `import()` into `bin/_chunk-*.js`, so a command that never loads the module starts without the external installed, instead of failing with `ERR_MODULE_NOT_FOUND`.
  - `--artifact package` ignores `crust.targets`, and `--artifact binary` ignores `crust.external`, instead of failing when they override `crust.artifact`.
  - Node binary builds no longer print `Unknown section name for note 'UNKNOWN'`.

- [#745](https://github.com/chenxin-yan/crust/pull/745) [`fa526fb`](https://github.com/chenxin-yan/crust/commit/fa526fb4dc90b6d407f52928d0bf381024ea7451) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - The npm launcher of a binary release starts the platform package in the root package's own `node_modules` before one hoisted beside it. npm nests a dependency when another version holds the hoisted place, so the launcher of one version could start the binary of another.

- [#708](https://github.com/chenxin-yan/crust/pull/708) [`eee5648`](https://github.com/chenxin-yan/crust/commit/eee5648ebd33769c091dad20813ce51a05495b6a) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Update the bundled Node executable backend to `tsdown` and `@tsdown/exe` 0.23.7.

- [#750](https://github.com/chenxin-yan/crust/pull/750) [`35b0a7a`](https://github.com/chenxin-yan/crust/commit/35b0a7aca45333d8c7acf35320c1501db15c5a97) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `crust build` reports a TypeScript install whose `package.json` has no string `bin.tsc` field, with a reinstall hint, instead of failing with a TypeError. A TypeScript `package.json` without a `version` still type-checks, and the log reads `Type check: typescript (tsc --noEmit)` instead of `typescript undefined`.

- [#739](https://github.com/chenxin-yan/crust/pull/739) [`442bb7a`](https://github.com/chenxin-yan/crust/commit/442bb7a5111e29e57278b2fa37853cf7112c78c0) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Optional options and definition keys accept an explicit `undefined` under `exactOptionalPropertyTypes`, so a value that may be absent, such as an optional flag's, can be passed on as it is: `{ env: flags.env }` instead of `...(flags.env ? { env: flags.env } : {})`. This covers the options of exported functions, constructors and builder methods, argument, flag and command definitions with the keys packages add to them, and configuration types. Without the option nothing changes. `updateNotifier()` also accepts a `latestVersion` that may be `undefined` when no `registryUrl` is given.

- [#760](https://github.com/chenxin-yan/crust/pull/760) [`0842fdd`](https://github.com/chenxin-yan/crust/commit/0842fddd2c6ed0dc94b6860e267f46780365dd4a) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `crust publish` no longer prints `[object Object]` for a package.json or npm field that is not a string. The "Stage is stale" error shows a `name` or `version` object or array as its JSON, such as `{"scope":"demo"}`, and so does the summary of a failed `npm view`.
- Updated dependencies [[`9c974d5`](https://github.com/chenxin-yan/crust/commit/9c974d55627926643762fce87f3a2d7546c20c0e), [`2ff8367`](https://github.com/chenxin-yan/crust/commit/2ff8367098e6fced79f7f56409745ba88c58452f), [`aa64910`](https://github.com/chenxin-yan/crust/commit/aa64910af94f0659c2790fb4ea3a5729852d3520), [`6a90c7e`](https://github.com/chenxin-yan/crust/commit/6a90c7ed3e2ab915497a55b5c56b0c0bd2307e5b), [`aa64910`](https://github.com/chenxin-yan/crust/commit/aa64910af94f0659c2790fb4ea3a5729852d3520), [`2301bb3`](https://github.com/chenxin-yan/crust/commit/2301bb3426ca621e51cdd0b2c1d2ba20059ff8ab), [`673fcfb`](https://github.com/chenxin-yan/crust/commit/673fcfbbb53b51bafc76e79659d52d384dad1b7f), [`e9d4b03`](https://github.com/chenxin-yan/crust/commit/e9d4b039f23eb923e10347cbdd62fcd14a1218c1), [`e9d4b03`](https://github.com/chenxin-yan/crust/commit/e9d4b039f23eb923e10347cbdd62fcd14a1218c1), [`7c784bc`](https://github.com/chenxin-yan/crust/commit/7c784bcae98346a3f53dee54469e5c80527df039), [`e9d4b03`](https://github.com/chenxin-yan/crust/commit/e9d4b039f23eb923e10347cbdd62fcd14a1218c1), [`d59860e`](https://github.com/chenxin-yan/crust/commit/d59860e96475c339381e048e82b3e4a906da7ad9), [`5dbb450`](https://github.com/chenxin-yan/crust/commit/5dbb45029a4ebb44cd37a3c832c3d3b3b97fc2e4), [`cc222e5`](https://github.com/chenxin-yan/crust/commit/cc222e5df58dbb5b9a564d71b4c56fa157bd6298), [`c8faa53`](https://github.com/chenxin-yan/crust/commit/c8faa536016ec50c22d94d543b68c25886098d11), [`a2bf260`](https://github.com/chenxin-yan/crust/commit/a2bf260e384be38f4a6ed031b26041b6a6ca74ab), [`209f46e`](https://github.com/chenxin-yan/crust/commit/209f46e06bff20368dda2c114c79ce47858cb68a), [`2b026a7`](https://github.com/chenxin-yan/crust/commit/2b026a7f3d5ae19d7e0d7217cab66f03f8e87191), [`40cafaa`](https://github.com/chenxin-yan/crust/commit/40cafaa9d2bc6829c37603c3ff2c47537a42da44), [`3adc7a5`](https://github.com/chenxin-yan/crust/commit/3adc7a5b73b847fd8ef3a663066be8e48b7c2923), [`40867cf`](https://github.com/chenxin-yan/crust/commit/40867cf6a325be0b6659bb91ba6ec74b58c5e507), [`e9d4b03`](https://github.com/chenxin-yan/crust/commit/e9d4b039f23eb923e10347cbdd62fcd14a1218c1), [`79fc33a`](https://github.com/chenxin-yan/crust/commit/79fc33a844e5a6327d6b67e5ca24697f2ec316b7), [`40cafaa`](https://github.com/chenxin-yan/crust/commit/40cafaa9d2bc6829c37603c3ff2c47537a42da44), [`f33da63`](https://github.com/chenxin-yan/crust/commit/f33da63cfb00fda51e6011b8aa7beb081fc42ead), [`3994884`](https://github.com/chenxin-yan/crust/commit/3994884d2099611723c7821c49a1ebe247ddd3d8), [`7587690`](https://github.com/chenxin-yan/crust/commit/75876906d0fec3637cc8649a032c871c0ff49d76), [`5dbb450`](https://github.com/chenxin-yan/crust/commit/5dbb45029a4ebb44cd37a3c832c3d3b3b97fc2e4), [`5dbb450`](https://github.com/chenxin-yan/crust/commit/5dbb45029a4ebb44cd37a3c832c3d3b3b97fc2e4), [`a01d6e9`](https://github.com/chenxin-yan/crust/commit/a01d6e99886183a5dd52ec13712d5ba4fdcf353e), [`40cafaa`](https://github.com/chenxin-yan/crust/commit/40cafaa9d2bc6829c37603c3ff2c47537a42da44), [`d59860e`](https://github.com/chenxin-yan/crust/commit/d59860e96475c339381e048e82b3e4a906da7ad9), [`40cafaa`](https://github.com/chenxin-yan/crust/commit/40cafaa9d2bc6829c37603c3ff2c47537a42da44), [`822f480`](https://github.com/chenxin-yan/crust/commit/822f480b1ab4db31b4c0f83903b81d612bd99b67), [`e8f1e5a`](https://github.com/chenxin-yan/crust/commit/e8f1e5abaaaf802e4a3ffcb613c3c4f0181bcd95), [`bf57699`](https://github.com/chenxin-yan/crust/commit/bf57699ac02ff54eee86b6964d9ce68a164e637c), [`5875326`](https://github.com/chenxin-yan/crust/commit/587532604fea8f191aff23d897d4fc8e49526381), [`224c684`](https://github.com/chenxin-yan/crust/commit/224c684dfc59be282a1ef4319ade4c017b62283b), [`9c4ae2c`](https://github.com/chenxin-yan/crust/commit/9c4ae2cad5fe3600ea39028f20fd2993a6b4a758), [`442bb7a`](https://github.com/chenxin-yan/crust/commit/442bb7a5111e29e57278b2fa37853cf7112c78c0), [`325ed3d`](https://github.com/chenxin-yan/crust/commit/325ed3d8d6dfaa2a8d3319a6041aa4cf97c8c000), [`d59860e`](https://github.com/chenxin-yan/crust/commit/d59860e96475c339381e048e82b3e4a906da7ad9), [`3adc7a5`](https://github.com/chenxin-yan/crust/commit/3adc7a5b73b847fd8ef3a663066be8e48b7c2923), [`d59860e`](https://github.com/chenxin-yan/crust/commit/d59860e96475c339381e048e82b3e4a906da7ad9), [`1f7c8c0`](https://github.com/chenxin-yan/crust/commit/1f7c8c0ea4504b0ac2b833f436fe46077600ee4d), [`40867cf`](https://github.com/chenxin-yan/crust/commit/40867cf6a325be0b6659bb91ba6ec74b58c5e507), [`1f7c8c0`](https://github.com/chenxin-yan/crust/commit/1f7c8c0ea4504b0ac2b833f436fe46077600ee4d), [`1f7c8c0`](https://github.com/chenxin-yan/crust/commit/1f7c8c0ea4504b0ac2b833f436fe46077600ee4d), [`d59860e`](https://github.com/chenxin-yan/crust/commit/d59860e96475c339381e048e82b3e4a906da7ad9), [`829a63e`](https://github.com/chenxin-yan/crust/commit/829a63ecbd719d51d784584eec40fedc5dd1a670), [`4110194`](https://github.com/chenxin-yan/crust/commit/4110194d4602bf6cf457cb4fa0a52f5fee87d3b6), [`fdfa9c2`](https://github.com/chenxin-yan/crust/commit/fdfa9c216421fab3e9cc7397ef335c86101c7b76), [`9a872e7`](https://github.com/chenxin-yan/crust/commit/9a872e72e5377ed9a690e9a3be204a9a5e05070d), [`5dbb450`](https://github.com/chenxin-yan/crust/commit/5dbb45029a4ebb44cd37a3c832c3d3b3b97fc2e4), [`f73b7df`](https://github.com/chenxin-yan/crust/commit/f73b7df5d91c407c6db7da77b69093bee4889cbd), [`0e7d514`](https://github.com/chenxin-yan/crust/commit/0e7d514a42dd20fcb67224548f520de5038f9443), [`ccc10ed`](https://github.com/chenxin-yan/crust/commit/ccc10edc33656c42e946fe0b6ecf504c16c45b58), [`eacd0df`](https://github.com/chenxin-yan/crust/commit/eacd0df0077cff9607dff4e1b3fecfd6f3b92bf6), [`4280430`](https://github.com/chenxin-yan/crust/commit/4280430065cc30bbf6ed16ea62008ddd4ab0169f), [`edb6671`](https://github.com/chenxin-yan/crust/commit/edb66715c2462bdc11a6032054dc759eb48ceb5b)]:
  - @crustjs/extensions@0.7.0
  - @crustjs/core@0.7.0
  - @crustjs/style@0.5.0

## 0.6.1

### Patch Changes

- [#661](https://github.com/chenxin-yan/crust/pull/661) [`33262bd`](https://github.com/chenxin-yan/crust/commit/33262bd1858dee186044af5ec17c76f23944d615) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Node builds (runtime packages and Node binaries) of an entry that starts with `#!/usr/bin/env bun`, the shebang `create-crust` scaffolds for Bun, now produce Node code. Bun used to treat the entry as Bun code despite the Node target, so the built CLI crashed at startup with `ReferenceError: __require is not defined` when it checked `import.meta.main`. `crust build` also warns when an entry's shebang names a different runtime than `crust.runtime`, since a linked command (`npm link`) still starts the runtime the shebang names.
  
  **Behavior change:** `crust build` now fails when a `crust.include` directory contains a `.gitignore`, `.npmignore`, or `.npmrc` (in any letter case, as npm matches them), which npm never publishes. They used to be staged and work locally, then silently disappear from the published package. The error lists each file; rename it (for example `_gitignore`) and restore the name when your CLI copies it, as `scaffold()` from `@crustjs/create` does.
- Updated dependencies [[`ea0d1a7`](https://github.com/chenxin-yan/crust/commit/ea0d1a725e0cd2164fb22213d53d0875aef028f3), [`86ed2ed`](https://github.com/chenxin-yan/crust/commit/86ed2edda03df62240c02e6851991d12a0789b9c), [`caacfa5`](https://github.com/chenxin-yan/crust/commit/caacfa535459131445a3101f1eefb837f17759dd), [`23f140f`](https://github.com/chenxin-yan/crust/commit/23f140fd1aa0898eff6389d9e2e77f142e77d876), [`efdf932`](https://github.com/chenxin-yan/crust/commit/efdf932eac278054e173dd1b433923b11e25345c), [`c1b50a9`](https://github.com/chenxin-yan/crust/commit/c1b50a9d39086fc76820c290df0fb3a6c6f65e2d), [`63f7e76`](https://github.com/chenxin-yan/crust/commit/63f7e76a25741c42224e3268b90962bde6d8a529), [`c1b50a9`](https://github.com/chenxin-yan/crust/commit/c1b50a9d39086fc76820c290df0fb3a6c6f65e2d), [`1ff29f9`](https://github.com/chenxin-yan/crust/commit/1ff29f998aea1b7b6ded21d97b9afc5ccd0f2f3b), [`08ede40`](https://github.com/chenxin-yan/crust/commit/08ede40377c4749f73e5c4dd8130321b17b8890a)]:
  - @crustjs/core@0.6.1
  - @crustjs/extensions@0.6.1
  - @crustjs/style@0.4.1

## 0.6.0

### Minor Changes

- [#531](https://github.com/chenxin-yan/crust/pull/531) [`0cfdcd5`](https://github.com/chenxin-yan/crust/commit/0cfdcd59d938b5d01c6c9d258b69172aa94931e5) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `crust build` now precompiles Bun binaries to bytecode (`bun build --compile --bytecode`), so they start without parsing their JavaScript: a 30-command CLI starts in ~12 ms instead of ~22 ms, for ~2% more binary size. Pass `--no-bytecode` (or `bytecode: false` to `build()`) to opt out. `--bytecode` is rejected for runtime packages and Node.js binaries, which cannot use Bun bytecode.

- [#539](https://github.com/chenxin-yan/crust/pull/539) [`ce12aed`](https://github.com/chenxin-yan/crust/commit/ce12aed7a34275c49b54340d1995378afedfa2a6) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Drop Deno support. Crust now targets Bun and Node.js only.
  
  - `@crustjs/crust`: `crust.runtime: "deno"` and Deno targets are removed; `deno.json`/`deno.jsonc` no longer selects a runtime. `--minify` now defaults to `true` in `--help`.
  - `create-crust`: `--runtime deno` is no longer accepted.
  - `@crustjs/utils`: `PACKAGED_BUILD_KEY` and `isPackagedBuild` are removed from `@crustjs/utils/artifacts`, and Deno compiled executables are no longer detected.
  - `@crustjs/core`: the snapshot protocol no longer checks the packaged-build marker.
  - `@crustjs/mcp`: Deno standalone builds are no longer detected as compiled executables.

- [#542](https://github.com/chenxin-yan/crust/pull/542) [`f5fbbfd`](https://github.com/chenxin-yan/crust/commit/f5fbbfdb91bfeb79221228bec29731f00b816158) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - On macOS and Linux, the generated npm launcher now replaces itself with the platform binary (`process.execve`) instead of running it as a child process. Signals and the exit status now belong to the binary alone, as if it ran directly: a `SIGINT` sent to the launcher's PID inside a terminal is no longer dropped, and a `SIGINT` sent to the whole process group without a terminal no longer arrives twice. The launcher needs Node.js `>=24`, like every Crust package, which the root package now declares in `engines.node` (library `exports` keep your range), and prints the required version on unsupported Node.js. It also loads faster, since it no longer imports Node.js modules at startup. Windows, which has no `execve`, keeps the spawning launcher.

### Patch Changes

- [#567](https://github.com/chenxin-yan/crust/pull/567) [`2821b47`](https://github.com/chenxin-yan/crust/commit/2821b479175e77e513330ac5100b50ac159573a7) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `crust build` without an artifact kind no longer mentions what earlier versions built implicitly; the error lists the two artifact kinds and how to choose one.

- [#516](https://github.com/chenxin-yan/crust/pull/516) [`9d65fde`](https://github.com/chenxin-yan/crust/commit/9d65fde51504a66abceff8bcc25195036f7a6a22) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - On Windows, the generated npm launcher now forwards `SIGTERM` and `SIGHUP` to the platform binary, stays alive through Ctrl-C while the binary cleans up, and exits with the binary's exit code or signal. Previously the binary was orphaned on `SIGTERM` and its exit code was lost on Ctrl-C.
  
  `crust publish` now fails with "Stage is stale" when the project `package.json` name or version differs from what `crust build` staged in `.crust/`; run `crust build` again.
  
  `build({ targets })` suggests known target names in editors.

- [#555](https://github.com/chenxin-yan/crust/pull/555) [`2d03498`](https://github.com/chenxin-yan/crust/commit/2d03498f3547ae0a219772556923c04e9a83e70c) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `crust build` now embeds a V8 code cache in Node.js binaries when the `node` on `PATH` is the exact official binary a target embeds (the host's own target, built without `NODE_OPTIONS`), so each command starts without compiling its JavaScript first: 1 to 2 ms less for a 30-command CLI on Linux x64. Other targets and other builds of Node.js get no cache, since V8 would reject it with a warning at every start. The build prints `Code cache: on`, or `off` with the reason; when targets differ, it lists them per group, as in `on for linux-x64; off for darwin-arm64 (cross-built)`.

- [#502](https://github.com/chenxin-yan/crust/pull/502) [`bc7a51a`](https://github.com/chenxin-yan/crust/commit/bc7a51af63866846f93cc345ccf8a5f04686ec59) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Update the bundled Node executable backend to `tsdown` and `@tsdown/exe` 0.23.4.

- [#540](https://github.com/chenxin-yan/crust/pull/540) [`643beb2`](https://github.com/chenxin-yan/crust/commit/643beb264f5b206177110dd947b258f47cc68073) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - On Bun on Linux, a CLI started with a signal ignored (SIGHUP under `nohup`, SIGINT for a background job in a script) now keeps ignoring it. Core's Ctrl-C handling, timed `runProcess()` calls, and `crust build`'s snapshot step no longer listen for an ignored signal; listening replaced the ignore, and Bun restores the default action when the listener is removed, so the process could die from a signal it was started to ignore. Node already resets inherited ignores at startup, so nothing changes there. macOS on Bun still loses the ignore until Bun keeps the previous disposition (oven-sh/bun#47574). Adds `isSignalIgnored()` from `@crustjs/utils/signals`.

- [#583](https://github.com/chenxin-yan/crust/pull/583) [`ba6070a`](https://github.com/chenxin-yan/crust/commit/ba6070ae4e9ac878fd7d16339feac51e0069ea1c) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - On Linux, the generated npm launcher now detects glibc or musl by reading the C library Node.js itself is linked against, instead of building a diagnostic report on every start, so npm-installed binaries start faster. It falls back to the previous check when that is not possible.

- [#520](https://github.com/chenxin-yan/crust/pull/520) [`7811b12`](https://github.com/chenxin-yan/crust/commit/7811b12f73827e1d47a1574c4b88736eb82632b0) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - On POSIX, `runProcess()` with a `timeout` now also kills the child's process group when the calling process receives `SIGINT`, `SIGTERM`, `SIGHUP`, or `SIGQUIT`, or exits synchronously. The call rejects, and the signal is re-raised when no other listener handles it. Previously the detached child and its descendants outlived an interrupted parent. `crust build` uses this for its compiler `--version` probe, so interrupting a build no longer leaves a stuck probe running.
  
  `@crustjs/utils/process` exports `bindToProcessLifetime()`, the signal and exit policy `runProcess()` and `crust build`'s entry preparation now share.
- Updated dependencies [[`6a7e073`](https://github.com/chenxin-yan/crust/commit/6a7e073c4cb59452a03f41cbe656fd03e2b56dc9), [`29d07af`](https://github.com/chenxin-yan/crust/commit/29d07afabce709506fee35261bf035799de33abb), [`a805be3`](https://github.com/chenxin-yan/crust/commit/a805be3923e60e64e34fb3ac49a41b9f4b7cf71a), [`fd54147`](https://github.com/chenxin-yan/crust/commit/fd541473c362c3f0c1054513ca00bbd681287d78), [`3c78cc9`](https://github.com/chenxin-yan/crust/commit/3c78cc9cc461be383551f599e838cb1e7253a4a1), [`f935d7a`](https://github.com/chenxin-yan/crust/commit/f935d7a2a71bebbb1da8201c112d3c688ed50f53), [`4f4d9e9`](https://github.com/chenxin-yan/crust/commit/4f4d9e9eb44a7f43577bfd883ae7959dd112ac64), [`80a8c62`](https://github.com/chenxin-yan/crust/commit/80a8c62389994bd5368c96464e4f7d7b74ef222a), [`8bf19e2`](https://github.com/chenxin-yan/crust/commit/8bf19e2627ccf49a74792ae84d363718ebc04b9f), [`0cdd29f`](https://github.com/chenxin-yan/crust/commit/0cdd29fb72ff71e67348f5d7e8cae75753cfaed5), [`324fb81`](https://github.com/chenxin-yan/crust/commit/324fb814c9ee55d3824e520f719e80de010fd83e), [`cc3048c`](https://github.com/chenxin-yan/crust/commit/cc3048cb281e4f6cf556e81ed7358d7e2fb0e52c), [`484e055`](https://github.com/chenxin-yan/crust/commit/484e0552aeadbaa4103bc61553f1183ee25b212c), [`2821b47`](https://github.com/chenxin-yan/crust/commit/2821b479175e77e513330ac5100b50ac159573a7), [`6e4e59b`](https://github.com/chenxin-yan/crust/commit/6e4e59bfa71d72daf39ceebc752e27d29b0449af), [`014d5aa`](https://github.com/chenxin-yan/crust/commit/014d5aa41499d1a0cc69f83589a0ff7a0f0432c7), [`46ab354`](https://github.com/chenxin-yan/crust/commit/46ab3549974b98b36329471cf212e3171e8fdf5e), [`da6dace`](https://github.com/chenxin-yan/crust/commit/da6dacef13b95abcbe5472ebaf1de441cddb0003), [`0a2c6b1`](https://github.com/chenxin-yan/crust/commit/0a2c6b198b07b693789f10a4c0532f27b94a6a9d), [`8544498`](https://github.com/chenxin-yan/crust/commit/854449869f795f00505952dc04d653f2e7f6f923), [`d5a9522`](https://github.com/chenxin-yan/crust/commit/d5a9522f11836b7c6beac79901f87f6d74d608a2), [`4208178`](https://github.com/chenxin-yan/crust/commit/420817832f065c875e836b86deac832f84d86828), [`7e2da48`](https://github.com/chenxin-yan/crust/commit/7e2da482af5a21d27a2d32839a051cc6e0c36974), [`e974d05`](https://github.com/chenxin-yan/crust/commit/e974d05834785604ed16551613baec9e7a961c4a), [`8876005`](https://github.com/chenxin-yan/crust/commit/887600526c5a01229f00c26cd81ba86bf1305001), [`9592652`](https://github.com/chenxin-yan/crust/commit/95926524d877ebc6d20307095408bac2f5fa95d4), [`0ab1ca1`](https://github.com/chenxin-yan/crust/commit/0ab1ca1e69caa38a872a2cf36266b200664d5228), [`2209085`](https://github.com/chenxin-yan/crust/commit/22090852b5d212756be2ed9d1a2411dbb688f912), [`8ff9c6a`](https://github.com/chenxin-yan/crust/commit/8ff9c6abeaf3b89adb90f72c533d98d5c13ccce9), [`a074f45`](https://github.com/chenxin-yan/crust/commit/a074f454a28611f0a0a1f3d0bab8df50b235960d), [`48823e8`](https://github.com/chenxin-yan/crust/commit/48823e82c50f583b990b99f49f5441bcf0280723), [`9a0d85c`](https://github.com/chenxin-yan/crust/commit/9a0d85c70560a394781f976949a517cba6515bcb), [`09a6808`](https://github.com/chenxin-yan/crust/commit/09a68080e8809b507dbcd0c581bd9942b186f44b), [`02993c7`](https://github.com/chenxin-yan/crust/commit/02993c71a43cafa1cbbd9853bf00e991efccb1cb), [`3273ceb`](https://github.com/chenxin-yan/crust/commit/3273ceb045554c446ac7da4937885700bf349d17), [`97e8def`](https://github.com/chenxin-yan/crust/commit/97e8def311a44507f4c06f16843f840bfa587d12), [`d863ca6`](https://github.com/chenxin-yan/crust/commit/d863ca674800fe6a1595187378129c2bef86a9f6), [`75555f3`](https://github.com/chenxin-yan/crust/commit/75555f37d8624114c02cf8af3cace0e6826aef02), [`76c59f8`](https://github.com/chenxin-yan/crust/commit/76c59f8df5e91ae09e96cd1e6fe8f85d22ecb6d7), [`de79812`](https://github.com/chenxin-yan/crust/commit/de798128f888f9525fd7b58adce9366f4c8f9610), [`5530b8f`](https://github.com/chenxin-yan/crust/commit/5530b8f67b329928696a4102efc73e9a3f6153cf), [`3f6a973`](https://github.com/chenxin-yan/crust/commit/3f6a973e7765856a36444c7a14e96b96a6faee14), [`25b631d`](https://github.com/chenxin-yan/crust/commit/25b631d0236c7b3c99eb69d19fb52c24a2f65043), [`516bb0a`](https://github.com/chenxin-yan/crust/commit/516bb0a6bff1aa10c31080b799ef76c54ec12331), [`34df0c6`](https://github.com/chenxin-yan/crust/commit/34df0c604910ceab083a7e88910cc510da4a5c5a), [`83d1670`](https://github.com/chenxin-yan/crust/commit/83d16708c0e107f264f3b7089228c562d74abfd3), [`a411ccb`](https://github.com/chenxin-yan/crust/commit/a411ccb1b09eb05dd372757549631f429587981f), [`6fdb8a6`](https://github.com/chenxin-yan/crust/commit/6fdb8a642b79a176d60d9a3d4be3431493201052), [`27f5832`](https://github.com/chenxin-yan/crust/commit/27f583260be2ad90544dd85d5653f7ab23255cff), [`ce12aed`](https://github.com/chenxin-yan/crust/commit/ce12aed7a34275c49b54340d1995378afedfa2a6), [`ce12aed`](https://github.com/chenxin-yan/crust/commit/ce12aed7a34275c49b54340d1995378afedfa2a6), [`1880c41`](https://github.com/chenxin-yan/crust/commit/1880c4108324d215baca5528a39ac779ec99329d), [`0ab1ca1`](https://github.com/chenxin-yan/crust/commit/0ab1ca1e69caa38a872a2cf36266b200664d5228), [`83d1670`](https://github.com/chenxin-yan/crust/commit/83d16708c0e107f264f3b7089228c562d74abfd3), [`a411ccb`](https://github.com/chenxin-yan/crust/commit/a411ccb1b09eb05dd372757549631f429587981f), [`47276ed`](https://github.com/chenxin-yan/crust/commit/47276eda8b9cd08c6a0717f4f443824a3027eba7), [`b31c7d9`](https://github.com/chenxin-yan/crust/commit/b31c7d9e2fbc0f3fc8cf162ed7d2339c6d0c800f), [`0cdd29f`](https://github.com/chenxin-yan/crust/commit/0cdd29fb72ff71e67348f5d7e8cae75753cfaed5), [`0a2c6b1`](https://github.com/chenxin-yan/crust/commit/0a2c6b198b07b693789f10a4c0532f27b94a6a9d), [`3f6a973`](https://github.com/chenxin-yan/crust/commit/3f6a973e7765856a36444c7a14e96b96a6faee14), [`7ad4bc1`](https://github.com/chenxin-yan/crust/commit/7ad4bc144f31f524c8221c69d2750d745018f00d), [`ff5b5d4`](https://github.com/chenxin-yan/crust/commit/ff5b5d4e02dd039875170c96734d5cad9485553d), [`643beb2`](https://github.com/chenxin-yan/crust/commit/643beb264f5b206177110dd947b258f47cc68073), [`3f0db61`](https://github.com/chenxin-yan/crust/commit/3f0db6189a1e33d3c5e9dbee44624feadc8a7cb0), [`e9c5af3`](https://github.com/chenxin-yan/crust/commit/e9c5af35ae43d934a30da9b88528df35e1e75f85), [`aad9c15`](https://github.com/chenxin-yan/crust/commit/aad9c156dd89b3283e73cb420aac724d2f3598eb), [`708e181`](https://github.com/chenxin-yan/crust/commit/708e181f0de97b81b77d64261f754e2649af1761), [`4e2c3d7`](https://github.com/chenxin-yan/crust/commit/4e2c3d73577561d447e0ef58f7fc521b8a6fa3fa), [`1880c41`](https://github.com/chenxin-yan/crust/commit/1880c4108324d215baca5528a39ac779ec99329d), [`4208178`](https://github.com/chenxin-yan/crust/commit/420817832f065c875e836b86deac832f84d86828), [`51f16e7`](https://github.com/chenxin-yan/crust/commit/51f16e725216e8c064408c97613cab91f6d6bf56), [`0cf0914`](https://github.com/chenxin-yan/crust/commit/0cf091408ad9e1251b6e8f42712b20299e591309), [`71cd6dd`](https://github.com/chenxin-yan/crust/commit/71cd6dd8b0e5af788e11ccd68616b3c7b1c693ba), [`d64f307`](https://github.com/chenxin-yan/crust/commit/d64f30727fd3d28dcb26b7edeb6aed929a3efe19), [`db2f5b3`](https://github.com/chenxin-yan/crust/commit/db2f5b391ccbcc6750e98e9219511ecf0820baf6), [`6ef96cd`](https://github.com/chenxin-yan/crust/commit/6ef96cdc8349991ca77360e906f6ae56863cc38b), [`bc85878`](https://github.com/chenxin-yan/crust/commit/bc858780958074fad17424509e5a4190e5e7d468), [`f49de57`](https://github.com/chenxin-yan/crust/commit/f49de57eb0d77220617792669fb185f1e20e656d), [`6ce95ed`](https://github.com/chenxin-yan/crust/commit/6ce95edb85095d8e8c3ab27fed8226d320fc3d82), [`3a6dbb1`](https://github.com/chenxin-yan/crust/commit/3a6dbb1702cff684c17054cd476ddef0b5d56f99)]:
  - @crustjs/core@0.6.0
  - @crustjs/extensions@0.6.0
  - @crustjs/style@0.4.0

## 0.5.6

### Patch Changes

- [#494](https://github.com/chenxin-yan/crust/pull/494) [`f88cb79`](https://github.com/chenxin-yan/crust/commit/f88cb7961993b0db60fe2376bd33ae1d8e34837d) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Update the bundled Node executable backend to `tsdown` and `@tsdown/exe` 0.23.1.
- Updated dependencies []:
  - @crustjs/core@0.5.6
  - @crustjs/extensions@0.5.6

## 0.5.5

### Patch Changes

- [#487](https://github.com/chenxin-yan/crust/pull/487) [`c4fa066`](https://github.com/chenxin-yan/crust/commit/c4fa06687f97342dcd6f4e7cc9c1f1f5d6ff3f3d) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Add `crust.external` for Node and Bun runtime packages. Listed packages, such as `"crust": { "external": ["better-sqlite3"] }`, stay out of the bundle and ship as `dependencies` of the staged root package with their ranges from `dependencies`, so npm installs them beside the bundle. Each entry must be a `dependencies` key with a publishable range; `@crustjs/*` packages (including npm aliases of them), binaries, and the Deno runtime are rejected before `.crust/` is replaced.
  
  Staged `peerDependencies` now also reject `file:`, `link:`, and `portal:` ranges, local paths, and local tarballs, which only resolve on the publishing machine, in addition to `workspace:` and `catalog:`.
- Updated dependencies []:
  - @crustjs/core@0.5.5
  - @crustjs/extensions@0.5.5

## 0.5.4

### Patch Changes

- [#483](https://github.com/chenxin-yan/crust/pull/483) [`e7db3a0`](https://github.com/chenxin-yan/crust/commit/e7db3a0dec77bd5bff375275daa3c83e5a350444) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `crust build` now reports a missing or non-object `package.json` directly instead of failing later with an unrelated artifact or `name` error.

- [#483](https://github.com/chenxin-yan/crust/pull/483) [`e7db3a0`](https://github.com/chenxin-yan/crust/commit/e7db3a0dec77bd5bff375275daa3c83e5a350444) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `crust publish` now names a corrupt staged `manifest.json` or `package.json` and asks you to run `crust build` again, instead of printing a bare JSON `SyntaxError`.

- [#483](https://github.com/chenxin-yan/crust/pull/483) [`e7db3a0`](https://github.com/chenxin-yan/crust/commit/e7db3a0dec77bd5bff375275daa3c83e5a350444) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `crust build` now rejects a Command Snapshot without a root command name with the "invalid Command Snapshot" guidance instead of a `TypeError`.

- [#484](https://github.com/chenxin-yan/crust/pull/484) [`1f7b266`](https://github.com/chenxin-yan/crust/commit/1f7b26648e412d0c6170c2866fb6ec97aa907f14) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `crust build` now rejects `bin` keys (and the package-name command) that start with `_` or contain `~`, matching the names `completion()` already required. Command names use letters, digits, `.`, `_`, and `-`, starting with a letter or digit. To migrate, rename such commands, for example `"_tool"` to `"tool"` or `"my~cli"` to `"my-cli"`, along with their root `new Crust(name)`.

- [#484](https://github.com/chenxin-yan/crust/pull/484) [`1f7b266`](https://github.com/chenxin-yan/crust/commit/1f7b26648e412d0c6170c2866fb6ec97aa907f14) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `crust --help` shows the package's reworded description: "CLI to build and publish Crust apps as npm packages or standalone binaries".
- Updated dependencies [[`e7db3a0`](https://github.com/chenxin-yan/crust/commit/e7db3a0dec77bd5bff375275daa3c83e5a350444), [`e7db3a0`](https://github.com/chenxin-yan/crust/commit/e7db3a0dec77bd5bff375275daa3c83e5a350444), [`e7db3a0`](https://github.com/chenxin-yan/crust/commit/e7db3a0dec77bd5bff375275daa3c83e5a350444), [`e7db3a0`](https://github.com/chenxin-yan/crust/commit/e7db3a0dec77bd5bff375275daa3c83e5a350444), [`e7db3a0`](https://github.com/chenxin-yan/crust/commit/e7db3a0dec77bd5bff375275daa3c83e5a350444), [`1f7b266`](https://github.com/chenxin-yan/crust/commit/1f7b26648e412d0c6170c2866fb6ec97aa907f14), [`1f7b266`](https://github.com/chenxin-yan/crust/commit/1f7b26648e412d0c6170c2866fb6ec97aa907f14), [`1f7b266`](https://github.com/chenxin-yan/crust/commit/1f7b26648e412d0c6170c2866fb6ec97aa907f14), [`1f7b266`](https://github.com/chenxin-yan/crust/commit/1f7b26648e412d0c6170c2866fb6ec97aa907f14), [`1f7b266`](https://github.com/chenxin-yan/crust/commit/1f7b26648e412d0c6170c2866fb6ec97aa907f14), [`e7db3a0`](https://github.com/chenxin-yan/crust/commit/e7db3a0dec77bd5bff375275daa3c83e5a350444), [`e7db3a0`](https://github.com/chenxin-yan/crust/commit/e7db3a0dec77bd5bff375275daa3c83e5a350444), [`e7db3a0`](https://github.com/chenxin-yan/crust/commit/e7db3a0dec77bd5bff375275daa3c83e5a350444), [`e7db3a0`](https://github.com/chenxin-yan/crust/commit/e7db3a0dec77bd5bff375275daa3c83e5a350444)]:
  - @crustjs/core@0.5.4
  - @crustjs/extensions@0.5.4
  - @crustjs/style@0.3.6

## 0.5.3

### Patch Changes

- Updated dependencies []:
  - @crustjs/core@0.5.3
  - @crustjs/extensions@0.5.3

## 0.5.2

### Patch Changes

- Updated dependencies [[`4a0fce5`](https://github.com/chenxin-yan/crust/commit/4a0fce520c5c6e528d2137c533d75fd779cd2b58), [`3696635`](https://github.com/chenxin-yan/crust/commit/36966358ad7a9c6b25dfdbef83bffc2a7c981e29), [`6323fac`](https://github.com/chenxin-yan/crust/commit/6323facd4c45ea7b478576006f013cf7797d4116)]:
  - @crustjs/core@0.5.2
  - @crustjs/extensions@0.5.2

## 0.5.1

### Patch Changes

- [#469](https://github.com/chenxin-yan/crust/pull/469) [`1984299`](https://github.com/chenxin-yan/crust/commit/1984299962d29641ed1b9741f1ed252a1b3f8e1b) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Reject overlapping builds of the same project across processes using an exclusive .crust.lock directory. Release the lock on success or failure, preserve the current stage when another build holds it, and explain manual recovery after an interrupted process.
- Updated dependencies [[`7ec6ded`](https://github.com/chenxin-yan/crust/commit/7ec6ded6f433081034ad49dc67017cb65608fffc), [`ea04984`](https://github.com/chenxin-yan/crust/commit/ea0498441ba9599c7c1dbf1cf1f3128f71f126d2), [`a7e083a`](https://github.com/chenxin-yan/crust/commit/a7e083a6794335ea0723c085ff405fa6f96a5fd1), [`1984299`](https://github.com/chenxin-yan/crust/commit/1984299962d29641ed1b9741f1ed252a1b3f8e1b)]:
  - @crustjs/core@0.5.1
  - @crustjs/extensions@0.5.1
  - @crustjs/style@0.3.5

## 0.5.0

### Minor Changes

- [#456](https://github.com/chenxin-yan/crust/pull/456) [`0da2c5c`](https://github.com/chenxin-yan/crust/commit/0da2c5ce54f71acc5d51fad1dcb2c5546a71948e) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Breaking: `crust build` and `build()` now require an explicit artifact kind, set with `"crust": { "artifact": "package" | "binary" }` in package.json, `--artifact`, or the `artifact` build option (the option overrides the config). The implicit defaults are gone: to keep the previous output, set `"artifact": "binary"` for bun and deno projects and `"artifact": "package"` for node projects; the error names the old default for the inferred runtime. Runtime inference is unchanged. New Bun runtime packages (`"runtime": "bun", "artifact": "package"`) stage one root-only package whose commands are Bun-targeted bundles behind `#!/usr/bin/env bun`, so installed commands run on the consumer's Bun. Runtime packages reject `--target` and `crust.targets`. Binary builds select the compiler once (external `bun` on PATH first, then the embedded Bun; `deno` on PATH), check its reported version against `engines.bun`/`engines.deno` before replacing `.crust/` (a `--version` probe that does not exit within 30 seconds is killed and fails the build), print it as `Compiler:`, and record it as `embeddedRuntimeVersion` in `manifest.json`, which now also records `runtime` and `artifact`. Crust never installs or upgrades a compiler. create-crust templates set `crust.artifact` to keep each runtime's existing output.

- [#458](https://github.com/chenxin-yan/crust/pull/458) [`4360cb1`](https://github.com/chenxin-yan/crust/commit/4360cb1cefca245e76967ade43c82b5361c039e5) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Node standalone binaries: `"runtime": "node", "artifact": "binary"` (or `--artifact binary` for a node project) now builds one Node.js single executable per command and platform with tsdown's executable builder, behind the usual Node launcher and platform packages. `@crustjs/crust` now optionally depends on `tsdown` and `@tsdown/exe`, which the installed crust runs with the external `node` on PATH; no global tsdown is needed. Package managers skip them, rather than failing an engine-strict install, under a Node outside tsdown's engines or with optional dependencies disabled; every other build still works, and Node binary builds then report the missing backend, or a reachable tsdown other than the version crust pins (such as the project's own), before replacing `.crust/` (reinstall with optional dependencies under a compatible Node). That node is the embedded runtime for every target: it must satisfy `engines.node` and the installed tsdown's own requirements (its package engines and executable minimum, Node 26+ with tsdown 0.23), checked before `.crust/` is replaced. Crust never installs or upgrades it. Targets use Node's release names (`linux-x64`, `linux-arm64`, `darwin-x64`, `darwin-arm64`, `win-x64`, `win-arm64`; no musl); every target's official Node.js archive of the same version is downloaded, verified, unpacked, and cached before `.crust/` is replaced, so a missing `tar` (GNU tar also needs `xz` for Linux targets) or `unzip` (Windows targets on other hosts) keeps the previous build, and macOS executables are only signed when built on macOS. Bun first bundles each command for Node exactly like a Node runtime package (so main-module guards, CommonJS entries, and env-file `PUBLIC_*` values behave as in every other build), which makes Bun required for Node binary builds even with `--no-validate`, checked before `.crust/` is replaced; application dependencies are bundled and any other leftover import fails the build; `crust.bunPlugins` is rejected for Node binaries. Staged Node binary packages omit `engines.node`, except on a root that publishes library `exports`. `resolveArtifactDir()` now resolves next to the executable inside a Node single executable application.

- [#457](https://github.com/chenxin-yan/crust/pull/457) [`4977f33`](https://github.com/chenxin-yan/crust/commit/4977f33e87a928d968202af40f9729e390b7df93) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Add experimental Deno runtime packages. With `"crust": { "runtime": "deno", "artifact": "package" }` (or `--artifact package`), `crust build` bundles each command with native `deno bundle`, which Deno marks experimental, into a root-only npm package whose `bin/<command>.js` files run on the consumer's installed Deno through `deno run npm:<package>/<command>` or `deno install -g`. The package embeds no runtime, carries no shebang or permission flags, and leaves every grant to the consumer. Building needs `deno` 2.5.0 or newer on PATH, checked in the project directory before `.crust/` is replaced; the bundler version is printed as `Compiler:` but not recorded as `embeddedRuntimeVersion`, and `engines.deno` stays a consumer requirement. `--minify`, `--env-file`, `crust.bunPlugins`, `--target`, and `crust.targets` are rejected for this mode. Deno binaries and their permissions are unchanged.
  
  Finished Deno packages mark themselves through a marker prepended to the bundle, preserving `import.meta.main` for the declared command, so `@crustjs/core` skips Command Snapshot and build-hook execution and `resolveArtifactDir()` from `@crustjs/utils/artifacts` resolves assets beside the installed package, without reading any environment variable. The package must be built against this `@crustjs/core` release or newer: with an older core, the finished package needs `--allow-env` and obeys build-only snapshot variables.

### Patch Changes

- [#466](https://github.com/chenxin-yan/crust/pull/466) [`340f3f1`](https://github.com/chenxin-yan/crust/commit/340f3f19aa73d026ccf5617f6291b601fcf7b864) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Fail and clean up hung Command Snapshot preparation at the build deadline, including entries that ignore SIGTERM and descendants holding stderr. Interrupting or exiting the build also stops the entry, and processes the entry leaves in its process group are stopped once preparation finishes.

- [#466](https://github.com/chenxin-yan/crust/pull/466) [`340f3f1`](https://github.com/chenxin-yan/crust/commit/340f3f19aa73d026ccf5617f6291b601fcf7b864) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Reject crust.include and Extension artifact directories that collide with `bin` or each other only by letter case, since they alias on case-insensitive file systems.
- Updated dependencies [[`bc3cbb2`](https://github.com/chenxin-yan/crust/commit/bc3cbb250974fcdba4ce2f50ee4b6b90a1f16c30), [`c4f44d6`](https://github.com/chenxin-yan/crust/commit/c4f44d6f9e3dd206154d0b18a84fb75464dc2dfe), [`c6f4bd8`](https://github.com/chenxin-yan/crust/commit/c6f4bd8f3de3558d9c988acf63830ec899cf6854), [`0b835c2`](https://github.com/chenxin-yan/crust/commit/0b835c20b9bcf09e9dea7f179eeecd43a9c50763), [`eb9928d`](https://github.com/chenxin-yan/crust/commit/eb9928d60edc3033652ad55a3a019e790dafdf06), [`1a9004f`](https://github.com/chenxin-yan/crust/commit/1a9004f94c65380a750b1461f3f24a18f521644f), [`4977f33`](https://github.com/chenxin-yan/crust/commit/4977f33e87a928d968202af40f9729e390b7df93)]:
  - @crustjs/core@0.5.0
  - @crustjs/style@0.3.4
  - @crustjs/extensions@0.5.0

## 0.4.1

### Patch Changes

- Updated dependencies []:
  - @crustjs/core@0.4.1
  - @crustjs/extensions@0.4.1

## 0.4.0

### Minor Changes

- [#437](https://github.com/chenxin-yan/crust/pull/437) [`41cab19`](https://github.com/chenxin-yan/crust/commit/41cab19f22e2a9b6d7315a2079334ec840352dc1) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Add the programmatic `build()` API: `import { build } from "@crustjs/crust"` runs the `crust build` pipeline (same options as the flags: `cwd`, `targets`, `envFiles`, `minify`, `validate`, plus `onLog`) and returns the staged `stageDir`, generated `artifacts`, and per-command Extension `reports`. It is silent unless `onLog` is given and throws on failure; `crust build` is now a thin wrapper over it. The published package ships the library as a bundled `dist/` with declarations, and `crust build` now carries a project's `exports`, `peerDependencies`, and `peerDependenciesMeta` fields into the staged root package (`exports` targets validated against the staged files and Node's target rules, peer ranges must be publishable as written; projects without these fields are unchanged). `@crustjs/crust` declares `@crustjs/core` as a peer dependency so the re-exported `BuildReport` is core's own type. The Command Snapshot subprocess uses `bun` from `PATH` like compilation does, so `build()` also works under Node when Bun is installed.
  
  Carried CommonJS `.js`/`.d.ts` exports require an included nested package scope, or explicit `.cjs`/`.d.cts` extensions, to avoid changing their module format under the generated ESM root. Unresolved `workspace:` and `catalog:` peer ranges are rejected because staged manifests are published without rewriting.

### Patch Changes

- [#437](https://github.com/chenxin-yan/crust/pull/437) [`41cab19`](https://github.com/chenxin-yan/crust/commit/41cab19f22e2a9b6d7315a2079334ec840352dc1) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Reject overlapping programmatic builds of the same project before they can overwrite each other's staged files.
- Updated dependencies [[`0e1799b`](https://github.com/chenxin-yan/crust/commit/0e1799bb99cfcc73fa24bf288068600fc01dc7bb), [`0e1799b`](https://github.com/chenxin-yan/crust/commit/0e1799bb99cfcc73fa24bf288068600fc01dc7bb)]:
  - @crustjs/core@0.4.0
  - @crustjs/extensions@0.4.0

## 0.3.6

### Patch Changes

- Updated dependencies []:
  - @crustjs/core@0.3.6
  - @crustjs/extensions@0.3.6

## 0.3.5

### Patch Changes

- [#429](https://github.com/chenxin-yan/crust/pull/429) [`6e96295`](https://github.com/chenxin-yan/crust/commit/6e962954fbb349667c15c5232143a4fc93be696b) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `crust build` reads a default target list from `crust.targets` in `package.json`, so a CLI that ships a fixed subset of platforms (for example glibc-only Linux because a native dependency has no musl build) runs a bare `crust build` instead of repeating `--target` flags. Accepts the same values as `--target`, which still overrides it per run; rejected for the Node runtime.
- Updated dependencies []:
  - @crustjs/core@0.3.5
  - @crustjs/extensions@0.3.5

## 0.3.4

### Patch Changes

- Updated dependencies [[`26baf42`](https://github.com/chenxin-yan/crust/commit/26baf426534a2df0493a3be29c34f1574810fea1), [`9d19b33`](https://github.com/chenxin-yan/crust/commit/9d19b33a077247f47689b64e1babe1527638b9ed), [`52e0938`](https://github.com/chenxin-yan/crust/commit/52e0938ceee270340c366afb59f756d455d1623a), [`5183e78`](https://github.com/chenxin-yan/crust/commit/5183e78b60f263b4da820d3214863ef715d3dca4), [`2835c5b`](https://github.com/chenxin-yan/crust/commit/2835c5b1d2df03585c58c579d50e0ef6298138a0), [`cac21ad`](https://github.com/chenxin-yan/crust/commit/cac21ad6c9a57423aabf048cd3bf25223d52a1ae), [`b02c2af`](https://github.com/chenxin-yan/crust/commit/b02c2af97addd3e7064dff2155d6bf3b2a27c6cd), [`05603c9`](https://github.com/chenxin-yan/crust/commit/05603c9049edc0f0c7f74e6e22b8a69ecfe02dd6)]:
  - @crustjs/core@0.3.4
  - @crustjs/extensions@0.3.4

## 0.3.3

### Patch Changes

- Updated dependencies [[`63ef15c`](https://github.com/chenxin-yan/crust/commit/63ef15c2a009c87cc568d1eab2d1011332417057)]:
  - @crustjs/core@0.3.3
  - @crustjs/extensions@0.3.3

## 0.3.2

### Patch Changes

- [#410](https://github.com/chenxin-yan/crust/pull/410) [`941b457`](https://github.com/chenxin-yan/crust/commit/941b4575d648a654bec89c698fab80841366348f) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `crust publish` now checks each staged `name@version` on the target registry with `npm view` before uploading and skips versions that already exist, so rerunning after a partial failure resumes instead of failing on the packages that already went up. The lookup replays the staged `publishConfig` registry settings to `npm view` so it targets the registry `npm publish` would (npm 10.6+ precedence); any answer other than "exists" or E404 aborts before anything is uploaded. `--dry-run` stays offline.

- [#408](https://github.com/chenxin-yan/crust/pull/408) [`10cfb50`](https://github.com/chenxin-yan/crust/commit/10cfb507699e5b1df346200f7815e8d9aa4b3ad3) Thanks [@pullfrog](https://github.com/apps/pullfrog)! - Allow npm browser and OTP authentication during interactive crust publish runs by inheriting terminal stdio.
- Updated dependencies [[`2cbdc21`](https://github.com/chenxin-yan/crust/commit/2cbdc2122f7bffbad42b79185bf0e4d8d97021a7)]:
  - @crustjs/core@0.3.2
  - @crustjs/extensions@0.3.2

## 0.3.1

### Patch Changes

- Updated dependencies [[`4350974`](https://github.com/chenxin-yan/crust/commit/4350974af6b81ce9f0db1e3951cdf8b7b0b43b3d), [`d5937f8`](https://github.com/chenxin-yan/crust/commit/d5937f843240e0244a542e5c294bcfc4f16574ff)]:
  - @crustjs/style@0.3.3
  - @crustjs/extensions@0.3.1
  - @crustjs/core@0.3.1

## 0.3.0

### Minor Changes

- [#386](https://github.com/chenxin-yan/crust/pull/386) [`955f85c`](https://github.com/chenxin-yan/crust/commit/955f85c130400c7c8d0e63efa9b16807482dba3e) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - ### @crustjs/crust
  
  `crust build` now stages publishable npm packages in `.crust/`, replacing that tree on each staged build. Node produces a root-only package with a self-contained `bin/<command>.js` bundle; Bun and Deno produce a root launcher plus platform packages. Deno's Linux targets are glibc-only. The staged CLI runs locally, and `crust publish` publishes the same tree using `.crust/manifest.json`.
  
  `crust build` keeps four flags: `--target` (repeatable; canonical names or `host` for this machine, deduplicated), `--env-file`, `--validate/--no-validate`, and `--minify/--no-minify`. Removed `--package`, `--stage-dir` (build and publish), `--outdir`, `--name`, `--resolver`, `--outfile`, `--runtime`, `--entry`, `--bun-plugin`, and the raw `dist/` multi-binary layout with `cli`/`cli.cmd` shell resolvers. For a single binary on Bun or Deno, run `crust build --target host` and take `.crust/<platform>/bin/<command>-<target>`; Node accepts no `--target` and always produces `.crust/root/bin/<command>.js`. `.crust/manifest.json` is the index.
  
  Build configuration lives in one `package.json` block; unknown keys under `crust` are an error:
  
  ```json
  {
    "bin": { "my-cli": "src/cli.ts" },
    "crust": {
      "runtime": "bun",
      "bunPlugins": ["@opentui/solid/bun-plugin"],
      "include": ["templates"]
    }
  }
  ```
  
  Runtime selection follows `crust.runtime`, then inference: `deno.json`/`deno.jsonc` selects Deno; `@types/node` without `@types/bun` selects Node; otherwise Bun. Builds report the selected runtime and its source. `crust.bunPlugins` lists Bun bundler plugin modules: bare names resolve from `node_modules`, paths from the project root, each default-exporting the plugin; Deno rejects it. `crust.include` copies asset directories alongside Extension artifacts into the root package and each platform package's `bin/`. Every bundle defines `process.env.CRUST_INTERNAL_BUILD` as `"1"`; the name is reserved and reads of it are replaced at build time.
  
  `@crustjs/crust` ships a JSON schema for the `crust` block at `node_modules/@crustjs/crust/schema/package.json` (extending SchemaStore's package.json schema) for editor completion; point `"$schema"` at it in `package.json`.
  
  `crust publish` keeps `--tag`, `--dry-run`, and `--registry`; removed `--access` and `--verify`. Staged metadata is always verified. npm reads `publishConfig.access` from each staged `package.json`, so scoped public packages need `publishConfig.access: "public"` in `package.json` (copied into every staged package). `npm publish` runs inside each `.crust/<package>` directory, so a project-level `.npmrc` is not read; use trusted publishing, `NPM_CONFIG_USERCONFIG`, or `~/.npmrc`.
  
  ### create-crust
  
  Replaced the distribution-mode prompt and `--distribution` with a runtime prompt and `--runtime bun|node|deno`. All templates explicitly set `crust.runtime`, point `bin` at `src/cli.ts` (which starts with the runtime's shebang: `#!/usr/bin/env bun`, `#!/usr/bin/env node`, or `#!/usr/bin/env -S deno run -A`, so `npm link` runs the source), and use `build` (`crust build`), `release` (`crust publish`), and `start` (the staged `.crust/root/bin/<name>.js` entry). Removed the old `package`, `publish`, and `prepack` scripts and `files` field; `.crust` is gitignored.
  
  Templates use runtime-specific TypeScript settings, JSON import attributes, and script-runner instructions. `@crustjs/core` and `@crustjs/extensions` are dependencies; `@crustjs/crust` is a development dependency.
  
  Generated `package.json` files start with `"$schema": "./node_modules/@crustjs/crust/schema/package.json"` so editors complete and validate the `crust` block.
  
  `create-crust` itself now ships as a Crust-built Node bundle, with templates staged through `crust.include` and located through `resolveArtifactDir("templates")`.
  
  ### @crustjs/core
  
  Added `resolveArtifactDir(name)` for top-level artifact directories: beside the executable in compiled Bun/Deno binaries, beside `bin/` in Crust-built Node bundles, under the entry's isolated hook output directory while `crust build` prepares the Command Snapshot (so sections evaluated during the build see what earlier Extension build hooks wrote), or under `.crust/root/` at the real entrypoint's nearest package root when running from source. It computes the path without checking whether the artifact directory exists.
  
  ### @crustjs/skills
  
  Removed `SkillOptions.distDir` and the previous skill-source fallback logic. Packaged skills now come from `resolveArtifactDir("skills")`; remove `distDir` from your configuration and run `crust build`. Missing or empty packaged skills produce a build-first diagnostic, rendered as a note in help rather than failing help.

- [#390](https://github.com/chenxin-yan/crust/pull/390) [`e450975`](https://github.com/chenxin-yan/crust/commit/e450975f70d9dffda5fe068b55d56c48eb17ab44) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Build every package.json bin source entry as a separate command, replacing crust.entry. Validate root names, reject duplicate entries and case-colliding command names, and merge isolated hook output with collision errors. Stage and validate all commands in root and platform packages. Scaffold runtime-specific source shebangs so npm link runs source; link .crust/root to exercise built output.

- [#393](https://github.com/chenxin-yan/crust/pull/393) [`19c99e7`](https://github.com/chenxin-yan/crust/commit/19c99e77ffcff792527064354b2c5b9d756c51df) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - ### @crustjs/core
  
  **Breaking:** Extension build hooks return their files instead of writing them. `build(ctx)` now returns `BuildArtifacts = readonly BuildFile[]`, where `BuildFile` is `{ path, content }` with `path` relative to the build output directory and `content` a `string` or `Uint8Array`. Returning `void` is no longer allowed. Core validates every path, rejects a path that collides with one already produced in this or an earlier hook (equal paths compared case-insensitively, or a path nested under or above an existing file; the error names both spellings and the owning Extension), writes the files into the output directory, and records exactly the written paths; `BuildReport.extensions[].files` is always `readonly string[]` (the `"unknown"` marker is gone). `ExtensionBuildContext` no longer exposes `outDir`: hooks have no handle to write beside their returned files, which is what makes the report exact. A hook that drives an external tool should write to its own temporary directory and read the results back.
  
  Migration: replace `mkdir`/`writeFile` calls in a hook with returned entries, and drop `outDir` from the destructured context.
  
  ```ts
  // before
  async build({ snapshot, outDir }) {
    await mkdir(join(outDir, "acme"), { recursive: true });
    await writeFile(join(outDir, "acme", "manifest.json"), JSON.stringify(snapshot));
    return ["acme/manifest.json"];
  }
  // after
  build({ snapshot }) {
    return [{ path: "acme/manifest.json", content: JSON.stringify(snapshot) }];
  }
  ```
  
  ### @crustjs/crust
  
  `crust build` records each `bin` entry's Build Report under `build` in `.crust/manifest.json` (`build.<command>.extensions[].files`), so the manifest lists exactly which files every Extension produced. The field is absent under `--no-validate`, which skips the hooks. The build summary no longer prints `ran (artifacts not reported)`. Since hooks cannot produce symlinks anymore, multi-entry artifact merging no longer copies symlinks.
  
  ### @crustjs/man
  
  The `man()` build hook returns the rendered page instead of writing it. `writeManPage()` is unchanged as a standalone render-and-write helper.
  
  ### @crustjs/skills
  
  The `skill()` build hook returns rendered skill files instead of writing them. `writeSkills()` and `writeSkillsFromSnapshot()` are unchanged: they still replace the dedicated `skills` output directory.
  
  ### @crustjs/extensions
  
  The `completion()` build hook returns the three shell scripts instead of writing them. The runtime `completion <shell> --output-dir` command still writes all three files.

### Patch Changes

- [#396](https://github.com/chenxin-yan/crust/pull/396) [`015bcdb`](https://github.com/chenxin-yan/crust/commit/015bcdb1e9ca9285d3029794c573bb3f3ea3aa73) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Validate package identity before clearing build staging and preflight publish metadata, canonical containment, and directory uniqueness before invoking npm. Reject unexpected artifact links and nonregular files, case-insensitive cross-entry collisions, and malformed or legacy Build Reports. Core, tooling, and build-hook Extensions must use the coordinated pure-return build API; no legacy writer compatibility is added.

- [#396](https://github.com/chenxin-yan/crust/pull/396) [`015bcdb`](https://github.com/chenxin-yan/crust/commit/015bcdb1e9ca9285d3029794c573bb3f3ea3aa73) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Reject duplicate staged package identities and case-only artifact directory aliases before publishing or completing builds. Validate subprocess report IDs and require reported paths to name contained regular files without treating reports as a complete side-effect inventory.
- Updated dependencies [[`c15d855`](https://github.com/chenxin-yan/crust/commit/c15d855b43d55605a310719c63f50d89c23a416d), [`955f85c`](https://github.com/chenxin-yan/crust/commit/955f85c130400c7c8d0e63efa9b16807482dba3e), [`e450975`](https://github.com/chenxin-yan/crust/commit/e450975f70d9dffda5fe068b55d56c48eb17ab44), [`015bcdb`](https://github.com/chenxin-yan/crust/commit/015bcdb1e9ca9285d3029794c573bb3f3ea3aa73), [`33cd937`](https://github.com/chenxin-yan/crust/commit/33cd93792366803f2b33fac16fc4ab99057f9b0b), [`015bcdb`](https://github.com/chenxin-yan/crust/commit/015bcdb1e9ca9285d3029794c573bb3f3ea3aa73), [`19c99e7`](https://github.com/chenxin-yan/crust/commit/19c99e77ffcff792527064354b2c5b9d756c51df), [`015bcdb`](https://github.com/chenxin-yan/crust/commit/015bcdb1e9ca9285d3029794c573bb3f3ea3aa73), [`015bcdb`](https://github.com/chenxin-yan/crust/commit/015bcdb1e9ca9285d3029794c573bb3f3ea3aa73), [`015bcdb`](https://github.com/chenxin-yan/crust/commit/015bcdb1e9ca9285d3029794c573bb3f3ea3aa73), [`015bcdb`](https://github.com/chenxin-yan/crust/commit/015bcdb1e9ca9285d3029794c573bb3f3ea3aa73), [`9961a9b`](https://github.com/chenxin-yan/crust/commit/9961a9ba254ba1b58746ea0c6e8b43c76a9268e3), [`9961a9b`](https://github.com/chenxin-yan/crust/commit/9961a9ba254ba1b58746ea0c6e8b43c76a9268e3), [`1a919d7`](https://github.com/chenxin-yan/crust/commit/1a919d773f592cab65afd8d8f437c7947016523d)]:
  - @crustjs/core@0.3.0
  - @crustjs/extensions@0.3.0
  - @crustjs/style@0.3.2

## 0.2.1

### Patch Changes

- [#371](https://github.com/chenxin-yan/crust/pull/371) [`d103a76`](https://github.com/chenxin-yan/crust/commit/d103a7688dd3240c913596e46f6100b772ded80d) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Raise the supported Bun floor to 1.4.0.
  
  Every package now declares `engines.bun` as `>=1.4.0`, and Bun 1.3 is no longer tested. Bun 1.4 ships a single x64 binary, which is what lets `crust build` use the canonical `bun-linux-x64` and `bun-windows-x64` target names.

- [#369](https://github.com/chenxin-yan/crust/pull/369) [`aea775a`](https://github.com/chenxin-yan/crust/commit/aea775a54ae0a891e9ef7547171aadcd3e0abe17) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Add musl Linux targets and drop the legacy `-baseline` target names.
  
  - `bun-linux-x64-musl` and `bun-linux-arm64-musl` join the default Bun target set. `--package` stages them as `<name>-linux-x64-musl` / `<name>-linux-arm64-musl` and writes an npm `libc` field on every Linux platform package, so npm and pnpm download only the glibc or musl package that matches the host. The generated Node launcher and shell resolver detect musl (Alpine, Void, …) and select the matching binary.
  - `bun-linux-x64-baseline` and `bun-windows-x64-baseline` are replaced by `bun-linux-x64` and `bun-windows-x64`; Bun 1.4 ships one x64 binary and treats the suffix as a legacy alias. Binary filenames lose the suffix (`my-cli-bun-linux-x64-baseline` → `my-cli-bun-linux-x64`), and the old target names are rejected.
  - The shell resolver written by multi-target builds is POSIX `sh`, so it runs on Alpine without Bash.
  
  ```sh
  # before
  crust build --target bun-linux-x64-baseline
  # after
  crust build --target bun-linux-x64 --target bun-linux-x64-musl
  ```
  
  Bun's musl executables load `libstdc++` and `libgcc` dynamically; bare Alpine images need `apk add libstdc++ libgcc`.

- [#370](https://github.com/chenxin-yan/crust/pull/370) [`0f43a93`](https://github.com/chenxin-yan/crust/commit/0f43a93aeade7a354d40540a2c08b1af7555e462) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `crust build` gains a repeatable `--bun-plugin <specifier>` flag that loads Bun bundler plugins from your project (default export) for Bun standalone and Node builds — for example `crust build --bun-plugin @opentui/solid/bun-plugin` compiles OpenTUI Solid apps. Deno builds reject the flag.
  
  Compiled executables no longer load the `bunfig.toml` of the directory they start in (`--no-compile-autoload-bunfig`), so a project `preload` such as `@opentui/solid/preload` can no longer crash your binary — or `crust` itself — before your code runs. `.env` autoloading is unchanged.
  
  Without a separate `bun` on `PATH`, `crust build` on arm64 hosts refuses a build whose targets include the host's own target (e.g. `bun-darwin-arm64` on Apple silicon): Bun would compile it by copying the running `crust` executable onto itself and emit a binary that crashes on start. The error names the other targets so you can rerun with explicit `--target`; install Bun to build the host target. On x64 hosts the same target is compiled through Bun's `-baseline` alias, which Bun downloads clean, so it builds without Bun installed.

## 0.2.0

### Minor Changes

- [#360](https://github.com/chenxin-yan/crust/pull/360) [`0b0aeca`](https://github.com/chenxin-yan/crust/commit/0b0aecaed104b6ee548ae01f589c71c44a2eb9bc) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Attribute files returned by Extension build hooks to their Extension ids, transport the Build Report to `crust build`, and print a concise per-hook artifact summary before compilation.

- [#307](https://github.com/chenxin-yan/crust/pull/307) [`e3b196a`](https://github.com/chenxin-yan/crust/commit/e3b196a0d300790b95e9417324b05ae2371d24ce) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Extension build hooks, multi-runtime builds, and snapshot-based man pages.
  
  - `crust build` runs registered Extension build hooks in registration order, refreshing the root snapshot between hooks. `--no-validate` skips entry preparation and all hooks. Entries that never reach `await app.execute()` now fail with a missing-snapshot error instead of passing validation vacuously; use `--no-validate` if intentional.
  - Choose Bun, Deno, or Node with `--runtime` or package.json's `crust.runtime`. Deno produces standalone executables with all permissions (`-A`); `--package`, `--minify`, and `--env-file` are unsupported. Node produces one executable JavaScript bundle with a Node shebang; `--target` and `--package` are unsupported.
  - `--target` requires canonical compiler names. Replace `linux-x64`/`darwin-arm64` with `bun-linux-x64-baseline`/`bun-darwin-arm64`; Deno uses triples such as `aarch64-apple-darwin`. Unknown targets suggest canonical spellings.
  - `crust build --package` stages every top-level artifact directory emitted by hooks; `bin` is reserved for npm executables. License copying selects the first existing `LICENSE`, `LICENSE.md`, `LICENCE`, or `LICENCE.md`, including it in root and platform packages.
  - Windows `.cmd`/`.bat` subprocess shims run through the platform shell, allowing builds under Node's CVE-2024-27980 hardening.
  - `@crustjs/man` adds the build-only `man(options?)` Extension and `ManOptions`. It writes `<outdir>/man/<name>.<section>`; section defaults to 1, with `name`/`section` overrides. For custom pipelines, migrate `writeManPage({ app, ... })` to `writeManPage({ root: await app.snapshot(), ... })`; `argv` and `logWarnings` options are removed. `renderManPageMdoc()` now takes a `CommandSnapshot` as `root` instead of `CommandNode`.

- [#307](https://github.com/chenxin-yan/crust/pull/307) [`e3b196a`](https://github.com/chenxin-yan/crust/commit/e3b196a0d300790b95e9417324b05ae2371d24ce) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Update runtime compatibility and package builds.
  
  - Libraries support Bun 1.3.14+, Node.js 22+, and Deno 2.8+ (`engines` updated). Context disposal includes a fallback for runtimes without `AsyncDisposableStack`, including Node 22/23. The `crust` build CLI remains Bun tooling; its npm distribution ships standalone executables with Bun embedded.
  - Published packages no longer depend on `@crustjs/utils`; its helpers are bundled. `@crustjs/store` also drops `@standard-schema/spec`. Library packages and `create-crust` are marked `sideEffects: false` for bundlers.
  - Packages shipping declarations declare an optional TypeScript `^7.0.0` peer; builder inference is supported on TypeScript 7. JavaScript consumers are unaffected by this compiler requirement.

## 0.0.24

### Patch Changes

- 9db2613: Make build-validation mode safe for in-process callers.

  `Crust.execute()` no longer calls `process.exit()` when only
  `CRUST_INTERNAL_VALIDATE_ONLY=1` is set — it now runs the validation
  pipeline, surfaces errors via stderr and `process.exitCode`, and returns
  like the rest of `.execute()`'s error paths. Process termination is
  opt-in via the new `CRUST_INTERNAL_VALIDATE_FORCE_EXIT=1` env var, which
  `crust build`'s `validateEntrypoint()` sets on its spawned subprocess.

  For end users there is no change: `crust build` now sets both env vars on
  its validation subprocess, preserving the existing behavior of skipping
  entrypoint code after `await app.execute()` during the build check.
  Tests and embedders that need to exercise the validation pipeline can
  now do so without being terminated.

## 0.0.23

### Patch Changes

- f457387: Prefer spawning real `bun build --compile` over in-process `Bun.build()` to avoid standalone compiler failures on some host/target combinations.
  - Add `resolveBunBuildRunner()` to prefer the real Bun binary on PATH, falling back to `process.execPath` with `BUN_BE_BUN=1` only when needed
  - Update `execBuild()` to always use subprocess compilation instead of the programmatic API
  - Improve error reporting by surfacing both stdout and stderr from failed builds
  - Add unit tests for the new runner resolution logic
  - Update documentation to reflect the new build behavior

## 0.0.22

### Patch Changes

- 662c53c: migrate to use js resolver instead of shell resolver so that it will expose single entry point

## 0.0.21

### Patch Changes

- 1433928: Add `--env-file` flag to `crust build` for loading environment files at build time. Public env vars (PUBLIC\_\*) are automatically inlined as build-time constants.
- 86e09aa: Rename `--distribute` build flag to `--package` across CLI, templates, and docs

## 0.0.20

### Patch Changes

- a69c4d9: Add per-platform npm distribution workflow with `crust build --distribute` and `crust publish` commands. The build command now supports `--distribute` and `--stage-dir` flags to stage per-OS/arch npm packages with platform-specific binaries and shell/cmd resolvers. The new `publish` command publishes staged packages in dependency order. Updated `create-crust` binary distribution template to use the new distribute/publish workflow.

## 0.0.19

### Patch Changes

- 38cdb75: Fix Windows ARM64 binary never selected in .cmd resolver due to CMD parse-time variable expansion

## 0.0.18

### Patch Changes

- 254b262: Add Windows ARM64 support to `crust build` and update distribution outputs.
  - `crust build` now supports `windows-arm64` (`bun-windows-arm64`) as a compile target.
  - Windows resolver generation now selects the correct binary for ARM64 and x64 hosts.
  - Binary distribution templates and package metadata now explicitly include resolver files and compiled binaries.
  - Build docs were updated to include the new Windows ARM64 target and output artifact.

## 0.0.17

### Patch Changes

- Updated dependencies [9f81bcc]
- Updated dependencies [72ea166]
- Updated dependencies [7dc9ede]
  - @crustjs/core@0.0.11
  - @crustjs/plugins@0.0.14

## 0.0.16

### Patch Changes

- Updated dependencies [1715c81]
  - @crustjs/plugins@0.0.13

## 0.0.15

### Patch Changes

- 96ca6b2: Adopt the new builder-style command API across core and official packages, including inherited flags, lifecycle hooks, plugin usage, and command metadata improvements. Update related tooling, templates, and documentation to align with the new command authoring flow.
- Updated dependencies [96ca6b2]
  - @crustjs/core@0.0.10
  - @crustjs/plugins@0.0.12

## 0.0.14

### Patch Changes

- cae6ea2: Add `updateNotifierPlugin` to `@crustjs/plugins`. The plugin checks the npm registry for newer versions of your package and displays a non-blocking update notice after command execution. It is non-persistent by default, supports optional cache adapters (including `@crustjs/store`) for cross-run caching and dedupe, and uses package-manager-aware update commands with override support. Adopted in the `crust` CLI and the `create-crust` scaffold template by default.
- Updated dependencies [cae6ea2]
  - @crustjs/plugins@0.0.11

## 0.0.13

### Patch Changes

- a1f233e: Enable minification for all package builds, reducing bundle sizes by ~27%. Also shorten error messages in `@crustjs/core` for smaller output.
- e3624b2: Add pre-compile validation to `crust build`. Before compiling, the build command now spawns your entry file in a validation-only subprocess to check the full command tree (including plugin-injected flags and subcommands) for definition errors such as flag alias collisions and reserved `no-` prefix misuse. Disable with `--no-validate`.
- Updated dependencies [a1f233e]
- Updated dependencies [e3624b2]
  - @crustjs/core@0.0.9
  - @crustjs/plugins@0.0.10
  - @crustjs/style@0.0.4

## 0.0.12

### Patch Changes

- Updated dependencies [384e2a9]
  - @crustjs/core@0.0.8
  - @crustjs/plugins@0.0.9

## 0.0.11

### Patch Changes

- Updated dependencies [1364768]
  - @crustjs/core@0.0.7
  - @crustjs/plugins@0.0.8

## 0.0.10

### Patch Changes

- Updated dependencies [fe4d64d]
  - @crustjs/plugins@0.0.7

## 0.0.9

### Patch Changes

- 2d05fb1: Fix shell resolver failing to locate prebuilt binaries when invoked via symlink (e.g. from `node_modules/.bin/`). The resolver now follows symlinks to resolve the real script directory before looking up platform binaries.

## 0.0.8

### Patch Changes

- 8c11cd0: Replace `Bun.spawn` with programmatic `Bun.build()` API for compilation, enabling self-compiled standalone crust binaries that can compile user CLIs without a separate Bun installation. Add `--outdir/-d` flag for configurable output directory. Update resolver shebang to `#!/usr/bin/env bash`.

## 0.0.7

### Patch Changes

- b415f81: **BREAKING:** Remove re-exports from `@crustjs/crust` — it is now a CLI-only package.

  `@crustjs/crust` no longer re-exports APIs from `@crustjs/core` and `@crustjs/plugins`. It now provides only the `crust` CLI binary (e.g., `crust build`) and should be installed as a dev dependency. Import framework APIs directly from `@crustjs/core` and `@crustjs/plugins` instead.

  Migration: replace `import { defineCommand, runMain, helpPlugin } from "@crustjs/crust"` with `import { defineCommand, runMain } from "@crustjs/core"` and `import { helpPlugin } from "@crustjs/plugins"`. Move `@crustjs/crust` to `devDependencies` and add `@crustjs/core` + `@crustjs/plugins` to `dependencies`.

- 3b00b1d: Add `--resolver` (`-r`) flag to `crust build` for customizing the resolver script filename. Defaults to `cli` instead of `<name>.js`.
- 717180a: Replace Node.js resolver with POSIX shell script and Windows `.cmd` batch file for multi-target builds. The resolver no longer requires Node.js or Bun to dispatch to the correct platform binary.

## 0.0.6

### Patch Changes

- Updated dependencies [8c23587]
  - @crustjs/core@0.0.6
  - @crustjs/plugins@0.0.6

## 0.0.5

### Patch Changes

- 8e0b48a: Fix published package metadata containing unresolved workspace and catalog protocols by switching to bun publish
- Updated dependencies [8e0b48a]
  - @crustjs/core@0.0.5
  - @crustjs/plugins@0.0.5

## 0.0.4

### Patch Changes

- dcc258c: switch to use literal string for flags and args types
- Updated dependencies [115d396]
- Updated dependencies [9b951e9]
- Updated dependencies [bdd101f]
- Updated dependencies [dcc258c]
  - @crustjs/core@0.0.4
  - @crustjs/plugins@0.0.4

## 0.0.3

### Patch Changes

- Update domain to crustjs.com, update dependencies, add homepage, and remove flaky cross-compilation tests
- Updated dependencies
  - @crustjs/core@0.0.3
  - @crustjs/plugins@0.0.3
