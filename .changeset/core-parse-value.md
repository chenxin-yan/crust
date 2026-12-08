---
"@crustjs/core": minor
"@crustjs/env": patch
"@crustjs/config": patch
---

**Breaking:** `@crustjs/core/tooling` exports `parseValue(def, text, subject)` and no longer exports `parseFlagValues()` or the `FlagEnvironment` type. Replace a `parseFlagValues()` call with one `parseValue()` call per value, passing the variable's text yourself.

`parseValue()` converts one declared value from its text as the text of a flag's environment variable is converted: `delimiter`, `choices`, `parse` or built-in coercion, the `default` for text that holds no value, `required`, then the definition's Standard Schema. It resolves to `{ value }`, and its built-in messages call the value by `subject`, your words for it.

```ts
// before
const { port } = await parseFlagValues({ port: { type: "number", env: "PORT" } }, process.env);
// after
const { value: port } = await parseValue({ type: "number" }, process.env.PORT, "$PORT");
```

`parseValue()` reads no `env`, checks no `requires` and takes no `count` or `exclusive` definition: choose the variable and pass its text. Built-in conversion messages do not repeat the text, but a `parse` function's message and cause and a schema's issue messages are passed on as written.

- **`@crustjs/env`:** no change in behavior; it now needs the `@crustjs/core` of this release.
- **`@crustjs/config`:**
  - The error for a setting's `default` that its own `parse` refuses names the setting (`Failed to parse "when": …`) instead of `--value`.
  - The message a setting's `parse` throws is shown as written. Before, text in it that matched Core's own wording was replaced.
