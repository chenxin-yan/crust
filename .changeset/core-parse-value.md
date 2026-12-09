---
"@crustjs/core": minor
"@crustjs/env": patch
"@crustjs/config": patch
---

**Breaking:** upgrade `@crustjs/core` together with `@crustjs/env` and `@crustjs/config` if your CLI uses them: an older Env or Config fails to load with this Core, and this release's with an older Core. `@crustjs/core/tooling` exports `parseValue(def, text, subject)` and no longer exports `parseFlagValues()` or the `FlagEnvironment` type. Replace a `parseFlagValues()` call with one `parseValue()` call per value, passing the variable's text yourself.

`parseValue()` converts one declared value from its text as the text of a flag's environment variable is converted: `delimiter`, `choices`, `parse` or built-in coercion, the `default` for text that holds no value, `required`, then the definition's Standard Schema. It resolves to `{ value }`, and its built-in messages call the value by `subject`, your words for it.

```ts
// before
const { port } = await parseFlagValues({ port: { type: "number", env: "PORT" } }, process.env);
// after
const { value: port } = await parseValue({ type: "number" }, process.env.PORT, "$PORT");
```

`parseValue()` reads no `env`, checks no `requires` and takes no `count` or `exclusive` definition: choose the variable and pass its text. Built-in conversion messages do not repeat the text, but a `parse` function's message and cause, a schema's issue messages and paths, and an error a schema throws are passed on as written.

An invalid JSON value's message now leads with an example and gives the quoting tip for the command line only; the type error for an async `parse` suggests `schema` instead of `run()`.

- **`@crustjs/env`:** a variable whose schema fails with an empty `issues` list is now rejected. Before, its text was returned unvalidated.
- **`@crustjs/config`:**
  - A setting no command takes as a flag is no longer checked for flag spellings: a `short` longer than one character no longer makes reading it throw `DEFINITION`.
  - The error for a setting's `default` that its own `parse` refuses names the setting (`Failed to parse "when": …`) instead of `--value`.
  - The message a setting's `parse` throws is shown as written. Before, text in it that matched Core's own wording was replaced.
