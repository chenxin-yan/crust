# create-crust

## 0.17.0

### Patch Changes

- [#1131](https://github.com/chenxin-yan/crust/pull/1131) [`7cf3648`](https://github.com/chenxin-yan/crust/commit/7cf3648de13e7eae2f50fa0c3b691653d54aa1ff) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Count monthly activity only for `crust` outside CI and include the first reported CLI version that month. `create-crust` reports successful project creation only.

- [#1123](https://github.com/chenxin-yan/crust/pull/1123) [`83d166b`](https://github.com/chenxin-yan/crust/commit/83d166ba47e0a4301ea7c491976f8cd3fc373f7a) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - New projects return greeting data from the action and format it with `.print()`. The terminal greeting stays the same. The starter tests cover both the typed result and the terminal output.
- Updated dependencies [[`301e174`](https://github.com/chenxin-yan/crust/commit/301e174774853bbe5138d3482212455ae58d605e), [`f8cb327`](https://github.com/chenxin-yan/crust/commit/f8cb3275afa99ea4f60ca0beaf5f2d1a78ca2180), [`a191c19`](https://github.com/chenxin-yan/crust/commit/a191c192939b19445f5f4735690bb0d4e0039d1b), [`3021c51`](https://github.com/chenxin-yan/crust/commit/3021c51a09f43d1d7af70bea198353601168a3f3), [`7cf3648`](https://github.com/chenxin-yan/crust/commit/7cf3648de13e7eae2f50fa0c3b691653d54aa1ff), [`7adf929`](https://github.com/chenxin-yan/crust/commit/7adf92954dd6e29b7b7a3176e01a4809d6e49d45), [`5fa0d55`](https://github.com/chenxin-yan/crust/commit/5fa0d550e6a271d81c94757f6b4812f5adcb071f), [`71e88c6`](https://github.com/chenxin-yan/crust/commit/71e88c6fe18bf2798983b46dfc34fe6494931674), [`19cb12b`](https://github.com/chenxin-yan/crust/commit/19cb12b3a00015c98d793d414fc4dca95a1c9b2d), [`e97bf59`](https://github.com/chenxin-yan/crust/commit/e97bf59e7baff614146c98214258a27dd27fb6fd)]:
  - @crustjs/cli@0.17.0
  - crustjs@0.17.0
  - @crustjs/utils@0.7.0
  - @crustjs/create@0.4.5
  - @crustjs/progress@0.4.4
  - @crustjs/prompts@0.7.3

## 0.16.0

### Patch Changes

- Updated dependencies [[`c31b73d`](https://github.com/chenxin-yan/crust/commit/c31b73d6760d6d834aa4776571cddcfa253af4e6), [`6c716d5`](https://github.com/chenxin-yan/crust/commit/6c716d5619412f5fa4a5ba6d4cc677fc9ec44527), [`e890056`](https://github.com/chenxin-yan/crust/commit/e89005611741ce0603339adc7ae472f38c0d8271), [`72aa557`](https://github.com/chenxin-yan/crust/commit/72aa557aae50b559b27fe30384a4800e228f5769), [`8efcb1b`](https://github.com/chenxin-yan/crust/commit/8efcb1b94439f740e724266d506d8a613d27574d), [`9ba47b3`](https://github.com/chenxin-yan/crust/commit/9ba47b3de3efc43a412ee63a52514e4da49b629e)]:
  - @crustjs/cli@0.16.0
  - crustjs@0.16.0
  - @crustjs/utils@0.6.1

## 0.15.1

### Patch Changes

- [#1085](https://github.com/chenxin-yan/crust/pull/1085) [`3e5e0a4`](https://github.com/chenxin-yan/crust/commit/3e5e0a49857505b3efd0f9355613889b91a9a8d7) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - By default, `create-crust` reports successful scaffolds from the first run, including CI. It sends only the initializer version and whether the run was in CI. Outside CI, it shares a monthly activity count with `crust` without sending an installation ID. Set `CRUST_TELEMETRY=0` before running or use `npx @crustjs/cli telemetry disable` to opt out of both tools.
- Updated dependencies [[`3e5e0a4`](https://github.com/chenxin-yan/crust/commit/3e5e0a49857505b3efd0f9355613889b91a9a8d7), [`3532434`](https://github.com/chenxin-yan/crust/commit/3532434d4da078dd1ab6b32f21f3c65b356dcf61), [`85e735b`](https://github.com/chenxin-yan/crust/commit/85e735b26123dfba0838c26cc2e760df6ab63407)]:
  - crustjs@0.15.1
  - @crustjs/cli@0.15.1

## 0.15.0

### Minor Changes

- [#1040](https://github.com/chenxin-yan/crust/pull/1040) [`a49c520`](https://github.com/chenxin-yan/crust/commit/a49c520f925a0f5a62d0f193ee786b4983ceb94b) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Use `defineCommand(name, metadata?)` for both the CLI root and reusable commands. Replace `new Crust(...)` with `defineCommand(...)` and `.command("list", c => c.action(list))` with `.add(defineCommand("list").action(list))`. Use one nonblank token without a leading hyphen for every command name, including the root. Chain methods directly instead of passing a recipe. Use terminal `.defer(c => ...)` only for expensive declarations; copies made with `.as()` share the successful expansion.
  
  `.provide()` supplies a Context to the whole subtree, regardless of registration order. Declare reads with `.use()` on each consuming command, including root actions and Effect handlers. Only consumers parse Context flags. A local provider overrides an ancestor, and explicit providers override Extension defaults. Duplicate providers at the same tier and scope are rejected. Missing dependencies are checked on the assembled command.

### Patch Changes

- [#1063](https://github.com/chenxin-yan/crust/pull/1063) [`28b7764`](https://github.com/chenxin-yan/crust/commit/28b7764eb369e19c0c159d0da10cc56852f286db) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Shorten the generated README and point to the distribution guide for other build targets. The release steps focus on the selected artifact.
- Updated dependencies [[`0216892`](https://github.com/chenxin-yan/crust/commit/021689221c246f6a1487efefddd34f7229e0591f), [`833149f`](https://github.com/chenxin-yan/crust/commit/833149f2906b66d5bdfbab9fce285c46e683e97d), [`28b7764`](https://github.com/chenxin-yan/crust/commit/28b7764eb369e19c0c159d0da10cc56852f286db), [`09b450a`](https://github.com/chenxin-yan/crust/commit/09b450a6a7c96b2c5a08aebc275109397f71dde2), [`4a48bd2`](https://github.com/chenxin-yan/crust/commit/4a48bd2642d6b717128473c1c028605bdf34b8b9), [`28b7764`](https://github.com/chenxin-yan/crust/commit/28b7764eb369e19c0c159d0da10cc56852f286db), [`56a617d`](https://github.com/chenxin-yan/crust/commit/56a617d7ff937e8e6da4db79cfe87b3b6fd373c2), [`b32ed58`](https://github.com/chenxin-yan/crust/commit/b32ed582d1fb01b3beee0da1e6fe8754b96f2255), [`95678b1`](https://github.com/chenxin-yan/crust/commit/95678b11b2c977267c27ce51067f855ef09ff792), [`1685e52`](https://github.com/chenxin-yan/crust/commit/1685e5231cfd97f098e1ce4cfc82930628373898), [`b463401`](https://github.com/chenxin-yan/crust/commit/b463401148592a94b3b73607638a3e40096ec1d8), [`e820984`](https://github.com/chenxin-yan/crust/commit/e820984a70e2a746c16cf0881c30b1cba195877e), [`8f23c3c`](https://github.com/chenxin-yan/crust/commit/8f23c3c24c4926e18a76bf3dc75156079d8e9e9b), [`6f227d9`](https://github.com/chenxin-yan/crust/commit/6f227d9c635074532417af68c02b983d0ae7fd75), [`7ac928b`](https://github.com/chenxin-yan/crust/commit/7ac928bb4ac014e98c4e6dd18435f8c1263366cf), [`a49c520`](https://github.com/chenxin-yan/crust/commit/a49c520f925a0f5a62d0f193ee786b4983ceb94b)]:
  - crustjs@0.15.0
  - @crustjs/create@0.4.4
  - @crustjs/progress@0.4.3
  - @crustjs/prompts@0.7.2
  - @crustjs/cli@0.15.0

## 0.14.2

### Patch Changes

- Updated dependencies [[`5bae64c`](https://github.com/chenxin-yan/crust/commit/5bae64c765f77b4bfc1e3453a67624cec6525419), [`40701db`](https://github.com/chenxin-yan/crust/commit/40701db123ae011da76327dbf7548753ddb83a9f), [`5883ee9`](https://github.com/chenxin-yan/crust/commit/5883ee909e0647a253fbf847e9a64787d9ae9cbe), [`a852710`](https://github.com/chenxin-yan/crust/commit/a852710ddc19a2fd88d2e731e75be9204f5f09ee)]:
  - crustjs@0.14.2
  - @crustjs/cli@0.14.2

## 0.14.1

### Patch Changes

- Updated dependencies [[`ee6148c`](https://github.com/chenxin-yan/crust/commit/ee6148c0c95fa37684faea6b0e8c03f61cba5e68)]:
  - @crustjs/cli@0.14.1
  - crustjs@0.14.1

## 0.14.0

### Patch Changes

- [#1021](https://github.com/chenxin-yan/crust/pull/1021) [`232f55e`](https://github.com/chenxin-yan/crust/commit/232f55ecdecccb2c9cf8180ba6935467151d26e0) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - **Breaking for Node.js binary builds:** The CLI now requires `tsdown` and `@tsdown/exe` 0.23.10. Update both dev dependencies together. New projects use TypeScript 7.1.2 or later in the 7.x series and pin both build packages when targeting Node.js binaries.
- Updated dependencies [[`232f55e`](https://github.com/chenxin-yan/crust/commit/232f55ecdecccb2c9cf8180ba6935467151d26e0), [`232f55e`](https://github.com/chenxin-yan/crust/commit/232f55ecdecccb2c9cf8180ba6935467151d26e0)]:
  - @crustjs/cli@0.14.0
  - crustjs@0.14.0

## 0.13.0

### Minor Changes

- [#1004](https://github.com/chenxin-yan/crust/pull/1004) [`967ed32`](https://github.com/chenxin-yan/crust/commit/967ed3251da46cebbee7a59fdee88948d5eb892b) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Include an inactive GitHub Actions example for Bun binary projects. It builds AOT binaries on matching runners, combines the stages and previews publishing before an optional npm release.

- [#1007](https://github.com/chenxin-yan/crust/pull/1007) [`6846b9c`](https://github.com/chenxin-yan/crust/commit/6846b9c43d4f445642ca75779f284f31181fad63) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - New projects separate local builds from publishing. `build` stages a runtime package or a binary for this machine. Binary projects also get `build:release` for the configured targets. `release` publishes the staged output without rebuilding.
  
  For Bun binaries, choose Bytecode or AOT (experimental, Bun 1.5+) at the prompt or pass `--no-aot` or `--aot`. AOT builds one target per host; use `crust combine` for a multi-platform release.

### Patch Changes

- Updated dependencies [[`209fae8`](https://github.com/chenxin-yan/crust/commit/209fae8820b0a46ed4e3b9532ae9e8631e317062), [`5b70dbb`](https://github.com/chenxin-yan/crust/commit/5b70dbb3442572e1875c1a56944c64ba07bfb33e), [`6846b9c`](https://github.com/chenxin-yan/crust/commit/6846b9c43d4f445642ca75779f284f31181fad63), [`352e20c`](https://github.com/chenxin-yan/crust/commit/352e20c0c6d80368dc31d63dc03ae5b709eefa43), [`46cdd1e`](https://github.com/chenxin-yan/crust/commit/46cdd1e91fce9351fce42181d85a50cc24308682)]:
  - @crustjs/cli@0.13.0
  - @crustjs/prompts@0.7.1
  - crustjs@0.13.0

## 0.12.0

### Minor Changes

- [#997](https://github.com/chenxin-yan/crust/pull/997) [`7a3d218`](https://github.com/chenxin-yan/crust/commit/7a3d2183d81fdd99b690046fe2165c37073fe4e4) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - **Breaking:** Unattended commands no longer accept preselected prompt answers. For `skills`, supply any missing scope, skill and agent choices with `--scope`, `--skill` and `--agent`, or use `--all` for an entire install or uninstall.
  
  For `create-crust`, pass a directory, `--runtime`, `--install` or `--no-install`, and (outside a repository) `--git` or `--no-git`. The runtime still determines the default build output. Overwriting still requires `--overwrite` without a terminal.

### Patch Changes

- Updated dependencies [[`4e42a95`](https://github.com/chenxin-yan/crust/commit/4e42a95fb302559f98c24dd68d3b82c8f1166ce7), [`7a3d218`](https://github.com/chenxin-yan/crust/commit/7a3d2183d81fdd99b690046fe2165c37073fe4e4), [`3a5f0cc`](https://github.com/chenxin-yan/crust/commit/3a5f0cc3a79b3e1d7bc08227c67d5f7c4988ad28), [`7a3d218`](https://github.com/chenxin-yan/crust/commit/7a3d2183d81fdd99b690046fe2165c37073fe4e4), [`c992082`](https://github.com/chenxin-yan/crust/commit/c9920823b7521a88313de27a8cb5409c9ba98085), [`faded4a`](https://github.com/chenxin-yan/crust/commit/faded4a5373b86fbbe8a5e4c7ff9681d50987698), [`642f0d4`](https://github.com/chenxin-yan/crust/commit/642f0d4f04de799f570afcead3802bff1f43365d), [`87256b3`](https://github.com/chenxin-yan/crust/commit/87256b390e23d1b17d0e38e2cfd616e9fe6584d3), [`400b8a1`](https://github.com/chenxin-yan/crust/commit/400b8a1518c4b8a943ba0455c4ca08813eefa43b), [`75ba153`](https://github.com/chenxin-yan/crust/commit/75ba153c03f9409937996ff2093a974c06e88b00)]:
  - crustjs@0.12.0
  - @crustjs/prompts@0.7.0
  - @crustjs/utils@0.6.0
  - @crustjs/cli@0.12.0
  - @crustjs/create@0.4.3
  - @crustjs/progress@0.4.2

## 0.11.0

### Patch Changes

- Updated dependencies [[`71ac790`](https://github.com/chenxin-yan/crust/commit/71ac79022744e6385a43bd97acb93cd86ff227aa), [`047e70f`](https://github.com/chenxin-yan/crust/commit/047e70f90c2fe899fe530c0e944fce40f556155f), [`6d9b961`](https://github.com/chenxin-yan/crust/commit/6d9b9613caf93b40a84158c30720d54166275a6e)]:
  - crustjs@0.11.0
  - @crustjs/cli@0.11.0

## 0.10.0

### Patch Changes

- Updated dependencies [[`c29c479`](https://github.com/chenxin-yan/crust/commit/c29c479b70dc5a0283f666f4e520e2f3232250d6), [`2b3a517`](https://github.com/chenxin-yan/crust/commit/2b3a517da6e1146a1fc0fed59b1346076b26b911)]:
  - crustjs@0.10.0
  - @crustjs/cli@0.10.0

## 0.9.0

### Minor Changes

- [#949](https://github.com/chenxin-yan/crust/pull/949) [`0d7bb51`](https://github.com/chenxin-yan/crust/commit/0d7bb51a75bae394661f4816e22b287fb3c1092d) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - **Breaking:** Install `crustjs` for the framework and `@crustjs/cli` for the build tool. Import Core from `crustjs` and the first-party modules from its subpaths. Update module augmentations and the Effect and MCP integrations together. The `crust` executable and `npm create crust` stay the same.

### Patch Changes

- Updated dependencies [[`0d7bb51`](https://github.com/chenxin-yan/crust/commit/0d7bb51a75bae394661f4816e22b287fb3c1092d), [`da237d0`](https://github.com/chenxin-yan/crust/commit/da237d058ce62bb1aa81f23b331ccaffbdb342b4), [`e45893e`](https://github.com/chenxin-yan/crust/commit/e45893efc43ca98791e0dd9a4d93b6f7ba26f67b), [`e488b6a`](https://github.com/chenxin-yan/crust/commit/e488b6ae632bfd5a986847ce6afe067f2a258bf3), [`6a477a0`](https://github.com/chenxin-yan/crust/commit/6a477a0fbfa231709c57cc4c0fe5a563c4049f59), [`3f05160`](https://github.com/chenxin-yan/crust/commit/3f051602640dfd93066cd7e758b1c483035666ad)]:
  - crustjs@0.9.0
  - @crustjs/cli@0.9.0
  - @crustjs/progress@0.4.1
  - @crustjs/prompts@0.6.0
  - @crustjs/create@0.4.2

## 0.8.1

### Patch Changes

- Updated dependencies [[`6858c6e`](https://github.com/chenxin-yan/crust/commit/6858c6e7dcf368b19314143520f8eaa5c2f0f7ee), [`6b2544b`](https://github.com/chenxin-yan/crust/commit/6b2544b8d483014901a9bad038179b9f7e91015c), [`9945457`](https://github.com/chenxin-yan/crust/commit/9945457de10743f32bf01bad94562e4b87be29d4), [`d2dbf36`](https://github.com/chenxin-yan/crust/commit/d2dbf361c6caa0bf912c1dcbdeab9016aaadfd48), [`fc1d6fb`](https://github.com/chenxin-yan/crust/commit/fc1d6fb1749a5963712d3bdb536c2f6dbb4c44f3), [`3be1d88`](https://github.com/chenxin-yan/crust/commit/3be1d88942060ed8a7accd0892a2cb1d9a9c175f), [`29585a1`](https://github.com/chenxin-yan/crust/commit/29585a1ccc48ecf650137602da40afe02485407b), [`f14d772`](https://github.com/chenxin-yan/crust/commit/f14d772d62bb0b79dd6878d2e05b593d366e0b67), [`d85f3e7`](https://github.com/chenxin-yan/crust/commit/d85f3e7dec1c68956b9e5c6fac8c57d36db4babe), [`2e631ba`](https://github.com/chenxin-yan/crust/commit/2e631babd022648f2415be9f18ab67fdcd036d7d), [`f1a5b87`](https://github.com/chenxin-yan/crust/commit/f1a5b87ad1ea56f6a0124c0fdaef65678e551357), [`cb3a100`](https://github.com/chenxin-yan/crust/commit/cb3a10025c80df9dd3b9ae360b65f017e2115881), [`f8c8bef`](https://github.com/chenxin-yan/crust/commit/f8c8bef6c02beb1f6c21b68404cd6c429a98eee7), [`99c2286`](https://github.com/chenxin-yan/crust/commit/99c2286f72fdb5d8b44c45d1b6e8cb419cf46eb2), [`162ea07`](https://github.com/chenxin-yan/crust/commit/162ea07e7f075a453dac25d5a9279ebf78534fb2), [`6fda98b`](https://github.com/chenxin-yan/crust/commit/6fda98b4046d0954e06bc5b9caab3d2aef05b932), [`690ac46`](https://github.com/chenxin-yan/crust/commit/690ac46744d5f29e003645e00451faac40a19194), [`0d184af`](https://github.com/chenxin-yan/crust/commit/0d184afbab9b0142dc117ca4578c2cd5d878d42c)]:
  - @crustjs/crust@0.8.1
  - @crustjs/core@0.8.1
  - @crustjs/extensions@0.8.1
  - @crustjs/utils@0.5.1
  - @crustjs/prompts@0.5.0
  - @crustjs/testing@0.3.0

## 0.8.0

### Minor Changes

- [#880](https://github.com/chenxin-yan/crust/pull/880) [`46eed9d`](https://github.com/chenxin-yan/crust/commit/46eed9daf996873d0539f9875f38ce736a0ca323) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - **Breaking:** `create-crust` refuses a project directory whose name npm refuses for a new package, such as `MyCLI` or `http`, before it asks anything or writes a file, and suggests a name to use instead. The directory name becomes the package name, which `crust build` requires npm to accept. This applies to the directory argument, the prompt, and `.`: pass a directory whose name npm accepts, such as `my-cli`, or rename the folder before running `create-crust .` in it.

### Patch Changes

- [#782](https://github.com/chenxin-yan/crust/pull/782) [`f8e65c6`](https://github.com/chenxin-yan/crust/commit/f8e65c63d4bcbf342d93e6510993d77a1cd89a71) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `create-crust --help` and `--version` start over a third faster: prompts and scaffolding load only when a project is created. The `eta` dependency is gone; the README template only ever substituted values.

- [#880](https://github.com/chenxin-yan/crust/pull/880) [`46eed9d`](https://github.com/chenxin-yan/crust/commit/46eed9daf996873d0539f9875f38ce736a0ca323) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `create-crust --git` no longer commits files that were in the destination before it scaffolded. In a directory that already held files, it runs `git init` and stages and commits nothing; a new or empty directory still gets the initial commit.

- [#850](https://github.com/chenxin-yan/crust/pull/850) [`fb1802e`](https://github.com/chenxin-yan/crust/commit/fb1802eb9197d0de41126041303512cb1458f39f) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - A Node.js project's `tsconfig.json` now checks the source as Node.js runs it: `module` and `moduleResolution` are `NodeNext` and `erasableSyntaxOnly` is on, as in the Quick Start's manual setup. `tsc` used to accept an import without its file extension and syntax Node.js cannot strip, such as an `enum`, which then failed in `dev`, in `test` and through the linked command.
  
  Scaffolded projects also change in three smaller ways:
  
  - A Bun project declares `engines.bun` (`>=1.4.0`), as a Node.js project declares `engines.node`.
  - `@types/bun` is `^1.4.0` instead of `latest`.
  - `src/app.ts` reads its description from `package.json`, where it was written a second time.

- [#830](https://github.com/chenxin-yan/crust/pull/830) [`e0a9fd1`](https://github.com/chenxin-yan/crust/commit/e0a9fd1797d1351f443359bdff3f75fb54d7af20) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - The `crust` and `create-crust` CLIs use more of Crust's own Extensions.
  
  - **`crust`:**
    - `crust build --json` prints the build result as one line of JSON on stdout, `{ "stageDir", "artifacts", "reports" }`, and sends progress to stderr. The `build` command now returns what `build()` resolves to.
    - `crust completion <shell>` prints a tab-completion script for bash, zsh, fish, or PowerShell.
    - `crust skills install` links a skill that teaches a coding agent the `crust` commands. The packages also ship man pages.
    - On a terminal, `crust publish` sends what `npm publish` prints to stderr, so stdout carries only the command's own lines and, with `--json`, nothing else.
  - **`create-crust`:**
    - A mistyped flag is answered with the closest one: `Unknown flag "--runtme". Did you mean "--runtime"?`
    - The closing `Next steps:` block comes from `nextSteps()`, so it is written to stderr and stdout ends with `Created <name>!`.

- [#833](https://github.com/chenxin-yan/crust/pull/833) [`545b6a1`](https://github.com/chenxin-yan/crust/commit/545b6a1b5a6b30e1beb3c2ae51636eb2bf5294f2) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - **Breaking:** `@crustjs/crust` no longer depends on `tsdown` and `@tsdown/exe`, which build Node.js binaries. `crust build` uses the project's own copies.
  
  - **Node.js binary projects:** add both to `devDependencies` at the exact versions the build asks for. Without them, or with other versions, the build stops before it replaces `.crust/` and prints the versions to install.
  - **Every other project:** installing `@crustjs/crust` no longer downloads tsdown and its native bundler, about 29 MB on Linux x64. It also installs with npm older than 11.6, which crashes on any package that depends on tsdown 0.23.8.
  - **`create-crust`:** a project created with `--runtime node --artifact binary` lists both packages in `devDependencies`.
- Updated dependencies [[`0f39a63`](https://github.com/chenxin-yan/crust/commit/0f39a637928ca8cc761ece3259d377cb809da749), [`2c94b7a`](https://github.com/chenxin-yan/crust/commit/2c94b7a708f067fea0abadab381d05d681c501f6), [`c39d1a2`](https://github.com/chenxin-yan/crust/commit/c39d1a289b6105dd052084e3982854df1958dd00), [`829fd90`](https://github.com/chenxin-yan/crust/commit/829fd90e8af04507b61442d2bc8ddc67ba37d1de), [`4d77b2d`](https://github.com/chenxin-yan/crust/commit/4d77b2d97595545886fe093766cc7c43feb8a160), [`2c94b7a`](https://github.com/chenxin-yan/crust/commit/2c94b7a708f067fea0abadab381d05d681c501f6), [`d4d601e`](https://github.com/chenxin-yan/crust/commit/d4d601e82e029e4bec3b49309d938c4e7f497674), [`384951a`](https://github.com/chenxin-yan/crust/commit/384951aa2242c319c5a94e8632522009602ef3c0), [`66ca27b`](https://github.com/chenxin-yan/crust/commit/66ca27b35a4635bc33af04ea3f178b8f1d7033c2), [`66ca27b`](https://github.com/chenxin-yan/crust/commit/66ca27b35a4635bc33af04ea3f178b8f1d7033c2), [`66ca27b`](https://github.com/chenxin-yan/crust/commit/66ca27b35a4635bc33af04ea3f178b8f1d7033c2), [`d4d601e`](https://github.com/chenxin-yan/crust/commit/d4d601e82e029e4bec3b49309d938c4e7f497674), [`d4d601e`](https://github.com/chenxin-yan/crust/commit/d4d601e82e029e4bec3b49309d938c4e7f497674), [`d4d601e`](https://github.com/chenxin-yan/crust/commit/d4d601e82e029e4bec3b49309d938c4e7f497674), [`dd3950b`](https://github.com/chenxin-yan/crust/commit/dd3950b218d38fd59bedb81f435d25ea90af99a5), [`d4d601e`](https://github.com/chenxin-yan/crust/commit/d4d601e82e029e4bec3b49309d938c4e7f497674), [`047fc12`](https://github.com/chenxin-yan/crust/commit/047fc123becf6f7f109291a6792065037adc4cf9), [`7396214`](https://github.com/chenxin-yan/crust/commit/7396214126d3fa7f5034f2da3d473d06e50d9a77), [`075231f`](https://github.com/chenxin-yan/crust/commit/075231ff6927040c4afa4dd418674e82e25edbc5), [`acb7e2c`](https://github.com/chenxin-yan/crust/commit/acb7e2c6aee236653964107a833368ffe66ced44), [`f98ca6b`](https://github.com/chenxin-yan/crust/commit/f98ca6b2299874d3ed8192f6756fd4390dfbc99c), [`d4d601e`](https://github.com/chenxin-yan/crust/commit/d4d601e82e029e4bec3b49309d938c4e7f497674), [`075231f`](https://github.com/chenxin-yan/crust/commit/075231ff6927040c4afa4dd418674e82e25edbc5), [`a771665`](https://github.com/chenxin-yan/crust/commit/a7716652cf381a9cbd15d5537c43a4c7bf2b25e6), [`09f9b8c`](https://github.com/chenxin-yan/crust/commit/09f9b8c3bed95f730d702116343473b0d8e3da26), [`c39d1a2`](https://github.com/chenxin-yan/crust/commit/c39d1a289b6105dd052084e3982854df1958dd00), [`c39d1a2`](https://github.com/chenxin-yan/crust/commit/c39d1a289b6105dd052084e3982854df1958dd00), [`09f9b8c`](https://github.com/chenxin-yan/crust/commit/09f9b8c3bed95f730d702116343473b0d8e3da26), [`b43638a`](https://github.com/chenxin-yan/crust/commit/b43638ac67426ca147349e826c4fea299bd1a04f), [`384951a`](https://github.com/chenxin-yan/crust/commit/384951aa2242c319c5a94e8632522009602ef3c0), [`abc6b07`](https://github.com/chenxin-yan/crust/commit/abc6b07629d2eda6631b794a3806847b1ed7c815), [`81f1c9c`](https://github.com/chenxin-yan/crust/commit/81f1c9c6a7f3b1d9e36803b650e54b765a9c51db), [`70c32ea`](https://github.com/chenxin-yan/crust/commit/70c32eaa51a9e6178b4d2261a02e5cfb596e4b1e), [`15c3481`](https://github.com/chenxin-yan/crust/commit/15c3481a59d578dea5e40afe18f3ce8e2e71c6f8), [`acb7e2c`](https://github.com/chenxin-yan/crust/commit/acb7e2c6aee236653964107a833368ffe66ced44), [`b43638a`](https://github.com/chenxin-yan/crust/commit/b43638ac67426ca147349e826c4fea299bd1a04f), [`46eed9d`](https://github.com/chenxin-yan/crust/commit/46eed9daf996873d0539f9875f38ce736a0ca323), [`8bce858`](https://github.com/chenxin-yan/crust/commit/8bce858ab2a8d1c8bb387e807085476ba6a33f7d), [`a918385`](https://github.com/chenxin-yan/crust/commit/a918385c72c785e09ffa6031cd073c99ccdfe103), [`df3c854`](https://github.com/chenxin-yan/crust/commit/df3c85476c54c6cce92a319b961687edd95f7c1f), [`002d741`](https://github.com/chenxin-yan/crust/commit/002d741f3927292b79eb7d92c0da99106d852235), [`df5bfb1`](https://github.com/chenxin-yan/crust/commit/df5bfb198ebeb3e69dabbce42dda7f7b989fdbd6), [`b43638a`](https://github.com/chenxin-yan/crust/commit/b43638ac67426ca147349e826c4fea299bd1a04f), [`b43638a`](https://github.com/chenxin-yan/crust/commit/b43638ac67426ca147349e826c4fea299bd1a04f), [`46eed9d`](https://github.com/chenxin-yan/crust/commit/46eed9daf996873d0539f9875f38ce736a0ca323), [`b43638a`](https://github.com/chenxin-yan/crust/commit/b43638ac67426ca147349e826c4fea299bd1a04f), [`b43638a`](https://github.com/chenxin-yan/crust/commit/b43638ac67426ca147349e826c4fea299bd1a04f), [`bcb3ac7`](https://github.com/chenxin-yan/crust/commit/bcb3ac7e20a7c5bc45718832329dceff0b11ef46), [`1468903`](https://github.com/chenxin-yan/crust/commit/14689038fff58221108ac05666bfa093ac3e1492), [`f8e65c6`](https://github.com/chenxin-yan/crust/commit/f8e65c63d4bcbf342d93e6510993d77a1cd89a71), [`e0a9fd1`](https://github.com/chenxin-yan/crust/commit/e0a9fd1797d1351f443359bdff3f75fb54d7af20), [`69c13eb`](https://github.com/chenxin-yan/crust/commit/69c13ebfd9e1fe981d453aba765566442ba45ee0), [`7aae764`](https://github.com/chenxin-yan/crust/commit/7aae764e3128247d040805d8fcd91373fc7ff49f), [`833cb22`](https://github.com/chenxin-yan/crust/commit/833cb22c6c93fd5b5235c5b826ec23af71fbbafb), [`bf196c7`](https://github.com/chenxin-yan/crust/commit/bf196c7effa2c5c0072a74dc25e0bf41f37a663f), [`047fc12`](https://github.com/chenxin-yan/crust/commit/047fc123becf6f7f109291a6792065037adc4cf9), [`acb7e2c`](https://github.com/chenxin-yan/crust/commit/acb7e2c6aee236653964107a833368ffe66ced44), [`f8e65c6`](https://github.com/chenxin-yan/crust/commit/f8e65c63d4bcbf342d93e6510993d77a1cd89a71), [`c39d1a2`](https://github.com/chenxin-yan/crust/commit/c39d1a289b6105dd052084e3982854df1958dd00), [`93537dc`](https://github.com/chenxin-yan/crust/commit/93537dc988166c029c3b421099021d499a0f0561), [`79ffe51`](https://github.com/chenxin-yan/crust/commit/79ffe51b62e0380f22fcf995748d2144d1e378ae), [`f98ca6b`](https://github.com/chenxin-yan/crust/commit/f98ca6b2299874d3ed8192f6756fd4390dfbc99c), [`4e4ce62`](https://github.com/chenxin-yan/crust/commit/4e4ce6266485e2a9a278f932961542c714527b67), [`0f39a63`](https://github.com/chenxin-yan/crust/commit/0f39a637928ca8cc761ece3259d377cb809da749), [`e4f1340`](https://github.com/chenxin-yan/crust/commit/e4f134040db3dad0c957cf437939c3a38ef30ed9), [`e4f1340`](https://github.com/chenxin-yan/crust/commit/e4f134040db3dad0c957cf437939c3a38ef30ed9), [`551430b`](https://github.com/chenxin-yan/crust/commit/551430b93a5a3fb4331fa0c1898a280d21498e6c), [`c39d1a2`](https://github.com/chenxin-yan/crust/commit/c39d1a289b6105dd052084e3982854df1958dd00), [`545b6a1`](https://github.com/chenxin-yan/crust/commit/545b6a1b5a6b30e1beb3c2ae51636eb2bf5294f2), [`c39d1a2`](https://github.com/chenxin-yan/crust/commit/c39d1a289b6105dd052084e3982854df1958dd00), [`9598b12`](https://github.com/chenxin-yan/crust/commit/9598b123474edda00f32556ecb1df1e8a4784a54), [`0dd84f0`](https://github.com/chenxin-yan/crust/commit/0dd84f0c9e5a6e7e9092aaa8d6862ea249528255), [`bf196c7`](https://github.com/chenxin-yan/crust/commit/bf196c7effa2c5c0072a74dc25e0bf41f37a663f), [`2be6389`](https://github.com/chenxin-yan/crust/commit/2be63898fe2bca7d8287892c9fbfd0e4a2e462a0), [`002d741`](https://github.com/chenxin-yan/crust/commit/002d741f3927292b79eb7d92c0da99106d852235), [`2be6389`](https://github.com/chenxin-yan/crust/commit/2be63898fe2bca7d8287892c9fbfd0e4a2e462a0), [`373a8b9`](https://github.com/chenxin-yan/crust/commit/373a8b9c713ca7e39962e9f890b74b6ecfe544fa), [`fd9c9c8`](https://github.com/chenxin-yan/crust/commit/fd9c9c8e28308c8a14489e039db3f0cc58731c81), [`66ca27b`](https://github.com/chenxin-yan/crust/commit/66ca27b35a4635bc33af04ea3f178b8f1d7033c2), [`1b9d213`](https://github.com/chenxin-yan/crust/commit/1b9d21361b87cdb2de0baefeb17d995b1aa5730c), [`f8e65c6`](https://github.com/chenxin-yan/crust/commit/f8e65c63d4bcbf342d93e6510993d77a1cd89a71), [`f98ca6b`](https://github.com/chenxin-yan/crust/commit/f98ca6b2299874d3ed8192f6756fd4390dfbc99c), [`ca400e1`](https://github.com/chenxin-yan/crust/commit/ca400e1465c81290830160da6b2b4ee534712329), [`e27038e`](https://github.com/chenxin-yan/crust/commit/e27038e54ae30d1a739552018cf4f6f47ba70c50), [`002d741`](https://github.com/chenxin-yan/crust/commit/002d741f3927292b79eb7d92c0da99106d852235), [`69c13eb`](https://github.com/chenxin-yan/crust/commit/69c13ebfd9e1fe981d453aba765566442ba45ee0), [`e4f1340`](https://github.com/chenxin-yan/crust/commit/e4f134040db3dad0c957cf437939c3a38ef30ed9), [`bf196c7`](https://github.com/chenxin-yan/crust/commit/bf196c7effa2c5c0072a74dc25e0bf41f37a663f), [`2c94b7a`](https://github.com/chenxin-yan/crust/commit/2c94b7a708f067fea0abadab381d05d681c501f6), [`2c94b7a`](https://github.com/chenxin-yan/crust/commit/2c94b7a708f067fea0abadab381d05d681c501f6), [`fd9c9c8`](https://github.com/chenxin-yan/crust/commit/fd9c9c8e28308c8a14489e039db3f0cc58731c81), [`f98ca6b`](https://github.com/chenxin-yan/crust/commit/f98ca6b2299874d3ed8192f6756fd4390dfbc99c), [`e4f1340`](https://github.com/chenxin-yan/crust/commit/e4f134040db3dad0c957cf437939c3a38ef30ed9), [`075231f`](https://github.com/chenxin-yan/crust/commit/075231ff6927040c4afa4dd418674e82e25edbc5)]:
  - @crustjs/utils@0.5.0
  - @crustjs/core@0.8.0
  - @crustjs/crust@0.8.0
  - @crustjs/create@0.4.1
  - @crustjs/testing@0.3.0
  - @crustjs/extensions@0.8.0
  - @crustjs/prompts@0.5.0
  - @crustjs/progress@0.4.0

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

### Patch Changes

- [#707](https://github.com/chenxin-yan/crust/pull/707) [`aa64910`](https://github.com/chenxin-yan/crust/commit/aa64910af94f0659c2790fb4ea3a5729852d3520) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Paths now follow one rule everywhere: a relative path resolves against the place it was written.
  
  - A path the user types resolves against the working directory, with a leading `~` as the home directory. That now covers `create-crust [directory]` and its prompt, `completion --output-dir`, `--input @path`, and `api --body @path`, so `--output-dir=~/completions` and `--input @~/args.json` work where they used to name a directory called `~`.
  - `type: "path"` also expands `~\` on Windows.
  - A path passed in code resolves against the working directory, as Node's `fs` does.
  
  **Behavior change:** in `@crustjs/skills`, a relative `sourceDir` (`installSkill()`, `getSkillStatus()`) or `extras` entry (`skills()`, `writeSkills()`) resolves against the working directory. It used to resolve against the nearest `package.json` above the CLI's entry file, which depended on how the CLI was distributed. During `crust build` the working directory is the project root, so `skills({ extras })` is unaffected there. Elsewhere, pass a path under `artifactPath()`, an absolute path, or a `file:` URL.
  
  **Behavior change:** in `@crustjs/create`, a `command` step's relative `cwd` resolves against the directory passed to `runSteps()`, where it used to resolve against the process working directory. `scaffold()` rejects an empty `copy`, and a `copy` URL that is not `file:` fails with `Path URL must use the file: protocol`.
  
  **Behavior change:** the `create-crust` prompt accepts the same directory paths as the positional argument, including `:` and `\`, so a Windows path such as `C:\projects\my-cli` can be typed. Only the basename is checked.
  
  **Behavior change:** `resolveSourceDir()` is removed from `@crustjs/utils/source`. Use `resolvePathLike()` from `@crustjs/utils/path`.

- [#715](https://github.com/chenxin-yan/crust/pull/715) [`920bd71`](https://github.com/chenxin-yan/crust/commit/920bd715368d3abaa65f36c632f0e48954301466) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Generated projects get a test and a `start` script that runs the binary, and the initializer fails when it cannot ask before writing into an existing folder.
  
  - New projects contain `src/app.ts` (the CLI), `src/cli.ts` (runs it), and `src/app.test.ts`, one test of the CLI's output with `captureExecute()` from `@crustjs/testing`, run by the new `test` script (`bun test`, or `node --test` for Node.js).
  - A binary project's `start` script runs the built launcher with Node.js, which runs the binary for this machine. It used to run the launcher with Bun, which drops a `--` argument.
  - Run by path, with no package manager in the environment, the initializer uses the selected runtime's package manager (bun for Bun, npm for Node.js) for installation and the next steps.
  
  **Behavior change:** when the destination exists (or the current directory is not empty) and the prompt cannot be shown (no terminal, or `CI` set) or `--no-overwrite` is given, the initializer prints `Directory "my-cli" already exists. Pass --overwrite to write into it.` on standard error and exits 1. It used to print `Aborted.` on standard output and exit 0, which it still does when the prompt is answered no.

- [#717](https://github.com/chenxin-yan/crust/pull/717) [`2ff8367`](https://github.com/chenxin-yan/crust/commit/2ff8367098e6fced79f7f56409745ba88c58452f) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - A scaffolded binary app lists every target of its runtime in `crust.targets`, the platforms a release ships, and its README says to remove those you do not ship. The `release` script is `crust build && crust publish`, so it publishes a fresh build. The `.gitignore` also ignores `.crust.lock`, where `crust build` stages the next build.
- Updated dependencies [[`9c974d5`](https://github.com/chenxin-yan/crust/commit/9c974d55627926643762fce87f3a2d7546c20c0e), [`2ff8367`](https://github.com/chenxin-yan/crust/commit/2ff8367098e6fced79f7f56409745ba88c58452f), [`aa64910`](https://github.com/chenxin-yan/crust/commit/aa64910af94f0659c2790fb4ea3a5729852d3520), [`6a90c7e`](https://github.com/chenxin-yan/crust/commit/6a90c7ed3e2ab915497a55b5c56b0c0bd2307e5b), [`aa64910`](https://github.com/chenxin-yan/crust/commit/aa64910af94f0659c2790fb4ea3a5729852d3520), [`2301bb3`](https://github.com/chenxin-yan/crust/commit/2301bb3426ca621e51cdd0b2c1d2ba20059ff8ab), [`673fcfb`](https://github.com/chenxin-yan/crust/commit/673fcfbbb53b51bafc76e79659d52d384dad1b7f), [`e9d4b03`](https://github.com/chenxin-yan/crust/commit/e9d4b039f23eb923e10347cbdd62fcd14a1218c1), [`e9d4b03`](https://github.com/chenxin-yan/crust/commit/e9d4b039f23eb923e10347cbdd62fcd14a1218c1), [`7c784bc`](https://github.com/chenxin-yan/crust/commit/7c784bcae98346a3f53dee54469e5c80527df039), [`e9d4b03`](https://github.com/chenxin-yan/crust/commit/e9d4b039f23eb923e10347cbdd62fcd14a1218c1), [`d59860e`](https://github.com/chenxin-yan/crust/commit/d59860e96475c339381e048e82b3e4a906da7ad9), [`5dbb450`](https://github.com/chenxin-yan/crust/commit/5dbb45029a4ebb44cd37a3c832c3d3b3b97fc2e4), [`cc222e5`](https://github.com/chenxin-yan/crust/commit/cc222e5df58dbb5b9a564d71b4c56fa157bd6298), [`c8faa53`](https://github.com/chenxin-yan/crust/commit/c8faa536016ec50c22d94d543b68c25886098d11), [`a2bf260`](https://github.com/chenxin-yan/crust/commit/a2bf260e384be38f4a6ed031b26041b6a6ca74ab), [`209f46e`](https://github.com/chenxin-yan/crust/commit/209f46e06bff20368dda2c114c79ce47858cb68a), [`2b026a7`](https://github.com/chenxin-yan/crust/commit/2b026a7f3d5ae19d7e0d7217cab66f03f8e87191), [`40cafaa`](https://github.com/chenxin-yan/crust/commit/40cafaa9d2bc6829c37603c3ff2c47537a42da44), [`3adc7a5`](https://github.com/chenxin-yan/crust/commit/3adc7a5b73b847fd8ef3a663066be8e48b7c2923), [`40867cf`](https://github.com/chenxin-yan/crust/commit/40867cf6a325be0b6659bb91ba6ec74b58c5e507), [`e9d4b03`](https://github.com/chenxin-yan/crust/commit/e9d4b039f23eb923e10347cbdd62fcd14a1218c1), [`79fc33a`](https://github.com/chenxin-yan/crust/commit/79fc33a844e5a6327d6b67e5ca24697f2ec316b7), [`40cafaa`](https://github.com/chenxin-yan/crust/commit/40cafaa9d2bc6829c37603c3ff2c47537a42da44), [`f33da63`](https://github.com/chenxin-yan/crust/commit/f33da63cfb00fda51e6011b8aa7beb081fc42ead), [`3994884`](https://github.com/chenxin-yan/crust/commit/3994884d2099611723c7821c49a1ebe247ddd3d8), [`7587690`](https://github.com/chenxin-yan/crust/commit/75876906d0fec3637cc8649a032c871c0ff49d76), [`5dbb450`](https://github.com/chenxin-yan/crust/commit/5dbb45029a4ebb44cd37a3c832c3d3b3b97fc2e4), [`5dbb450`](https://github.com/chenxin-yan/crust/commit/5dbb45029a4ebb44cd37a3c832c3d3b3b97fc2e4), [`a01d6e9`](https://github.com/chenxin-yan/crust/commit/a01d6e99886183a5dd52ec13712d5ba4fdcf353e), [`40cafaa`](https://github.com/chenxin-yan/crust/commit/40cafaa9d2bc6829c37603c3ff2c47537a42da44), [`d59860e`](https://github.com/chenxin-yan/crust/commit/d59860e96475c339381e048e82b3e4a906da7ad9), [`40cafaa`](https://github.com/chenxin-yan/crust/commit/40cafaa9d2bc6829c37603c3ff2c47537a42da44), [`822f480`](https://github.com/chenxin-yan/crust/commit/822f480b1ab4db31b4c0f83903b81d612bd99b67), [`e8f1e5a`](https://github.com/chenxin-yan/crust/commit/e8f1e5abaaaf802e4a3ffcb613c3c4f0181bcd95), [`bf57699`](https://github.com/chenxin-yan/crust/commit/bf57699ac02ff54eee86b6964d9ce68a164e637c), [`5875326`](https://github.com/chenxin-yan/crust/commit/587532604fea8f191aff23d897d4fc8e49526381), [`224c684`](https://github.com/chenxin-yan/crust/commit/224c684dfc59be282a1ef4319ade4c017b62283b), [`9c4ae2c`](https://github.com/chenxin-yan/crust/commit/9c4ae2cad5fe3600ea39028f20fd2993a6b4a758), [`920bd71`](https://github.com/chenxin-yan/crust/commit/920bd715368d3abaa65f36c632f0e48954301466), [`35b0a7a`](https://github.com/chenxin-yan/crust/commit/35b0a7aca45333d8c7acf35320c1501db15c5a97), [`442bb7a`](https://github.com/chenxin-yan/crust/commit/442bb7a5111e29e57278b2fa37853cf7112c78c0), [`1f7c8c0`](https://github.com/chenxin-yan/crust/commit/1f7c8c0ea4504b0ac2b833f436fe46077600ee4d), [`9a872e7`](https://github.com/chenxin-yan/crust/commit/9a872e72e5377ed9a690e9a3be204a9a5e05070d), [`5dbb450`](https://github.com/chenxin-yan/crust/commit/5dbb45029a4ebb44cd37a3c832c3d3b3b97fc2e4), [`eacd0df`](https://github.com/chenxin-yan/crust/commit/eacd0df0077cff9607dff4e1b3fecfd6f3b92bf6), [`eacd0df`](https://github.com/chenxin-yan/crust/commit/eacd0df0077cff9607dff4e1b3fecfd6f3b92bf6), [`40867cf`](https://github.com/chenxin-yan/crust/commit/40867cf6a325be0b6659bb91ba6ec74b58c5e507), [`9707347`](https://github.com/chenxin-yan/crust/commit/9707347f1e907527b275cb1d28a2965ad43c6a93), [`9707347`](https://github.com/chenxin-yan/crust/commit/9707347f1e907527b275cb1d28a2965ad43c6a93), [`822f480`](https://github.com/chenxin-yan/crust/commit/822f480b1ab4db31b4c0f83903b81d612bd99b67), [`9707347`](https://github.com/chenxin-yan/crust/commit/9707347f1e907527b275cb1d28a2965ad43c6a93), [`f73b7df`](https://github.com/chenxin-yan/crust/commit/f73b7df5d91c407c6db7da77b69093bee4889cbd), [`0e7d514`](https://github.com/chenxin-yan/crust/commit/0e7d514a42dd20fcb67224548f520de5038f9443), [`4280430`](https://github.com/chenxin-yan/crust/commit/4280430065cc30bbf6ed16ea62008ddd4ab0169f), [`edb6671`](https://github.com/chenxin-yan/crust/commit/edb66715c2462bdc11a6032054dc759eb48ceb5b), [`e9d4b03`](https://github.com/chenxin-yan/crust/commit/e9d4b039f23eb923e10347cbdd62fcd14a1218c1), [`87f44c7`](https://github.com/chenxin-yan/crust/commit/87f44c7aabd291f18a602f8abd8545c677921311), [`72a8a6c`](https://github.com/chenxin-yan/crust/commit/72a8a6c7af61fc57c167d8a2325fb828e34ffab7), [`2301bb3`](https://github.com/chenxin-yan/crust/commit/2301bb3426ca621e51cdd0b2c1d2ba20059ff8ab), [`829a63e`](https://github.com/chenxin-yan/crust/commit/829a63ecbd719d51d784584eec40fedc5dd1a670)]:
  - @crustjs/utils@0.4.0
  - @crustjs/prompts@0.4.0
  - @crustjs/core@0.7.0
  - @crustjs/create@0.4.0
  - @crustjs/progress@0.3.0

## 0.6.1

### Patch Changes

- Updated dependencies [[`ea0d1a7`](https://github.com/chenxin-yan/crust/commit/ea0d1a725e0cd2164fb22213d53d0875aef028f3), [`86ed2ed`](https://github.com/chenxin-yan/crust/commit/86ed2edda03df62240c02e6851991d12a0789b9c), [`caacfa5`](https://github.com/chenxin-yan/crust/commit/caacfa535459131445a3101f1eefb837f17759dd), [`23f140f`](https://github.com/chenxin-yan/crust/commit/23f140fd1aa0898eff6389d9e2e77f142e77d876), [`63f7e76`](https://github.com/chenxin-yan/crust/commit/63f7e76a25741c42224e3268b90962bde6d8a529), [`c1b50a9`](https://github.com/chenxin-yan/crust/commit/c1b50a9d39086fc76820c290df0fb3a6c6f65e2d), [`1ff29f9`](https://github.com/chenxin-yan/crust/commit/1ff29f998aea1b7b6ded21d97b9afc5ccd0f2f3b), [`08ede40`](https://github.com/chenxin-yan/crust/commit/08ede40377c4749f73e5c4dd8130321b17b8890a)]:
  - @crustjs/core@0.6.1
  - @crustjs/prompts@0.3.1
  - @crustjs/progress@0.2.1
  - @crustjs/create@0.3.1

## 0.6.0

### Minor Changes

- [#539](https://github.com/chenxin-yan/crust/pull/539) [`ce12aed`](https://github.com/chenxin-yan/crust/commit/ce12aed7a34275c49b54340d1995378afedfa2a6) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Drop Deno support. Crust now targets Bun and Node.js only.
  
  - `@crustjs/crust`: `crust.runtime: "deno"` and Deno targets are removed; `deno.json`/`deno.jsonc` no longer selects a runtime. `--minify` now defaults to `true` in `--help`.
  - `create-crust`: `--runtime deno` is no longer accepted.
  - `@crustjs/utils`: `PACKAGED_BUILD_KEY` and `isPackagedBuild` are removed from `@crustjs/utils/artifacts`, and Deno compiled executables are no longer detected.
  - `@crustjs/core`: the snapshot protocol no longer checks the packaged-build marker.
  - `@crustjs/mcp`: Deno standalone builds are no longer detected as compiled executables.

### Patch Changes

- [#523](https://github.com/chenxin-yan/crust/pull/523) [`d8f8062`](https://github.com/chenxin-yan/crust/commit/d8f8062ff67fb9ad31f8134b3ee59209325de75f) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - The `git-init` step no longer writes a fallback `Crust <crust@scaffolded.project>` identity into the new repository's config. When `user.name` or `user.email` is not configured, the missing field is passed to the initial commit only, so later commits use the user's own identity. `configDir()`, `dataDir()`, `stateDir()`, and `cacheDir()` now ignore relative `XDG_*_HOME` values, as the XDG Base Directory spec requires, and fall back to the home-relative default.

- [#580](https://github.com/chenxin-yan/crust/pull/580) [`f20f81c`](https://github.com/chenxin-yan/crust/commit/f20f81c20f7decb230716b320811202bd0d7d476) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `create-crust --help` (`-h`) prints usage and `create-crust --version` (`-v`) prints the version, both exiting 0 without scaffolding. Previously both failed with `Unknown flag`.

- [#561](https://github.com/chenxin-yan/crust/pull/561) [`bb5f7a2`](https://github.com/chenxin-yan/crust/commit/bb5f7a23d0e6f408bc527b4729a67255496ff89c) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - The scaffolded `src/cli.ts` declares its `--greet` flag with the record form of `.flags()`: `.flags({ greet: { type: "string", … } })`.
- Updated dependencies [[`6a7e073`](https://github.com/chenxin-yan/crust/commit/6a7e073c4cb59452a03f41cbe656fd03e2b56dc9), [`a805be3`](https://github.com/chenxin-yan/crust/commit/a805be3923e60e64e34fb3ac49a41b9f4b7cf71a), [`fd54147`](https://github.com/chenxin-yan/crust/commit/fd541473c362c3f0c1054513ca00bbd681287d78), [`3c78cc9`](https://github.com/chenxin-yan/crust/commit/3c78cc9cc461be383551f599e838cb1e7253a4a1), [`f935d7a`](https://github.com/chenxin-yan/crust/commit/f935d7a2a71bebbb1da8201c112d3c688ed50f53), [`4f4d9e9`](https://github.com/chenxin-yan/crust/commit/4f4d9e9eb44a7f43577bfd883ae7959dd112ac64), [`80a8c62`](https://github.com/chenxin-yan/crust/commit/80a8c62389994bd5368c96464e4f7d7b74ef222a), [`8bf19e2`](https://github.com/chenxin-yan/crust/commit/8bf19e2627ccf49a74792ae84d363718ebc04b9f), [`0cdd29f`](https://github.com/chenxin-yan/crust/commit/0cdd29fb72ff71e67348f5d7e8cae75753cfaed5), [`324fb81`](https://github.com/chenxin-yan/crust/commit/324fb814c9ee55d3824e520f719e80de010fd83e), [`cc3048c`](https://github.com/chenxin-yan/crust/commit/cc3048cb281e4f6cf556e81ed7358d7e2fb0e52c), [`484e055`](https://github.com/chenxin-yan/crust/commit/484e0552aeadbaa4103bc61553f1183ee25b212c), [`2821b47`](https://github.com/chenxin-yan/crust/commit/2821b479175e77e513330ac5100b50ac159573a7), [`6e4e59b`](https://github.com/chenxin-yan/crust/commit/6e4e59bfa71d72daf39ceebc752e27d29b0449af), [`014d5aa`](https://github.com/chenxin-yan/crust/commit/014d5aa41499d1a0cc69f83589a0ff7a0f0432c7), [`46ab354`](https://github.com/chenxin-yan/crust/commit/46ab3549974b98b36329471cf212e3171e8fdf5e), [`da6dace`](https://github.com/chenxin-yan/crust/commit/da6dacef13b95abcbe5472ebaf1de441cddb0003), [`0a2c6b1`](https://github.com/chenxin-yan/crust/commit/0a2c6b198b07b693789f10a4c0532f27b94a6a9d), [`8544498`](https://github.com/chenxin-yan/crust/commit/854449869f795f00505952dc04d653f2e7f6f923), [`d5a9522`](https://github.com/chenxin-yan/crust/commit/d5a9522f11836b7c6beac79901f87f6d74d608a2), [`4208178`](https://github.com/chenxin-yan/crust/commit/420817832f065c875e836b86deac832f84d86828), [`7e2da48`](https://github.com/chenxin-yan/crust/commit/7e2da482af5a21d27a2d32839a051cc6e0c36974), [`e974d05`](https://github.com/chenxin-yan/crust/commit/e974d05834785604ed16551613baec9e7a961c4a), [`8876005`](https://github.com/chenxin-yan/crust/commit/887600526c5a01229f00c26cd81ba86bf1305001), [`9592652`](https://github.com/chenxin-yan/crust/commit/95926524d877ebc6d20307095408bac2f5fa95d4), [`0ab1ca1`](https://github.com/chenxin-yan/crust/commit/0ab1ca1e69caa38a872a2cf36266b200664d5228), [`2209085`](https://github.com/chenxin-yan/crust/commit/22090852b5d212756be2ed9d1a2411dbb688f912), [`8ff9c6a`](https://github.com/chenxin-yan/crust/commit/8ff9c6abeaf3b89adb90f72c533d98d5c13ccce9), [`a074f45`](https://github.com/chenxin-yan/crust/commit/a074f454a28611f0a0a1f3d0bab8df50b235960d), [`48823e8`](https://github.com/chenxin-yan/crust/commit/48823e82c50f583b990b99f49f5441bcf0280723), [`9a0d85c`](https://github.com/chenxin-yan/crust/commit/9a0d85c70560a394781f976949a517cba6515bcb), [`09a6808`](https://github.com/chenxin-yan/crust/commit/09a68080e8809b507dbcd0c581bd9942b186f44b), [`02993c7`](https://github.com/chenxin-yan/crust/commit/02993c71a43cafa1cbbd9853bf00e991efccb1cb), [`3273ceb`](https://github.com/chenxin-yan/crust/commit/3273ceb045554c446ac7da4937885700bf349d17), [`97e8def`](https://github.com/chenxin-yan/crust/commit/97e8def311a44507f4c06f16843f840bfa587d12), [`d863ca6`](https://github.com/chenxin-yan/crust/commit/d863ca674800fe6a1595187378129c2bef86a9f6), [`75555f3`](https://github.com/chenxin-yan/crust/commit/75555f37d8624114c02cf8af3cace0e6826aef02), [`76c59f8`](https://github.com/chenxin-yan/crust/commit/76c59f8df5e91ae09e96cd1e6fe8f85d22ecb6d7), [`de79812`](https://github.com/chenxin-yan/crust/commit/de798128f888f9525fd7b58adce9366f4c8f9610), [`5530b8f`](https://github.com/chenxin-yan/crust/commit/5530b8f67b329928696a4102efc73e9a3f6153cf), [`3f6a973`](https://github.com/chenxin-yan/crust/commit/3f6a973e7765856a36444c7a14e96b96a6faee14), [`25b631d`](https://github.com/chenxin-yan/crust/commit/25b631d0236c7b3c99eb69d19fb52c24a2f65043), [`516bb0a`](https://github.com/chenxin-yan/crust/commit/516bb0a6bff1aa10c31080b799ef76c54ec12331), [`34df0c6`](https://github.com/chenxin-yan/crust/commit/34df0c604910ceab083a7e88910cc510da4a5c5a), [`83d1670`](https://github.com/chenxin-yan/crust/commit/83d16708c0e107f264f3b7089228c562d74abfd3), [`a411ccb`](https://github.com/chenxin-yan/crust/commit/a411ccb1b09eb05dd372757549631f429587981f), [`d8f8062`](https://github.com/chenxin-yan/crust/commit/d8f8062ff67fb9ad31f8134b3ee59209325de75f), [`4208178`](https://github.com/chenxin-yan/crust/commit/420817832f065c875e836b86deac832f84d86828), [`6fdb8a6`](https://github.com/chenxin-yan/crust/commit/6fdb8a642b79a176d60d9a3d4be3431493201052), [`27f5832`](https://github.com/chenxin-yan/crust/commit/27f583260be2ad90544dd85d5653f7ab23255cff), [`ce12aed`](https://github.com/chenxin-yan/crust/commit/ce12aed7a34275c49b54340d1995378afedfa2a6), [`ce12aed`](https://github.com/chenxin-yan/crust/commit/ce12aed7a34275c49b54340d1995378afedfa2a6), [`1880c41`](https://github.com/chenxin-yan/crust/commit/1880c4108324d215baca5528a39ac779ec99329d), [`643beb2`](https://github.com/chenxin-yan/crust/commit/643beb264f5b206177110dd947b258f47cc68073), [`3f0db61`](https://github.com/chenxin-yan/crust/commit/3f0db6189a1e33d3c5e9dbee44624feadc8a7cb0), [`aad9c15`](https://github.com/chenxin-yan/crust/commit/aad9c156dd89b3283e73cb420aac724d2f3598eb), [`708e181`](https://github.com/chenxin-yan/crust/commit/708e181f0de97b81b77d64261f754e2649af1761), [`4e2c3d7`](https://github.com/chenxin-yan/crust/commit/4e2c3d73577561d447e0ef58f7fc521b8a6fa3fa), [`1880c41`](https://github.com/chenxin-yan/crust/commit/1880c4108324d215baca5528a39ac779ec99329d), [`4208178`](https://github.com/chenxin-yan/crust/commit/420817832f065c875e836b86deac832f84d86828), [`0e52e28`](https://github.com/chenxin-yan/crust/commit/0e52e28cef2b18dd7f9774e14be9083ad9167ba5), [`2821b47`](https://github.com/chenxin-yan/crust/commit/2821b479175e77e513330ac5100b50ac159573a7), [`2821b47`](https://github.com/chenxin-yan/crust/commit/2821b479175e77e513330ac5100b50ac159573a7), [`0e52e28`](https://github.com/chenxin-yan/crust/commit/0e52e28cef2b18dd7f9774e14be9083ad9167ba5), [`6ef96cd`](https://github.com/chenxin-yan/crust/commit/6ef96cdc8349991ca77360e906f6ae56863cc38b), [`1a688e6`](https://github.com/chenxin-yan/crust/commit/1a688e64357a522fbd9add9cd6054b102a517f11), [`0cf0914`](https://github.com/chenxin-yan/crust/commit/0cf091408ad9e1251b6e8f42712b20299e591309), [`71cd6dd`](https://github.com/chenxin-yan/crust/commit/71cd6dd8b0e5af788e11ccd68616b3c7b1c693ba), [`d64f307`](https://github.com/chenxin-yan/crust/commit/d64f30727fd3d28dcb26b7edeb6aed929a3efe19), [`db2f5b3`](https://github.com/chenxin-yan/crust/commit/db2f5b391ccbcc6750e98e9219511ecf0820baf6), [`3a6dbb1`](https://github.com/chenxin-yan/crust/commit/3a6dbb1702cff684c17054cd476ddef0b5d56f99)]:
  - @crustjs/core@0.6.0
  - @crustjs/create@0.3.0
  - @crustjs/progress@0.2.0
  - @crustjs/prompts@0.3.0

## 0.5.6

### Patch Changes

- Updated dependencies []:
  - @crustjs/core@0.5.6

## 0.5.5

### Patch Changes

- Updated dependencies []:
  - @crustjs/core@0.5.5

## 0.5.4

### Patch Changes

- [#483](https://github.com/chenxin-yan/crust/pull/483) [`e7db3a0`](https://github.com/chenxin-yan/crust/commit/e7db3a0dec77bd5bff375275daa3c83e5a350444) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Treat any path that resolves to the current directory (such as `./`) like `.`, and stop printing doubled prefixes such as `cd ././my-cli` in the next steps. The generated `.gitignore` no longer labels `node_modules` as Bun-only.

- [#484](https://github.com/chenxin-yan/crust/pull/484) [`1f7b266`](https://github.com/chenxin-yan/crust/commit/1f7b26648e412d0c6170c2866fb6ec97aa907f14) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Reject project names that start with `_` or contain `~`, since the name becomes the installed command and `crust build` and `completion()` reject them. Project names use letters, digits, `.`, `_`, and `-`, starting with a letter or digit. To migrate, choose a directory name such as `tool` instead of `_tool`, or `my-cli` instead of `my~cli`.
- Updated dependencies [[`e7db3a0`](https://github.com/chenxin-yan/crust/commit/e7db3a0dec77bd5bff375275daa3c83e5a350444), [`e7db3a0`](https://github.com/chenxin-yan/crust/commit/e7db3a0dec77bd5bff375275daa3c83e5a350444), [`e7db3a0`](https://github.com/chenxin-yan/crust/commit/e7db3a0dec77bd5bff375275daa3c83e5a350444), [`e7db3a0`](https://github.com/chenxin-yan/crust/commit/e7db3a0dec77bd5bff375275daa3c83e5a350444), [`e7db3a0`](https://github.com/chenxin-yan/crust/commit/e7db3a0dec77bd5bff375275daa3c83e5a350444), [`1f7b266`](https://github.com/chenxin-yan/crust/commit/1f7b26648e412d0c6170c2866fb6ec97aa907f14), [`1f7b266`](https://github.com/chenxin-yan/crust/commit/1f7b26648e412d0c6170c2866fb6ec97aa907f14), [`1f7b266`](https://github.com/chenxin-yan/crust/commit/1f7b26648e412d0c6170c2866fb6ec97aa907f14), [`e7db3a0`](https://github.com/chenxin-yan/crust/commit/e7db3a0dec77bd5bff375275daa3c83e5a350444), [`e7db3a0`](https://github.com/chenxin-yan/crust/commit/e7db3a0dec77bd5bff375275daa3c83e5a350444), [`e7db3a0`](https://github.com/chenxin-yan/crust/commit/e7db3a0dec77bd5bff375275daa3c83e5a350444)]:
  - @crustjs/core@0.5.4
  - @crustjs/create@0.2.2
  - @crustjs/progress@0.1.5
  - @crustjs/prompts@0.2.6

## 0.5.3

### Patch Changes

- Updated dependencies []:
  - @crustjs/core@0.5.3

## 0.5.2

### Patch Changes

- Updated dependencies [[`4a0fce5`](https://github.com/chenxin-yan/crust/commit/4a0fce520c5c6e528d2137c533d75fd779cd2b58)]:
  - @crustjs/core@0.5.2

## 0.5.1

### Patch Changes

- [#469](https://github.com/chenxin-yan/crust/pull/469) [`1984299`](https://github.com/chenxin-yan/crust/commit/1984299962d29641ed1b9741f1ed252a1b3f8e1b) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Raise the minimum supported Node.js version to 24. Remove the Node 22 disposal-stack fallback and use native AsyncDisposableStack on all supported runtimes. Update generated Node projects to require Node 24 and use @types/node 24.
- Updated dependencies [[`7ec6ded`](https://github.com/chenxin-yan/crust/commit/7ec6ded6f433081034ad49dc67017cb65608fffc), [`ea04984`](https://github.com/chenxin-yan/crust/commit/ea0498441ba9599c7c1dbf1cf1f3128f71f126d2), [`a7e083a`](https://github.com/chenxin-yan/crust/commit/a7e083a6794335ea0723c085ff405fa6f96a5fd1), [`1984299`](https://github.com/chenxin-yan/crust/commit/1984299962d29641ed1b9741f1ed252a1b3f8e1b)]:
  - @crustjs/core@0.5.1
  - @crustjs/create@0.2.1
  - @crustjs/progress@0.1.4
  - @crustjs/prompts@0.2.5

## 0.5.0

### Minor Changes

- [#456](https://github.com/chenxin-yan/crust/pull/456) [`0da2c5c`](https://github.com/chenxin-yan/crust/commit/0da2c5ce54f71acc5d51fad1dcb2c5546a71948e) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Breaking: `crust build` and `build()` now require an explicit artifact kind, set with `"crust": { "artifact": "package" | "binary" }` in package.json, `--artifact`, or the `artifact` build option (the option overrides the config). The implicit defaults are gone: to keep the previous output, set `"artifact": "binary"` for bun and deno projects and `"artifact": "package"` for node projects; the error names the old default for the inferred runtime. Runtime inference is unchanged. New Bun runtime packages (`"runtime": "bun", "artifact": "package"`) stage one root-only package whose commands are Bun-targeted bundles behind `#!/usr/bin/env bun`, so installed commands run on the consumer's Bun. Runtime packages reject `--target` and `crust.targets`. Binary builds select the compiler once (external `bun` on PATH first, then the embedded Bun; `deno` on PATH), check its reported version against `engines.bun`/`engines.deno` before replacing `.crust/` (a `--version` probe that does not exit within 30 seconds is killed and fails the build), print it as `Compiler:`, and record it as `embeddedRuntimeVersion` in `manifest.json`, which now also records `runtime` and `artifact`. Crust never installs or upgrades a compiler. create-crust templates set `crust.artifact` to keep each runtime's existing output.

- [#461](https://github.com/chenxin-yan/crust/pull/461) [`3b7165f`](https://github.com/chenxin-yan/crust/commit/3b7165fff5eb164e075dc50332a054e113fa3993) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Choose runtime packages or standalone binaries independently of the runtime in the wizard or with --artifact. Preserve existing defaults and explain compiler requirements and non-npm distribution in generated projects.

### Patch Changes

- [#467](https://github.com/chenxin-yan/crust/pull/467) [`7c80b75`](https://github.com/chenxin-yan/crust/commit/7c80b7502e6649ce431e33c2e1b2a1b81795b464) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Skip Git initialization when a destination with missing parent directories is inside an existing repository.

- [#389](https://github.com/chenxin-yan/crust/pull/389) [`38d047c`](https://github.com/chenxin-yan/crust/commit/38d047c01b04186ca63447938d2a11762c04d183) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Use the detected package manager for generated README and next-step commands independently of the selected runtime. Include an install command when dependency installation is skipped, and document installation for freshly cloned projects.
- Updated dependencies [[`bc3cbb2`](https://github.com/chenxin-yan/crust/commit/bc3cbb250974fcdba4ce2f50ee4b6b90a1f16c30), [`c6f4bd8`](https://github.com/chenxin-yan/crust/commit/c6f4bd8f3de3558d9c988acf63830ec899cf6854), [`c4f44d6`](https://github.com/chenxin-yan/crust/commit/c4f44d6f9e3dd206154d0b18a84fb75464dc2dfe), [`0b835c2`](https://github.com/chenxin-yan/crust/commit/0b835c20b9bcf09e9dea7f179eeecd43a9c50763), [`eb9928d`](https://github.com/chenxin-yan/crust/commit/eb9928d60edc3033652ad55a3a019e790dafdf06), [`c6f4bd8`](https://github.com/chenxin-yan/crust/commit/c6f4bd8f3de3558d9c988acf63830ec899cf6854), [`c6f4bd8`](https://github.com/chenxin-yan/crust/commit/c6f4bd8f3de3558d9c988acf63830ec899cf6854), [`7c80b75`](https://github.com/chenxin-yan/crust/commit/7c80b7502e6649ce431e33c2e1b2a1b81795b464), [`4977f33`](https://github.com/chenxin-yan/crust/commit/4977f33e87a928d968202af40f9729e390b7df93)]:
  - @crustjs/core@0.5.0
  - @crustjs/prompts@0.2.4
  - @crustjs/progress@0.1.3
  - @crustjs/create@0.2.0

## 0.4.1

### Patch Changes

- Updated dependencies []:
  - @crustjs/core@0.4.1

## 0.4.0

### Patch Changes

- Updated dependencies [[`0e1799b`](https://github.com/chenxin-yan/crust/commit/0e1799bb99cfcc73fa24bf288068600fc01dc7bb), [`0e1799b`](https://github.com/chenxin-yan/crust/commit/0e1799bb99cfcc73fa24bf288068600fc01dc7bb)]:
  - @crustjs/core@0.4.0

## 0.3.6

### Patch Changes

- Updated dependencies []:
  - @crustjs/core@0.3.6

## 0.3.5

### Patch Changes

- Updated dependencies []:
  - @crustjs/core@0.3.5

## 0.3.4

### Patch Changes

- Updated dependencies [[`26baf42`](https://github.com/chenxin-yan/crust/commit/26baf426534a2df0493a3be29c34f1574810fea1), [`9d19b33`](https://github.com/chenxin-yan/crust/commit/9d19b33a077247f47689b64e1babe1527638b9ed), [`52e0938`](https://github.com/chenxin-yan/crust/commit/52e0938ceee270340c366afb59f756d455d1623a), [`5183e78`](https://github.com/chenxin-yan/crust/commit/5183e78b60f263b4da820d3214863ef715d3dca4), [`2835c5b`](https://github.com/chenxin-yan/crust/commit/2835c5b1d2df03585c58c579d50e0ef6298138a0), [`cac21ad`](https://github.com/chenxin-yan/crust/commit/cac21ad6c9a57423aabf048cd3bf25223d52a1ae), [`b02c2af`](https://github.com/chenxin-yan/crust/commit/b02c2af97addd3e7064dff2155d6bf3b2a27c6cd), [`05603c9`](https://github.com/chenxin-yan/crust/commit/05603c9049edc0f0c7f74e6e22b8a69ecfe02dd6)]:
  - @crustjs/core@0.3.4

## 0.3.3

### Patch Changes

- Updated dependencies [[`63ef15c`](https://github.com/chenxin-yan/crust/commit/63ef15c2a009c87cc568d1eab2d1011332417057)]:
  - @crustjs/core@0.3.3

## 0.3.2

### Patch Changes

- Updated dependencies [[`2cbdc21`](https://github.com/chenxin-yan/crust/commit/2cbdc2122f7bffbad42b79185bf0e4d8d97021a7)]:
  - @crustjs/core@0.3.2
  - @crustjs/create@0.1.3
  - @crustjs/progress@0.1.2
  - @crustjs/prompts@0.2.3

## 0.3.1

### Patch Changes

- [#403](https://github.com/chenxin-yan/crust/pull/403) [`41c69b6`](https://github.com/chenxin-yan/crust/commit/41c69b64866e52bdb4fed0797146fd1c7accb01b) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Scaffolded projects are `"private": true`. The project is the build input, not the npm package: `crust publish` ships the staged `.crust/` packages (which are not private), so a stray `npm publish` in the project directory is now refused instead of uploading the source. `npm link` is unaffected.
- Updated dependencies []:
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

### Patch Changes

- [#390](https://github.com/chenxin-yan/crust/pull/390) [`e450975`](https://github.com/chenxin-yan/crust/commit/e450975f70d9dffda5fe068b55d56c48eb17ab44) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Build every package.json bin source entry as a separate command, replacing crust.entry. Validate root names, reject duplicate entries and case-colliding command names, and merge isolated hook output with collision errors. Stage and validate all commands in root and platform packages. Scaffold runtime-specific source shebangs so npm link runs source; link .crust/root to exercise built output.

- [#396](https://github.com/chenxin-yan/crust/pull/396) [`015bcdb`](https://github.com/chenxin-yan/crust/commit/015bcdb1e9ca9285d3029794c573bb3f3ea3aa73) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Reject a project directory whose basename is unsafe for template interpolation or the generated command (quotes, spaces, leading `.` or `-`, or Core's reserved `__proto__`) before writing, whether it comes from the positional argument, the prompt, or the current directory for `.`. Previously such names produced invalid package.json/TypeScript or unusable commands. This checks interpolation/bin safety, not the complete npm package-name rules.
- Updated dependencies [[`c15d855`](https://github.com/chenxin-yan/crust/commit/c15d855b43d55605a310719c63f50d89c23a416d), [`955f85c`](https://github.com/chenxin-yan/crust/commit/955f85c130400c7c8d0e63efa9b16807482dba3e), [`015bcdb`](https://github.com/chenxin-yan/crust/commit/015bcdb1e9ca9285d3029794c573bb3f3ea3aa73), [`e450975`](https://github.com/chenxin-yan/crust/commit/e450975f70d9dffda5fe068b55d56c48eb17ab44), [`015bcdb`](https://github.com/chenxin-yan/crust/commit/015bcdb1e9ca9285d3029794c573bb3f3ea3aa73), [`33cd937`](https://github.com/chenxin-yan/crust/commit/33cd93792366803f2b33fac16fc4ab99057f9b0b), [`015bcdb`](https://github.com/chenxin-yan/crust/commit/015bcdb1e9ca9285d3029794c573bb3f3ea3aa73), [`015bcdb`](https://github.com/chenxin-yan/crust/commit/015bcdb1e9ca9285d3029794c573bb3f3ea3aa73), [`015bcdb`](https://github.com/chenxin-yan/crust/commit/015bcdb1e9ca9285d3029794c573bb3f3ea3aa73), [`19c99e7`](https://github.com/chenxin-yan/crust/commit/19c99e77ffcff792527064354b2c5b9d756c51df), [`015bcdb`](https://github.com/chenxin-yan/crust/commit/015bcdb1e9ca9285d3029794c573bb3f3ea3aa73), [`015bcdb`](https://github.com/chenxin-yan/crust/commit/015bcdb1e9ca9285d3029794c573bb3f3ea3aa73), [`9961a9b`](https://github.com/chenxin-yan/crust/commit/9961a9ba254ba1b58746ea0c6e8b43c76a9268e3), [`9961a9b`](https://github.com/chenxin-yan/crust/commit/9961a9ba254ba1b58746ea0c6e8b43c76a9268e3), [`1a919d7`](https://github.com/chenxin-yan/crust/commit/1a919d773f592cab65afd8d8f437c7947016523d)]:
  - @crustjs/core@0.3.0
  - @crustjs/create@0.1.2
  - @crustjs/prompts@0.2.2

## 0.2.1

### Patch Changes

- [#371](https://github.com/chenxin-yan/crust/pull/371) [`d103a76`](https://github.com/chenxin-yan/crust/commit/d103a7688dd3240c913596e46f6100b772ded80d) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Raise the supported Bun floor to 1.4.0.
  
  Every package now declares `engines.bun` as `>=1.4.0`, and Bun 1.3 is no longer tested. Bun 1.4 ships a single x64 binary, which is what lets `crust build` use the canonical `bun-linux-x64` and `bun-windows-x64` target names.
- Updated dependencies [[`d103a76`](https://github.com/chenxin-yan/crust/commit/d103a7688dd3240c913596e46f6100b772ded80d)]:
  - @crustjs/core@0.2.1
  - @crustjs/create@0.1.1
  - @crustjs/progress@0.1.1
  - @crustjs/prompts@0.2.1

## 0.2.0

### Minor Changes

- [#307](https://github.com/chenxin-yan/crust/pull/307) [`e3b196a`](https://github.com/chenxin-yan/crust/commit/e3b196a0d300790b95e9417324b05ae2371d24ce) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - - `create-crust` can be launched with npm, pnpm, Bun, or Deno (`npm create crust`, `bunx create-crust`, `deno run -A npm:create-crust`). It ships a single minimal template with binary/runtime distribution choices; the modular template, template-selection prompt, and `--template` flag are removed.
  - Confirmed overwrites now reach the scaffolder instead of aborting. `create-crust .` in a non-empty directory asks before writing; `--overwrite`/`--no-overwrite` pre-answer the confirmation.
  - Scaffolded projects depend on TypeScript 7 (`^7.0.2`); generated `tsc --noEmit` scripts are unchanged.
  - `@crustjs/create` runs post-scaffold `command` steps through the platform shell (`/bin/sh` or `cmd.exe`) instead of Bun Shell. Windows `.cmd`/`.bat` install and Git shims work under Node's CVE-2024-27980 hardening.
  - The `getGitUser` and `isGitInstalled` exports are removed from `@crustjs/create`; callers needing them must query Git themselves.

- [#307](https://github.com/chenxin-yan/crust/pull/307) [`e3b196a`](https://github.com/chenxin-yan/crust/commit/e3b196a0d300790b95e9417324b05ae2371d24ce) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Update runtime compatibility and package builds.
  
  - Libraries support Bun 1.3.14+, Node.js 22+, and Deno 2.8+ (`engines` updated). Context disposal includes a fallback for runtimes without `AsyncDisposableStack`, including Node 22/23. The `crust` build CLI remains Bun tooling; its npm distribution ships standalone executables with Bun embedded.
  - Published packages no longer depend on `@crustjs/utils`; its helpers are bundled. `@crustjs/store` also drops `@standard-schema/spec`. Library packages and `create-crust` are marked `sideEffects: false` for bundlers.
  - Packages shipping declarations declare an optional TypeScript `^7.0.0` peer; builder inference is supported on TypeScript 7. JavaScript consumers are unaffected by this compiler requirement.

### Patch Changes

- [#365](https://github.com/chenxin-yan/crust/pull/365) [`6ac32b5`](https://github.com/chenxin-yan/crust/commit/6ac32b5b4b1b10945d6ee410df8733ad87f45833) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `create-crust` locates its bundled templates relative to its own module. This fixes missing-template errors when launched through `npx`, `bun x`, or a wrapper that imports the CLI.

- [#354](https://github.com/chenxin-yan/crust/pull/354) [`cb0e9f1`](https://github.com/chenxin-yan/crust/commit/cb0e9f1f0538c0576505534d429566ed29bcb996) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Add curried, extension-owned root metadata requirements with defineExtension<"version">()(id, configOrFactory). Required keys refine hook and artifact snapshots and are checked by strict TypeScript when installing extensions. version() now requires guaranteed root version metadata unless an explicit string or lazy provider is supplied; remove its runtime missing-version error. Keep ordinary defineExtension calls unchanged and put scaffold versions in root metadata. Root metadata now rejects statically known extra keys on pretyped objects as well as fresh literals; generic wrappers must also establish that their metadata contains only root keys.
- Updated dependencies [[`0b0aeca`](https://github.com/chenxin-yan/crust/commit/0b0aecaed104b6ee548ae01f589c71c44a2eb9bc), [`7d72b4c`](https://github.com/chenxin-yan/crust/commit/7d72b4cfd235517e941e9384516a80f8dfa74e95), [`38e7298`](https://github.com/chenxin-yan/crust/commit/38e7298954c60ec0a45dcfa830b515b2bc32ece0), [`59b8ec6`](https://github.com/chenxin-yan/crust/commit/59b8ec6ae3eae3da450d3297e375fee057296379), [`cc466b5`](https://github.com/chenxin-yan/crust/commit/cc466b5a0b5792d4811e85d82e341980bc1fb606), [`e3b196a`](https://github.com/chenxin-yan/crust/commit/e3b196a0d300790b95e9417324b05ae2371d24ce), [`6ac32b5`](https://github.com/chenxin-yan/crust/commit/6ac32b5b4b1b10945d6ee410df8733ad87f45833), [`7d72b4c`](https://github.com/chenxin-yan/crust/commit/7d72b4cfd235517e941e9384516a80f8dfa74e95), [`7d72b4c`](https://github.com/chenxin-yan/crust/commit/7d72b4cfd235517e941e9384516a80f8dfa74e95), [`cb0e9f1`](https://github.com/chenxin-yan/crust/commit/cb0e9f1f0538c0576505534d429566ed29bcb996), [`37a4ae1`](https://github.com/chenxin-yan/crust/commit/37a4ae15d7cc635406ad2f7643afaad6d7391e75), [`e3b196a`](https://github.com/chenxin-yan/crust/commit/e3b196a0d300790b95e9417324b05ae2371d24ce), [`e3b196a`](https://github.com/chenxin-yan/crust/commit/e3b196a0d300790b95e9417324b05ae2371d24ce), [`72b462e`](https://github.com/chenxin-yan/crust/commit/72b462e110c421ce453b7a2f81ef0e284f908607), [`e3b196a`](https://github.com/chenxin-yan/crust/commit/e3b196a0d300790b95e9417324b05ae2371d24ce), [`7d72b4c`](https://github.com/chenxin-yan/crust/commit/7d72b4cfd235517e941e9384516a80f8dfa74e95)]:
  - @crustjs/core@0.2.0
  - @crustjs/create@0.1.0
  - @crustjs/progress@0.1.0
  - @crustjs/prompts@0.2.0

## 0.0.31

### Patch Changes

- @crustjs/core@0.0.19
- @crustjs/create@0.0.7

## 0.0.30

### Patch Changes

- Updated dependencies [0dc69b1]
- Updated dependencies [d08439a]
- Updated dependencies [c4d2b22]
- Updated dependencies [c4d2b22]
  - @crustjs/core@0.0.18
  - @crustjs/create@0.0.6

## 0.0.29

### Patch Changes

- 173960e: Use bundled package versions for scaffolded `@crustjs/*` dependency ranges instead of `latest`.
- Updated dependencies [b87e0ee]
- Updated dependencies [f1baa45]
- Updated dependencies [8779692]
- Updated dependencies [67f815a]
- Updated dependencies [9db2613]
- Updated dependencies [3421dbf]
  - @crustjs/core@0.0.17
  - @crustjs/prompts@0.1.0
  - @crustjs/progress@0.0.4

## 0.0.28

### Patch Changes

- df08a3a: fix create crust typescript version
- Updated dependencies [7ca5e5f]
  - @crustjs/prompts@0.0.13
  - @crustjs/progress@0.0.3

## 0.0.27

### Patch Changes

- Updated dependencies [23fae62]
  - @crustjs/prompts@0.0.12

## 0.0.26

### Patch Changes

- 341f3b1: Add a new `@crustjs/progress` package and move the canonical `spinner()` implementation there.

  `@crustjs/prompts` now temporarily re-exports `spinner` and related types as deprecated compatibility exports, with removal planned for `v0.1.0`.

  Update internal consumers and docs to use `@crustjs/progress` as the new home for spinner-based progress UI.

- 291048b: Fix `create-crust` dependency installation on Windows and run `command` steps through Bun Shell for cross-platform shell execution.
- Updated dependencies [def425e]
- Updated dependencies [341f3b1]
- Updated dependencies [291048b]
  - @crustjs/core@0.0.16
  - @crustjs/progress@0.0.2
  - @crustjs/prompts@0.0.11
  - @crustjs/create@0.0.5

## 0.0.25

### Patch Changes

- @crustjs/prompts@0.0.10

## 0.0.24

### Patch Changes

- Updated dependencies [5e0afa4]
  - @crustjs/core@0.0.15

## 0.0.23

### Patch Changes

- 86e09aa: Rename `--distribute` build flag to `--package` across CLI, templates, and docs
- Updated dependencies [f78b327]
  - @crustjs/core@0.0.14

## 0.0.22

### Patch Changes

- a69c4d9: Add per-platform npm distribution workflow with `crust build --distribute` and `crust publish` commands. The build command now supports `--distribute` and `--stage-dir` flags to stage per-OS/arch npm packages with platform-specific binaries and shell/cmd resolvers. The new `publish` command publishes staged packages in dependency order. Updated `create-crust` binary distribution template to use the new distribute/publish workflow.

## 0.0.21

### Patch Changes

- Updated dependencies [6dea64c]
- Updated dependencies [819bad7]
  - @crustjs/core@0.0.13
  - @crustjs/prompts@0.0.9

## 0.0.20

### Patch Changes

- 9a216fd: Add distribution mode choice for scaffolded templates

  `create-crust` now asks whether you plan to distribute as standalone binaries or as a Bun runtime package, then scaffolds layered templates for the selected combination.

  Changes:

  - Added a new `Distribution mode` prompt during scaffolding
  - Refactored templates into composable layers: `base` + style variant (`minimal` / `modular`) + distribution variant (`binary` / `runtime`)
  - `Standalone binaries` mode keeps Crust packages in `devDependencies` and enables `prepack`
  - `Bun runtime package` mode moves `@crustjs/core` and `@crustjs/plugins` to `dependencies`, updates `build` to output `dist/cli.js`, and points `bin` to `dist/cli.js`
  - Updated template and installation docs to describe both distribution strategies

- Updated dependencies [b8ebfa4]
  - @crustjs/core@0.0.12

## 0.0.19

### Patch Changes

- Updated dependencies [9f81bcc]
- Updated dependencies [72ea166]
  - @crustjs/core@0.0.11

## 0.0.18

### Patch Changes

- Updated dependencies [f704195]
  - @crustjs/prompts@0.0.8

## 0.0.17

### Patch Changes

- fda33c2: Add a new modular starter template that demonstrates the file-splitting subcommand pattern with `.sub()` and `.command(builder)`, and let users choose between Minimal and Modular template styles during scaffolding.
- 96ca6b2: Adopt the new builder-style command API across core and official packages, including inherited flags, lifecycle hooks, plugin usage, and command metadata improvements. Update related tooling, templates, and documentation to align with the new command authoring flow.
- Updated dependencies [96ca6b2]
  - @crustjs/core@0.0.10

## 0.0.16

### Patch Changes

- Updated dependencies [81608ea]
  - @crustjs/prompts@0.0.7

## 0.0.15

### Patch Changes

- a1f233e: Enable minification for all package builds, reducing bundle sizes by ~27%. Also shorten error messages in `@crustjs/core` for smaller output.
- b17db37: Improve input prompt UX: `default` value is now shown as placeholder text when `placeholder` is not explicitly set, reducing API redundancy. When both are provided, `placeholder` is used visually and the default hint `(value)` still appears.

  Updated `create-crust` to collect all prompts before executing file operations, preventing partial scaffolding on mid-prompt cancellation. The project directory prompt now uses `default: "my-cli"` so users can press Enter to accept it.

- 4f4bddf: Add `isInGitRepo` utility to detect if a directory is inside an existing git repository.

  Updated `create-crust` to skip the "Initialize a git repository?" prompt when scaffolding inside an existing repo, preventing accidental nested `.git` directories.

- Updated dependencies [a1f233e]
- Updated dependencies [b17db37]
- Updated dependencies [e3624b2]
- Updated dependencies [4f4bddf]
  - @crustjs/core@0.0.9
  - @crustjs/prompts@0.0.6
  - @crustjs/create@0.0.4

## 0.0.14

### Patch Changes

- 55b588b: Update scaffold template path resolution to be package-root based for better generator DX.

  - In `@crustjs/create`, relative string `template` paths now resolve from the nearest package root discovered from `process.argv[1]` (instead of `process.cwd()`).
  - Absolute string paths are treated as-is, and `file:` URL templates remain supported.
  - Added coverage for package-root resolution and explicit error cases when no package root can be found.
  - Updated `create-crust` to use `template: "templates/base"`, aligned with package-root template resolution.

- Updated dependencies [55b588b]
  - @crustjs/create@0.0.3

## 0.0.13

### Patch Changes

- Updated dependencies [695854e]
  - @crustjs/prompts@0.0.5

## 0.0.12

### Patch Changes

- Updated dependencies [384e2a9]
  - @crustjs/core@0.0.8

## 0.0.11

### Patch Changes

- Updated dependencies [1364768]
- Updated dependencies [967d2bf]
- Updated dependencies [e44d1c6]
- Updated dependencies [21298c8]
  - @crustjs/core@0.0.7
  - @crustjs/prompts@0.0.4

## 0.0.10

### Patch Changes

- 3d8b529: fix missing files field in package.json

## 0.0.9

### Patch Changes

- Updated dependencies [1b77051]
  - @crustjs/prompts@0.0.3

## 0.0.8

### Patch Changes

- Updated dependencies [f76fd1c]
- Updated dependencies [89f3828]
  - @crustjs/prompts@0.0.2

## 0.0.7

### Patch Changes

- da09867: Revamp scaffolding CLI: use `@crustjs/core` for command definition, `@crustjs/prompts` for interactive prompts, dynamic dependency installation via detected package manager, git-init confirmation prompt, and support scaffolding into the current directory with `.`.
- b415f81: **BREAKING:** Remove re-exports from `@crustjs/crust` — it is now a CLI-only package.

  `@crustjs/crust` no longer re-exports APIs from `@crustjs/core` and `@crustjs/plugins`. It now provides only the `crust` CLI binary (e.g., `crust build`) and should be installed as a dev dependency. Import framework APIs directly from `@crustjs/core` and `@crustjs/plugins` instead.

  Migration: replace `import { defineCommand, runMain, helpPlugin } from "@crustjs/crust"` with `import { defineCommand, runMain } from "@crustjs/core"` and `import { helpPlugin } from "@crustjs/plugins"`. Move `@crustjs/crust` to `devDependencies` and add `@crustjs/core` + `@crustjs/plugins` to `dependencies`.

- Updated dependencies [6e5d21d]
  - @crustjs/create@0.0.2

## 0.0.6

### Patch Changes

- 5110c83: Add `@crustjs/create` — a headless, zero-dependency scaffolding engine for building `create-xxx` tools.

  Provides `scaffold()` for template copying with `{{var}}` interpolation and dotfile renaming, `runSteps()` for declarative post-scaffold automation (install deps, git init, open editor, custom commands), and utilities for package manager detection and git user info.

  Refactor `create-crust` to use `@crustjs/create` as its scaffolding backend, replacing the inline implementation with the shared library (dogfooding).

- Updated dependencies [5110c83]
  - @crustjs/create@0.0.1

## 0.0.5

### Patch Changes

- 8e0b48a: Fix published package metadata containing unresolved workspace and catalog protocols by switching to bun publish

## 0.0.4

### Patch Changes

- dcc258c: switch to use literal string for flags and args types

## 0.0.3

### Patch Changes

- Update domain to crustjs.com, update dependencies, add homepage, and remove flaky cross-compilation tests
