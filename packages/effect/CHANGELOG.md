# @crustjs/effect

## 0.7.2

### Patch Changes

- Updated dependencies [[`f8cb327`](https://github.com/chenxin-yan/crust/commit/f8cb3275afa99ea4f60ca0beaf5f2d1a78ca2180), [`a191c19`](https://github.com/chenxin-yan/crust/commit/a191c192939b19445f5f4735690bb0d4e0039d1b), [`3021c51`](https://github.com/chenxin-yan/crust/commit/3021c51a09f43d1d7af70bea198353601168a3f3), [`7adf929`](https://github.com/chenxin-yan/crust/commit/7adf92954dd6e29b7b7a3176e01a4809d6e49d45), [`5fa0d55`](https://github.com/chenxin-yan/crust/commit/5fa0d550e6a271d81c94757f6b4812f5adcb071f), [`71e88c6`](https://github.com/chenxin-yan/crust/commit/71e88c6fe18bf2798983b46dfc34fe6494931674), [`19cb12b`](https://github.com/chenxin-yan/crust/commit/19cb12b3a00015c98d793d414fc4dca95a1c9b2d), [`e97bf59`](https://github.com/chenxin-yan/crust/commit/e97bf59e7baff614146c98214258a27dd27fb6fd)]:
  - crustjs@0.17.0

## 0.7.1

### Patch Changes

- Updated dependencies [[`e890056`](https://github.com/chenxin-yan/crust/commit/e89005611741ce0603339adc7ae472f38c0d8271), [`72aa557`](https://github.com/chenxin-yan/crust/commit/72aa557aae50b559b27fe30384a4800e228f5769)]:
  - crustjs@0.16.0

## 0.7.0

### Minor Changes

- [#1040](https://github.com/chenxin-yan/crust/pull/1040) [`a49c520`](https://github.com/chenxin-yan/crust/commit/a49c520f925a0f5a62d0f193ee786b4983ceb94b) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Use `defineCommand(name, metadata?)` for both the CLI root and reusable commands. Replace `new Crust(...)` with `defineCommand(...)` and `.command("list", c => c.action(list))` with `.add(defineCommand("list").action(list))`. Use one nonblank token without a leading hyphen for every command name, including the root. Chain methods directly instead of passing a recipe. Use terminal `.defer(c => ...)` only for expensive declarations; copies made with `.as()` share the successful expansion.
  
  `.provide()` supplies a Context to the whole subtree, regardless of registration order. Declare reads with `.use()` on each consuming command, including root actions and Effect handlers. Only consumers parse Context flags. A local provider overrides an ancestor, and explicit providers override Extension defaults. Duplicate providers at the same tier and scope are rejected. Missing dependencies are checked on the assembled command.

### Patch Changes

- [#1063](https://github.com/chenxin-yan/crust/pull/1063) [`28b7764`](https://github.com/chenxin-yan/crust/commit/28b7764eb369e19c0c159d0da10cc56852f286db) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Tighten the bundled authoring skills. They explain when to choose each API, why it fits, and how to check the result, including unattended runs and failure cases.
- Updated dependencies [[`0216892`](https://github.com/chenxin-yan/crust/commit/021689221c246f6a1487efefddd34f7229e0591f), [`833149f`](https://github.com/chenxin-yan/crust/commit/833149f2906b66d5bdfbab9fce285c46e683e97d), [`28b7764`](https://github.com/chenxin-yan/crust/commit/28b7764eb369e19c0c159d0da10cc56852f286db), [`09b450a`](https://github.com/chenxin-yan/crust/commit/09b450a6a7c96b2c5a08aebc275109397f71dde2), [`4a48bd2`](https://github.com/chenxin-yan/crust/commit/4a48bd2642d6b717128473c1c028605bdf34b8b9), [`56a617d`](https://github.com/chenxin-yan/crust/commit/56a617d7ff937e8e6da4db79cfe87b3b6fd373c2), [`b32ed58`](https://github.com/chenxin-yan/crust/commit/b32ed582d1fb01b3beee0da1e6fe8754b96f2255), [`95678b1`](https://github.com/chenxin-yan/crust/commit/95678b11b2c977267c27ce51067f855ef09ff792), [`1685e52`](https://github.com/chenxin-yan/crust/commit/1685e5231cfd97f098e1ce4cfc82930628373898), [`b463401`](https://github.com/chenxin-yan/crust/commit/b463401148592a94b3b73607638a3e40096ec1d8), [`e820984`](https://github.com/chenxin-yan/crust/commit/e820984a70e2a746c16cf0881c30b1cba195877e), [`8f23c3c`](https://github.com/chenxin-yan/crust/commit/8f23c3c24c4926e18a76bf3dc75156079d8e9e9b), [`6f227d9`](https://github.com/chenxin-yan/crust/commit/6f227d9c635074532417af68c02b983d0ae7fd75), [`7ac928b`](https://github.com/chenxin-yan/crust/commit/7ac928bb4ac014e98c4e6dd18435f8c1263366cf), [`a49c520`](https://github.com/chenxin-yan/crust/commit/a49c520f925a0f5a62d0f193ee786b4983ceb94b)]:
  - crustjs@0.15.0

## 0.6.5

### Patch Changes

- Updated dependencies [[`232f55e`](https://github.com/chenxin-yan/crust/commit/232f55ecdecccb2c9cf8180ba6935467151d26e0)]:
  - crustjs@0.14.0

## 0.6.4

### Patch Changes

- Updated dependencies []:
  - crustjs@0.13.0

## 0.6.3

### Patch Changes

- Updated dependencies [[`4e42a95`](https://github.com/chenxin-yan/crust/commit/4e42a95fb302559f98c24dd68d3b82c8f1166ce7), [`7a3d218`](https://github.com/chenxin-yan/crust/commit/7a3d2183d81fdd99b690046fe2165c37073fe4e4), [`3a5f0cc`](https://github.com/chenxin-yan/crust/commit/3a5f0cc3a79b3e1d7bc08227c67d5f7c4988ad28), [`c992082`](https://github.com/chenxin-yan/crust/commit/c9920823b7521a88313de27a8cb5409c9ba98085), [`faded4a`](https://github.com/chenxin-yan/crust/commit/faded4a5373b86fbbe8a5e4c7ff9681d50987698), [`642f0d4`](https://github.com/chenxin-yan/crust/commit/642f0d4f04de799f570afcead3802bff1f43365d), [`87256b3`](https://github.com/chenxin-yan/crust/commit/87256b390e23d1b17d0e38e2cfd616e9fe6584d3), [`400b8a1`](https://github.com/chenxin-yan/crust/commit/400b8a1518c4b8a943ba0455c4ca08813eefa43b), [`75ba153`](https://github.com/chenxin-yan/crust/commit/75ba153c03f9409937996ff2093a974c06e88b00)]:
  - crustjs@0.12.0

## 0.6.2

### Patch Changes

- Updated dependencies [[`71ac790`](https://github.com/chenxin-yan/crust/commit/71ac79022744e6385a43bd97acb93cd86ff227aa), [`047e70f`](https://github.com/chenxin-yan/crust/commit/047e70f90c2fe899fe530c0e944fce40f556155f), [`6d9b961`](https://github.com/chenxin-yan/crust/commit/6d9b9613caf93b40a84158c30720d54166275a6e)]:
  - crustjs@0.11.0

## 0.6.1

### Patch Changes

- Updated dependencies [[`c29c479`](https://github.com/chenxin-yan/crust/commit/c29c479b70dc5a0283f666f4e520e2f3232250d6), [`2b3a517`](https://github.com/chenxin-yan/crust/commit/2b3a517da6e1146a1fc0fed59b1346076b26b911)]:
  - crustjs@0.10.0

## 0.6.0

### Minor Changes

- [#949](https://github.com/chenxin-yan/crust/pull/949) [`0d7bb51`](https://github.com/chenxin-yan/crust/commit/0d7bb51a75bae394661f4816e22b287fb3c1092d) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - **Breaking:** Install `crustjs` for the framework and `@crustjs/cli` for the build tool. Import Core from `crustjs` and the first-party modules from its subpaths. Update module augmentations and the Effect and MCP integrations together. The `crust` executable and `npm create crust` stay the same.

### Patch Changes

- [#951](https://github.com/chenxin-yan/crust/pull/951) [`e488b6a`](https://github.com/chenxin-yan/crust/commit/e488b6ae632bfd5a986847ce6afe067f2a258bf3) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Ship authoring skills and their references with the packages they teach. Run `npx skills sync --dry-run` to preview the skills from installed dependencies, then `npx skills sync` to link them into a project. No install hook or runtime dependency is required.
- Updated dependencies [[`0d7bb51`](https://github.com/chenxin-yan/crust/commit/0d7bb51a75bae394661f4816e22b287fb3c1092d), [`da237d0`](https://github.com/chenxin-yan/crust/commit/da237d058ce62bb1aa81f23b331ccaffbdb342b4), [`e45893e`](https://github.com/chenxin-yan/crust/commit/e45893efc43ca98791e0dd9a4d93b6f7ba26f67b), [`e488b6a`](https://github.com/chenxin-yan/crust/commit/e488b6ae632bfd5a986847ce6afe067f2a258bf3), [`6a477a0`](https://github.com/chenxin-yan/crust/commit/6a477a0fbfa231709c57cc4c0fe5a563c4049f59), [`3f05160`](https://github.com/chenxin-yan/crust/commit/3f051602640dfd93066cd7e758b1c483035666ad)]:
  - crustjs@0.9.0

## 0.5.0

### Minor Changes

- [#810](https://github.com/chenxin-yan/crust/pull/810) [`ce0ea53`](https://github.com/chenxin-yan/crust/commit/ce0ea531309fb4f291d6e1afbc44db352e16439b) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `standardSchema(schema, options?)` makes an Effect schema one that Crust both validates with and describes: `.output(standardSchema(Status))`, or `schema: standardSchema(Schema.FiniteFromString)` on an argument or a flag. It is `Schema.toStandardJSONSchemaV1(Schema.toStandardSchemaV1(schema, options))`. With `Schema.toStandardSchemaV1` alone the value was validated but its JSON Schema was missing from the Command Snapshot, so the command's skill page, `schema` output, and MCP tool lacked it and nothing said so.
  
  The `effect` peer range is now `^4.0.6`. Before 4.0.6, `Schema.toStandardSchemaV1` changed the schema it was given and ignored `options` on a schema already wrapped, so two commands wrapping one schema shared the first one's validator.

### Patch Changes

- [#783](https://github.com/chenxin-yan/crust/pull/783) [`bf196c7`](https://github.com/chenxin-yan/crust/commit/bf196c7effa2c5c0072a74dc25e0bf41f37a663f) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - A bundle keeps only the `@crustjs/effect` error classes and `HandlerInput` that it uses: importing `CrustParseError` alone, for example, is about 1–2 KB gzip smaller.
- Updated dependencies [[`2c94b7a`](https://github.com/chenxin-yan/crust/commit/2c94b7a708f067fea0abadab381d05d681c501f6), [`2c94b7a`](https://github.com/chenxin-yan/crust/commit/2c94b7a708f067fea0abadab381d05d681c501f6), [`d4d601e`](https://github.com/chenxin-yan/crust/commit/d4d601e82e029e4bec3b49309d938c4e7f497674), [`384951a`](https://github.com/chenxin-yan/crust/commit/384951aa2242c319c5a94e8632522009602ef3c0), [`66ca27b`](https://github.com/chenxin-yan/crust/commit/66ca27b35a4635bc33af04ea3f178b8f1d7033c2), [`66ca27b`](https://github.com/chenxin-yan/crust/commit/66ca27b35a4635bc33af04ea3f178b8f1d7033c2), [`66ca27b`](https://github.com/chenxin-yan/crust/commit/66ca27b35a4635bc33af04ea3f178b8f1d7033c2), [`d4d601e`](https://github.com/chenxin-yan/crust/commit/d4d601e82e029e4bec3b49309d938c4e7f497674), [`d4d601e`](https://github.com/chenxin-yan/crust/commit/d4d601e82e029e4bec3b49309d938c4e7f497674), [`d4d601e`](https://github.com/chenxin-yan/crust/commit/d4d601e82e029e4bec3b49309d938c4e7f497674), [`dd3950b`](https://github.com/chenxin-yan/crust/commit/dd3950b218d38fd59bedb81f435d25ea90af99a5), [`d4d601e`](https://github.com/chenxin-yan/crust/commit/d4d601e82e029e4bec3b49309d938c4e7f497674), [`047fc12`](https://github.com/chenxin-yan/crust/commit/047fc123becf6f7f109291a6792065037adc4cf9), [`7396214`](https://github.com/chenxin-yan/crust/commit/7396214126d3fa7f5034f2da3d473d06e50d9a77), [`075231f`](https://github.com/chenxin-yan/crust/commit/075231ff6927040c4afa4dd418674e82e25edbc5), [`acb7e2c`](https://github.com/chenxin-yan/crust/commit/acb7e2c6aee236653964107a833368ffe66ced44), [`f98ca6b`](https://github.com/chenxin-yan/crust/commit/f98ca6b2299874d3ed8192f6756fd4390dfbc99c), [`d4d601e`](https://github.com/chenxin-yan/crust/commit/d4d601e82e029e4bec3b49309d938c4e7f497674), [`075231f`](https://github.com/chenxin-yan/crust/commit/075231ff6927040c4afa4dd418674e82e25edbc5), [`a771665`](https://github.com/chenxin-yan/crust/commit/a7716652cf381a9cbd15d5537c43a4c7bf2b25e6), [`81f1c9c`](https://github.com/chenxin-yan/crust/commit/81f1c9c6a7f3b1d9e36803b650e54b765a9c51db), [`15c3481`](https://github.com/chenxin-yan/crust/commit/15c3481a59d578dea5e40afe18f3ce8e2e71c6f8), [`7aae764`](https://github.com/chenxin-yan/crust/commit/7aae764e3128247d040805d8fcd91373fc7ff49f), [`bf196c7`](https://github.com/chenxin-yan/crust/commit/bf196c7effa2c5c0072a74dc25e0bf41f37a663f), [`93537dc`](https://github.com/chenxin-yan/crust/commit/93537dc988166c029c3b421099021d499a0f0561), [`79ffe51`](https://github.com/chenxin-yan/crust/commit/79ffe51b62e0380f22fcf995748d2144d1e378ae), [`551430b`](https://github.com/chenxin-yan/crust/commit/551430b93a5a3fb4331fa0c1898a280d21498e6c), [`9598b12`](https://github.com/chenxin-yan/crust/commit/9598b123474edda00f32556ecb1df1e8a4784a54), [`66ca27b`](https://github.com/chenxin-yan/crust/commit/66ca27b35a4635bc33af04ea3f178b8f1d7033c2), [`1b9d213`](https://github.com/chenxin-yan/crust/commit/1b9d21361b87cdb2de0baefeb17d995b1aa5730c), [`f98ca6b`](https://github.com/chenxin-yan/crust/commit/f98ca6b2299874d3ed8192f6756fd4390dfbc99c), [`e27038e`](https://github.com/chenxin-yan/crust/commit/e27038e54ae30d1a739552018cf4f6f47ba70c50), [`e4f1340`](https://github.com/chenxin-yan/crust/commit/e4f134040db3dad0c957cf437939c3a38ef30ed9), [`bf196c7`](https://github.com/chenxin-yan/crust/commit/bf196c7effa2c5c0072a74dc25e0bf41f37a663f), [`f98ca6b`](https://github.com/chenxin-yan/crust/commit/f98ca6b2299874d3ed8192f6756fd4390dfbc99c)]:
  - @crustjs/core@0.8.0

## 0.4.0

### Minor Changes

- [#752](https://github.com/chenxin-yan/crust/pull/752) [`dbdcef0`](https://github.com/chenxin-yan/crust/commit/dbdcef0704635050eb7768a5cce6b37f9eac6071) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - **Breaking:** `handler()`'s type parameters are constrained by `CrustCommandContext` and `unknown` instead of `any`. Inference for `.action(handler(...))` is unchanged, but a `handler()` defined outside `.action()` no longer types its input's `ctx` as `any`: reading `ctx.config` there is a compile error until the input is annotated with the Contexts it reads, for example `(input: CrustCommandContext<any, any, { config: Config }>)`.

- [#735](https://github.com/chenxin-yan/crust/pull/735) [`d59860e`](https://github.com/chenxin-yan/crust/commit/d59860e96475c339381e048e82b3e4a906da7ad9) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - **Breaking:** `service(factory)` inside `handler()` is now a compile error when the command's `ctx` has no Context of that name and value type. It used to compile and fail every run with `No matching provider for Context "…"`. Its Effect requires a new exported type, `ContextService<Name, Value>`, beside `HandlerInput`, and `ServicesOf<Input>` includes one per Context in `ctx`; a reusable program annotated with only `HandlerInput` must add it. A `handler()` defined outside `.action()` must annotate its input with the Contexts it pulls, for example `(input: CrustCommandContext<any, any, { config: Config }>)`; unannotated, its `service()` calls no longer compile. A Context whose value is `never` (a setup that only throws) or `any` no longer lets a `handler()` program require any Effect service; such a program compiled and failed at run time with `Service not found`.

### Patch Changes

- [#763](https://github.com/chenxin-yan/crust/pull/763) [`40cafaa`](https://github.com/chenxin-yan/crust/commit/40cafaa9d2bc6829c37603c3ff2c47537a42da44) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - A `CrustError` whose code has no tagged class, one an application adds by augmenting `CrustErrorDetailsMap`, is no longer wrapped as `CrustCommandNotFoundError`. `fromCrustError()` throws it unchanged, and `tryCrust()` turns it into a defect, which `handler()` rethrows as the original error.
- Updated dependencies [[`9c974d5`](https://github.com/chenxin-yan/crust/commit/9c974d55627926643762fce87f3a2d7546c20c0e), [`2ff8367`](https://github.com/chenxin-yan/crust/commit/2ff8367098e6fced79f7f56409745ba88c58452f), [`aa64910`](https://github.com/chenxin-yan/crust/commit/aa64910af94f0659c2790fb4ea3a5729852d3520), [`6a90c7e`](https://github.com/chenxin-yan/crust/commit/6a90c7ed3e2ab915497a55b5c56b0c0bd2307e5b), [`aa64910`](https://github.com/chenxin-yan/crust/commit/aa64910af94f0659c2790fb4ea3a5729852d3520), [`2301bb3`](https://github.com/chenxin-yan/crust/commit/2301bb3426ca621e51cdd0b2c1d2ba20059ff8ab), [`673fcfb`](https://github.com/chenxin-yan/crust/commit/673fcfbbb53b51bafc76e79659d52d384dad1b7f), [`e9d4b03`](https://github.com/chenxin-yan/crust/commit/e9d4b039f23eb923e10347cbdd62fcd14a1218c1), [`e9d4b03`](https://github.com/chenxin-yan/crust/commit/e9d4b039f23eb923e10347cbdd62fcd14a1218c1), [`7c784bc`](https://github.com/chenxin-yan/crust/commit/7c784bcae98346a3f53dee54469e5c80527df039), [`e9d4b03`](https://github.com/chenxin-yan/crust/commit/e9d4b039f23eb923e10347cbdd62fcd14a1218c1), [`d59860e`](https://github.com/chenxin-yan/crust/commit/d59860e96475c339381e048e82b3e4a906da7ad9), [`5dbb450`](https://github.com/chenxin-yan/crust/commit/5dbb45029a4ebb44cd37a3c832c3d3b3b97fc2e4), [`cc222e5`](https://github.com/chenxin-yan/crust/commit/cc222e5df58dbb5b9a564d71b4c56fa157bd6298), [`c8faa53`](https://github.com/chenxin-yan/crust/commit/c8faa536016ec50c22d94d543b68c25886098d11), [`a2bf260`](https://github.com/chenxin-yan/crust/commit/a2bf260e384be38f4a6ed031b26041b6a6ca74ab), [`209f46e`](https://github.com/chenxin-yan/crust/commit/209f46e06bff20368dda2c114c79ce47858cb68a), [`2b026a7`](https://github.com/chenxin-yan/crust/commit/2b026a7f3d5ae19d7e0d7217cab66f03f8e87191), [`40cafaa`](https://github.com/chenxin-yan/crust/commit/40cafaa9d2bc6829c37603c3ff2c47537a42da44), [`3adc7a5`](https://github.com/chenxin-yan/crust/commit/3adc7a5b73b847fd8ef3a663066be8e48b7c2923), [`40867cf`](https://github.com/chenxin-yan/crust/commit/40867cf6a325be0b6659bb91ba6ec74b58c5e507), [`e9d4b03`](https://github.com/chenxin-yan/crust/commit/e9d4b039f23eb923e10347cbdd62fcd14a1218c1), [`79fc33a`](https://github.com/chenxin-yan/crust/commit/79fc33a844e5a6327d6b67e5ca24697f2ec316b7), [`40cafaa`](https://github.com/chenxin-yan/crust/commit/40cafaa9d2bc6829c37603c3ff2c47537a42da44), [`f33da63`](https://github.com/chenxin-yan/crust/commit/f33da63cfb00fda51e6011b8aa7beb081fc42ead), [`3994884`](https://github.com/chenxin-yan/crust/commit/3994884d2099611723c7821c49a1ebe247ddd3d8), [`7587690`](https://github.com/chenxin-yan/crust/commit/75876906d0fec3637cc8649a032c871c0ff49d76), [`5dbb450`](https://github.com/chenxin-yan/crust/commit/5dbb45029a4ebb44cd37a3c832c3d3b3b97fc2e4), [`5dbb450`](https://github.com/chenxin-yan/crust/commit/5dbb45029a4ebb44cd37a3c832c3d3b3b97fc2e4), [`a01d6e9`](https://github.com/chenxin-yan/crust/commit/a01d6e99886183a5dd52ec13712d5ba4fdcf353e), [`40cafaa`](https://github.com/chenxin-yan/crust/commit/40cafaa9d2bc6829c37603c3ff2c47537a42da44), [`d59860e`](https://github.com/chenxin-yan/crust/commit/d59860e96475c339381e048e82b3e4a906da7ad9), [`40cafaa`](https://github.com/chenxin-yan/crust/commit/40cafaa9d2bc6829c37603c3ff2c47537a42da44), [`822f480`](https://github.com/chenxin-yan/crust/commit/822f480b1ab4db31b4c0f83903b81d612bd99b67), [`e8f1e5a`](https://github.com/chenxin-yan/crust/commit/e8f1e5abaaaf802e4a3ffcb613c3c4f0181bcd95), [`bf57699`](https://github.com/chenxin-yan/crust/commit/bf57699ac02ff54eee86b6964d9ce68a164e637c), [`5875326`](https://github.com/chenxin-yan/crust/commit/587532604fea8f191aff23d897d4fc8e49526381), [`224c684`](https://github.com/chenxin-yan/crust/commit/224c684dfc59be282a1ef4319ade4c017b62283b), [`9c4ae2c`](https://github.com/chenxin-yan/crust/commit/9c4ae2cad5fe3600ea39028f20fd2993a6b4a758), [`442bb7a`](https://github.com/chenxin-yan/crust/commit/442bb7a5111e29e57278b2fa37853cf7112c78c0), [`9a872e7`](https://github.com/chenxin-yan/crust/commit/9a872e72e5377ed9a690e9a3be204a9a5e05070d), [`5dbb450`](https://github.com/chenxin-yan/crust/commit/5dbb45029a4ebb44cd37a3c832c3d3b3b97fc2e4), [`f73b7df`](https://github.com/chenxin-yan/crust/commit/f73b7df5d91c407c6db7da77b69093bee4889cbd), [`0e7d514`](https://github.com/chenxin-yan/crust/commit/0e7d514a42dd20fcb67224548f520de5038f9443), [`4280430`](https://github.com/chenxin-yan/crust/commit/4280430065cc30bbf6ed16ea62008ddd4ab0169f)]:
  - @crustjs/core@0.7.0

## 0.3.1

### Patch Changes

- [#662](https://github.com/chenxin-yan/crust/pull/662) [`08ede40`](https://github.com/chenxin-yan/crust/commit/08ede40377c4749f73e5c4dd8130321b17b8890a) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - The optional `typescript` peer dependency now accepts TypeScript 5.9 and later (`>=5.9.0`) instead of only 7.x, so `npm install` no longer fails with `ERESOLVE` in projects on TypeScript 5.9 or 6. Before TypeScript 7, a one-character emoji `short` flag is rejected, and on 5.9 a `@crustjs/store` field's `validate` callback needs an explicit parameter type.

## 0.3.0

### Minor Changes

- [#602](https://github.com/chenxin-yan/crust/pull/602) [`a074f45`](https://github.com/chenxin-yan/crust/commit/a074f454a28611f0a0a1f3d0bab8df50b235960d) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `fromCrustError()` and `tryCrust()` map Core's new `OUTPUT` errors (a result rejected by a command's `.output()` schema) to the new `CrustOutputError` tagged class, part of `CrustTaggedError`.

### Patch Changes

- [#539](https://github.com/chenxin-yan/crust/pull/539) [`ce12aed`](https://github.com/chenxin-yan/crust/commit/ce12aed7a34275c49b54340d1995378afedfa2a6) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Remove the `engines.deno` declaration; Deno is no longer supported.

- [#522](https://github.com/chenxin-yan/crust/pull/522) [`d64f307`](https://github.com/chenxin-yan/crust/commit/d64f30727fd3d28dcb26b7edeb6aed929a3efe19) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - A Standard Schema without the optional `types` member now infers its output from the successful `validate()` result (awaited) instead of `unknown` in store fields, env variables, and schema-backed flags and arguments; declared `types.output` still wins. `defineEnv()` now rejects a literal default outside literal `choices` and an async `parse` at compile time, as `defineFlag()` does. A store schema whose output is not JSON data now fails with a `FIX_JSON_OUTPUT` message instead of "not assignable to type 'never'". `@crustjs/effect` exports the `HandlerInput` type that `service()` requires, and `@crustjs/core/tooling` exports `LocalValueBrand`.
- Updated dependencies [[`6a7e073`](https://github.com/chenxin-yan/crust/commit/6a7e073c4cb59452a03f41cbe656fd03e2b56dc9), [`a805be3`](https://github.com/chenxin-yan/crust/commit/a805be3923e60e64e34fb3ac49a41b9f4b7cf71a), [`fd54147`](https://github.com/chenxin-yan/crust/commit/fd541473c362c3f0c1054513ca00bbd681287d78), [`3c78cc9`](https://github.com/chenxin-yan/crust/commit/3c78cc9cc461be383551f599e838cb1e7253a4a1), [`f935d7a`](https://github.com/chenxin-yan/crust/commit/f935d7a2a71bebbb1da8201c112d3c688ed50f53), [`4f4d9e9`](https://github.com/chenxin-yan/crust/commit/4f4d9e9eb44a7f43577bfd883ae7959dd112ac64), [`80a8c62`](https://github.com/chenxin-yan/crust/commit/80a8c62389994bd5368c96464e4f7d7b74ef222a), [`8bf19e2`](https://github.com/chenxin-yan/crust/commit/8bf19e2627ccf49a74792ae84d363718ebc04b9f), [`0cdd29f`](https://github.com/chenxin-yan/crust/commit/0cdd29fb72ff71e67348f5d7e8cae75753cfaed5), [`324fb81`](https://github.com/chenxin-yan/crust/commit/324fb814c9ee55d3824e520f719e80de010fd83e), [`cc3048c`](https://github.com/chenxin-yan/crust/commit/cc3048cb281e4f6cf556e81ed7358d7e2fb0e52c), [`484e055`](https://github.com/chenxin-yan/crust/commit/484e0552aeadbaa4103bc61553f1183ee25b212c), [`2821b47`](https://github.com/chenxin-yan/crust/commit/2821b479175e77e513330ac5100b50ac159573a7), [`6e4e59b`](https://github.com/chenxin-yan/crust/commit/6e4e59bfa71d72daf39ceebc752e27d29b0449af), [`014d5aa`](https://github.com/chenxin-yan/crust/commit/014d5aa41499d1a0cc69f83589a0ff7a0f0432c7), [`46ab354`](https://github.com/chenxin-yan/crust/commit/46ab3549974b98b36329471cf212e3171e8fdf5e), [`da6dace`](https://github.com/chenxin-yan/crust/commit/da6dacef13b95abcbe5472ebaf1de441cddb0003), [`0a2c6b1`](https://github.com/chenxin-yan/crust/commit/0a2c6b198b07b693789f10a4c0532f27b94a6a9d), [`8544498`](https://github.com/chenxin-yan/crust/commit/854449869f795f00505952dc04d653f2e7f6f923), [`d5a9522`](https://github.com/chenxin-yan/crust/commit/d5a9522f11836b7c6beac79901f87f6d74d608a2), [`4208178`](https://github.com/chenxin-yan/crust/commit/420817832f065c875e836b86deac832f84d86828), [`7e2da48`](https://github.com/chenxin-yan/crust/commit/7e2da482af5a21d27a2d32839a051cc6e0c36974), [`e974d05`](https://github.com/chenxin-yan/crust/commit/e974d05834785604ed16551613baec9e7a961c4a), [`8876005`](https://github.com/chenxin-yan/crust/commit/887600526c5a01229f00c26cd81ba86bf1305001), [`9592652`](https://github.com/chenxin-yan/crust/commit/95926524d877ebc6d20307095408bac2f5fa95d4), [`0ab1ca1`](https://github.com/chenxin-yan/crust/commit/0ab1ca1e69caa38a872a2cf36266b200664d5228), [`2209085`](https://github.com/chenxin-yan/crust/commit/22090852b5d212756be2ed9d1a2411dbb688f912), [`8ff9c6a`](https://github.com/chenxin-yan/crust/commit/8ff9c6abeaf3b89adb90f72c533d98d5c13ccce9), [`a074f45`](https://github.com/chenxin-yan/crust/commit/a074f454a28611f0a0a1f3d0bab8df50b235960d), [`48823e8`](https://github.com/chenxin-yan/crust/commit/48823e82c50f583b990b99f49f5441bcf0280723), [`9a0d85c`](https://github.com/chenxin-yan/crust/commit/9a0d85c70560a394781f976949a517cba6515bcb), [`09a6808`](https://github.com/chenxin-yan/crust/commit/09a68080e8809b507dbcd0c581bd9942b186f44b), [`02993c7`](https://github.com/chenxin-yan/crust/commit/02993c71a43cafa1cbbd9853bf00e991efccb1cb), [`3273ceb`](https://github.com/chenxin-yan/crust/commit/3273ceb045554c446ac7da4937885700bf349d17), [`97e8def`](https://github.com/chenxin-yan/crust/commit/97e8def311a44507f4c06f16843f840bfa587d12), [`d863ca6`](https://github.com/chenxin-yan/crust/commit/d863ca674800fe6a1595187378129c2bef86a9f6), [`75555f3`](https://github.com/chenxin-yan/crust/commit/75555f37d8624114c02cf8af3cace0e6826aef02), [`76c59f8`](https://github.com/chenxin-yan/crust/commit/76c59f8df5e91ae09e96cd1e6fe8f85d22ecb6d7), [`de79812`](https://github.com/chenxin-yan/crust/commit/de798128f888f9525fd7b58adce9366f4c8f9610), [`5530b8f`](https://github.com/chenxin-yan/crust/commit/5530b8f67b329928696a4102efc73e9a3f6153cf), [`3f6a973`](https://github.com/chenxin-yan/crust/commit/3f6a973e7765856a36444c7a14e96b96a6faee14), [`25b631d`](https://github.com/chenxin-yan/crust/commit/25b631d0236c7b3c99eb69d19fb52c24a2f65043), [`516bb0a`](https://github.com/chenxin-yan/crust/commit/516bb0a6bff1aa10c31080b799ef76c54ec12331), [`34df0c6`](https://github.com/chenxin-yan/crust/commit/34df0c604910ceab083a7e88910cc510da4a5c5a), [`83d1670`](https://github.com/chenxin-yan/crust/commit/83d16708c0e107f264f3b7089228c562d74abfd3), [`a411ccb`](https://github.com/chenxin-yan/crust/commit/a411ccb1b09eb05dd372757549631f429587981f), [`6fdb8a6`](https://github.com/chenxin-yan/crust/commit/6fdb8a642b79a176d60d9a3d4be3431493201052), [`27f5832`](https://github.com/chenxin-yan/crust/commit/27f583260be2ad90544dd85d5653f7ab23255cff), [`ce12aed`](https://github.com/chenxin-yan/crust/commit/ce12aed7a34275c49b54340d1995378afedfa2a6), [`1880c41`](https://github.com/chenxin-yan/crust/commit/1880c4108324d215baca5528a39ac779ec99329d), [`643beb2`](https://github.com/chenxin-yan/crust/commit/643beb264f5b206177110dd947b258f47cc68073), [`3f0db61`](https://github.com/chenxin-yan/crust/commit/3f0db6189a1e33d3c5e9dbee44624feadc8a7cb0), [`aad9c15`](https://github.com/chenxin-yan/crust/commit/aad9c156dd89b3283e73cb420aac724d2f3598eb), [`708e181`](https://github.com/chenxin-yan/crust/commit/708e181f0de97b81b77d64261f754e2649af1761), [`4e2c3d7`](https://github.com/chenxin-yan/crust/commit/4e2c3d73577561d447e0ef58f7fc521b8a6fa3fa), [`1880c41`](https://github.com/chenxin-yan/crust/commit/1880c4108324d215baca5528a39ac779ec99329d), [`0cf0914`](https://github.com/chenxin-yan/crust/commit/0cf091408ad9e1251b6e8f42712b20299e591309), [`71cd6dd`](https://github.com/chenxin-yan/crust/commit/71cd6dd8b0e5af788e11ccd68616b3c7b1c693ba), [`d64f307`](https://github.com/chenxin-yan/crust/commit/d64f30727fd3d28dcb26b7edeb6aed929a3efe19)]:
  - @crustjs/core@0.6.0

## 0.2.3

### Patch Changes

- [#484](https://github.com/chenxin-yan/crust/pull/484) [`1f7b266`](https://github.com/chenxin-yan/crust/commit/1f7b26648e412d0c6170c2866fb6ec97aa907f14) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Update the package description shown on npm and in the README.

## 0.2.2

### Patch Changes

- [#480](https://github.com/chenxin-yan/crust/pull/480) [`1463c45`](https://github.com/chenxin-yan/crust/commit/1463c458fa1f48e8ab3769de5b3ab58f9b18b04d) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Support the stable Effect v4 release. The `effect` peer dependency is now `^4.0.0`, so installs of `4.0.0-rc.*` prereleases are no longer in range. Upgrade with `bun add effect@4`.

## 0.2.1

### Patch Changes

- [`3b9245a`](https://github.com/chenxin-yan/crust/commit/3b9245a765fd48ef0625c22d1991b7cd6a91dc45) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Update MCP SDK and the supported Effect RC and OpenTUI dependency versions.

- [#469](https://github.com/chenxin-yan/crust/pull/469) [`1984299`](https://github.com/chenxin-yan/crust/commit/1984299962d29641ed1b9741f1ed252a1b3f8e1b) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Raise the minimum supported Node.js version to 24. Remove the Node 22 disposal-stack fallback and use native AsyncDisposableStack on all supported runtimes. Update generated Node projects to require Node 24 and use @types/node 24.

## 0.2.0

### Minor Changes

- [#454](https://github.com/chenxin-yan/crust/pull/454) [`0b835c2`](https://github.com/chenxin-yan/crust/commit/0b835c20b9bcf09e9dea7f179eeecd43a9c50763) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Add typed environment Contexts with redacted validation errors and command-scoped help/man sections. Reuse the core flag value pipeline and preserve ENV errors in the Effect adapter.

### Patch Changes

- [#462](https://github.com/chenxin-yan/crust/pull/462) [`fe08f18`](https://github.com/chenxin-yan/crust/commit/fe08f1887a7b36e68741102c0c7d0586b5a12a35) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Skip Layers shadowed by a same-name descendant Context in handler(), so a descendant plain Context stays lazy and no longer fails the action
- Updated dependencies [[`bc3cbb2`](https://github.com/chenxin-yan/crust/commit/bc3cbb250974fcdba4ce2f50ee4b6b90a1f16c30), [`c4f44d6`](https://github.com/chenxin-yan/crust/commit/c4f44d6f9e3dd206154d0b18a84fb75464dc2dfe), [`0b835c2`](https://github.com/chenxin-yan/crust/commit/0b835c20b9bcf09e9dea7f179eeecd43a9c50763), [`eb9928d`](https://github.com/chenxin-yan/crust/commit/eb9928d60edc3033652ad55a3a019e790dafdf06), [`4977f33`](https://github.com/chenxin-yan/crust/commit/4977f33e87a928d968202af40f9729e390b7df93)]:
  - @crustjs/core@0.5.0

## 0.1.3

### Patch Changes

- [#445](https://github.com/chenxin-yan/crust/pull/445) [`2482d70`](https://github.com/chenxin-yan/crust/commit/2482d70fb50981bafad1283992fbf1fc16953312) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Publish @crustjs/effect under the default latest npm dist-tag instead of next, and update installation instructions.

## 0.1.2

### Patch Changes

- Updated dependencies [[`0e1799b`](https://github.com/chenxin-yan/crust/commit/0e1799bb99cfcc73fa24bf288068600fc01dc7bb), [`0e1799b`](https://github.com/chenxin-yan/crust/commit/0e1799bb99cfcc73fa24bf288068600fc01dc7bb)]:
  - @crustjs/core@0.4.0

## 0.1.1

### Patch Changes

- [#424](https://github.com/chenxin-yan/crust/pull/424) [`52e0938`](https://github.com/chenxin-yan/crust/commit/52e0938ceee270340c366afb59f756d455d1623a) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - `handler()` and `layer()` run the Effect program and Layer builds with the invocation's `ctx.signal`. Caller cancellation or Ctrl-C during `execute()` interrupts the fibers, including interruptible Layer acquisition, and hands Layer finalizers the interruption Exit. Signal interruption becomes an `AbortError` and exits 130 even when the caller supplies a custom abort reason. Cleanup runs without the aborted signal so finalizers can finish.

## 0.1.0

### Minor Changes

- [#396](https://github.com/chenxin-yan/crust/pull/396) [`015bcdb`](https://github.com/chenxin-yan/crust/commit/015bcdb1e9ca9285d3029794c573bb3f3ea3aa73) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Breaking: service(factory) now requires the provided Context to come from that same factory, including its .of() doubles. Different same-name factories fail through CrustDefinitionError rather than returning a value with an unchecked type. Add a typechecked Effect documentation example.

### Patch Changes

- [#377](https://github.com/chenxin-yan/crust/pull/377) [`c15d855`](https://github.com/chenxin-yan/crust/commit/c15d855b43d55605a310719c63f50d89c23a416d) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Add `@crustjs/effect`, an Effect.ts v4 adaptor for Crust.
  
  - `layer(name, layer)` turns one fully composed Layer into an ordinary Crust Context. The Layer is built in a fresh Scope and closed by Crust's reverse-order invocation cleanup, handing finalizers the handler's `Exit`.
  - `handler(fn)` adapts an Effect-returning function or a generator (`function*`) to a Command Action. Every `layer()` on the command path is built up front and its services provided, with requirements checked at compile time; failures rethrow the original error so `execute()` rendering is unchanged, and interruption maps to Crust's `AbortError` cancellation path.
  - `service(factory)` pulls a plain Crust Context lazily from inside a handler program.
  - Tagged errors `CrustDefinitionError`, `CrustValidationError`, `CrustParseError`, and `CrustCommandNotFoundError` wrap the Core error codes for `Effect.catchTag`, plus `fromCrustError` and `tryCrust`. Prompt cancellation (`AbortError`) becomes Effect interruption.
  
  `effect` 4.x prerelease is a peer dependency; the package publishes under the `next` dist-tag.

- [#396](https://github.com/chenxin-yan/crust/pull/396) [`015bcdb`](https://github.com/chenxin-yan/crust/commit/015bcdb1e9ca9285d3029794c573bb3f3ea3aa73) Thanks [@chenxin-yan](https://github.com/chenxin-yan)! - Match service() against the effective last same-name Context provider, rejecting shadowed factories while preserving same-factory doubles.
- Updated dependencies [[`c15d855`](https://github.com/chenxin-yan/crust/commit/c15d855b43d55605a310719c63f50d89c23a416d), [`955f85c`](https://github.com/chenxin-yan/crust/commit/955f85c130400c7c8d0e63efa9b16807482dba3e), [`e450975`](https://github.com/chenxin-yan/crust/commit/e450975f70d9dffda5fe068b55d56c48eb17ab44), [`015bcdb`](https://github.com/chenxin-yan/crust/commit/015bcdb1e9ca9285d3029794c573bb3f3ea3aa73), [`33cd937`](https://github.com/chenxin-yan/crust/commit/33cd93792366803f2b33fac16fc4ab99057f9b0b), [`015bcdb`](https://github.com/chenxin-yan/crust/commit/015bcdb1e9ca9285d3029794c573bb3f3ea3aa73), [`19c99e7`](https://github.com/chenxin-yan/crust/commit/19c99e77ffcff792527064354b2c5b9d756c51df), [`015bcdb`](https://github.com/chenxin-yan/crust/commit/015bcdb1e9ca9285d3029794c573bb3f3ea3aa73), [`015bcdb`](https://github.com/chenxin-yan/crust/commit/015bcdb1e9ca9285d3029794c573bb3f3ea3aa73), [`9961a9b`](https://github.com/chenxin-yan/crust/commit/9961a9ba254ba1b58746ea0c6e8b43c76a9268e3), [`9961a9b`](https://github.com/chenxin-yan/crust/commit/9961a9ba254ba1b58746ea0c6e8b43c76a9268e3), [`1a919d7`](https://github.com/chenxin-yan/crust/commit/1a919d773f592cab65afd8d8f437c7947016523d)]:
  - @crustjs/core@0.3.0
