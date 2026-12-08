---
"@crustjs/crust": minor
---

Add build-time constants to `crust build`: `--define KEY=VALUE` (repeatable), `package.json` `crust.define`, and the `define` option of `build()`.

- Each key is an expression to replace, such as `process.env.APP_RELEASE`. Its constant replaces it in every bundle and binary, and in the entry while its Command Snapshot is prepared, so generated skills and man pages agree with what the built CLI reports. No environment variable changes a replaced read when the CLI runs; a `crust.external` package is not bundled and keeps its own reads.
- The flag's value is always a string. `crust.define` and the `define` option also take numbers, booleans, and `null` for a key that is not a `process.env.NAME`; the flag and the option override `crust.define` per key.
- `process.env.PUBLIC_*` keys are rejected, because a set `PUBLIC_*` variable is embedded ahead of a constant of the same name; `process.env.CRUST_INTERNAL_*` keys and `__CRUST_BUILT__` are reserved.
