# Define commands and inputs

## Choose a route

Use `defineCommand(name, meta?)` from `crustjs` for roots, groups and leaves. Attach children with `.add(...commands)` in one call rather than reassigning a changing builder type in a loop. This keeps literal paths available to `run()`. Use `.as(name)` for a copy without the original aliases. Keep [entry-only Extensions](extensions.md) off reusable children.

Finish with synchronous `.defer(command => …)` only when building a large subtree would slow parent help or sibling commands. Keep it pure: routing, snapshots and builds can expand it, and a failed expansion may run again.

A matching child or alias wins over a positional. A parent action is a fallback, not middleware. Put child flags after the child's name. Local flags don't propagate: reuse `defineFlag()` for the same input, or put flags that configure a [shared service](contexts.md) on its Context.

Prefer a function for shared logic. Use `runCommand(context, path, input)` only to run another command's validation and hooks. It starts a new invocation without caller `provide` overrides. Check its outcome and deliberately forward output and status.

## Choose a representation

- Use `.args({ name: "file", type: "path", required: true })` for a filesystem operand. Crust resolves it from the working directory and expands `~`. For a literal `-` meaning stdin, keep a string and branch before path resolution. Put required positionals before optional ones.
- Use `.flags({ "dry-run": { type: "boolean" } })` for a switch and read `flags["dry-run"]`. Omission is different from false. Use `negatable: true` when an explicit negative must beat an environment fallback. Use `multiple: true` for repeated values (`delimiter` to split text) and `type: "count"` for a repetition count. Declare alternatives with `type: "exclusive"` and dependencies with `requires` so invalid combinations fail before the action.
- Prefer `choices` for a closed string set and `type: "integer"` with `min` and `max` for bounded counts. Pick a valid default yourself: numeric bounds don't validate defaults. For one synchronous string conversion use `type: "string"` with `parse` and throw on failure. Keep it pure; error handling can run it again.
- For a Standard Schema, give it ownership of requiredness, defaults, choices and transformation. Omit `type` on a schema argument. On a schema flag keep a token type: `string` for text, `boolean` for a switch, `json` for a parsed JSON value. Accept the actual input shape, not the desired output type. Tools can probe schemas with missing values.

## Forward words deliberately

A normal `--` ends flag parsing but words still fill declared positionals. Use `variadic: "afterDoubleDash"` for a separate tail. A bare `--` or typed `extra: []` supplies `[]` and skips the default. For an optional tail without a default, check `args.extra === undefined` for omission instead of scanning argv. Use `args.extra ?? []` when forwarding both cases alike.

Use `variadic: "passthrough"` when the wrapped program owns everything from the first positional onward, including later flags. Test with the child's own `--help` and verify the exact forwarded array, not a joined shell string.
