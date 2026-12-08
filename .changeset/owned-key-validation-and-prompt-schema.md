---
"@crustjs/core": minor
"@crustjs/extensions": minor
"@crustjs/completion": minor
"@crustjs/config": patch
"@crustjs/mcp": patch
---

Tighten Extension-owned definition keys and add inline Standard Schema validation for `prompts()`:

- **`@crustjs/core`:**
  - `.owns({ args?, flags?, commands? })` scopes owned definition keys per surface, detects conflicting owners across Extensions (`duplicate-owner`) unless both opt into `shared: true`, and supports per-key validators (`invalid-owned-key`) that run from source and in `crust build` (stripped from built artifacts).
  - New `ValueFlagExtras` augmentation interface for keys valid only on value-taking flags (`boolean`, `count`, and `exclusive` flags reject them at compile time).
  - `ExtensionContext.bindText(input, { validate: true })` validates Standard Schemas on the supplied arguments and flags before committing them.
- **`@crustjs/extensions/prompts`:** `prompts()` now validates Standard Schemas inline during `input()` prompts so users can fix invalid answers immediately, and rejects `prompt` on unsupported definitions (`count`, `exclusive` groups/members, repeatable/variadic lists without `choices`) during definition checks.
- **`@crustjs/completion`:** `complete` now augments `ValueFlagExtras` (rejected on `boolean`, `count`, and `exclusive` flags at compile time) and validates definitions via `.owns()`.
- **`@crustjs/config` & `@crustjs/mcp`:** scope `config` to flags (`shared: true`) and `mcp` to commands.
