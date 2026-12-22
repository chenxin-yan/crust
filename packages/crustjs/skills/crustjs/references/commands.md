# Define commands and inputs

## Choose a route

Define every command—root, group, or leaf—with `defineCommand(name, meta?)` from `crustjs` and attach children with `.add(...definitions)`. Chain `.args()`, `.flags()`, `.use()`, `.provide()`, `.add()`, `.group()`, `.extend()`, `.result()`, `.action()`, and `.print()` directly on it. Callers with no extra policies can pass any command directly to `execute()` or `.add()`. Subtree Extensions can attach to any command; keep entry-only Extensions (`{ scope: "root" }` or `.renderer()`) in the entry module. Use `.as(name)` to register a copy under a different name without its aliases. Inside `.group(title, g => ...)`, use `g.add()` for a command group or `g.flags()` for a flag group.

Reserve terminal synchronous `.defer((command) => command...)` for genuinely expensive declaration work (such as a large generated subtree) that parent help and sibling commands shouldn't construct. Keep `.defer()` callbacks pure and free of I/O: routing, snapshots and build validation can all expand them, and failed expansions can run again.

A matching subcommand or alias wins over a positional. A parent action is a default, not middleware for its children. Local `.flags()` never carry over to subcommands; put a child-only flag after the child's name. For a collection of definitions, pass `.add(...commands)` once rather than assigning changing builder types in a loop. Let literal names and the builder infer the action input.

## Choose a representation

- Use `.args({ name: "file", type: "path", required: true })` for a filesystem operand. Crust resolves it from the working directory and expands `~`. For a literal `-` meaning stdin, keep a string and branch before path resolution. Put required positionals before optional ones.
- Use `.flags({ "dry-run": { type: "boolean" } })` for a switch and read `flags["dry-run"]`. Omission is different from false. Use `negatable: true` when an explicit negative must beat an environment fallback. Use `multiple: true` for repeated values and `type: "count"` for a repetition count.
- Prefer `choices` for a closed string set and `type: "integer"` with `min` and `max` for bounded counts. Pick a valid default yourself: numeric bounds don't validate defaults. For one synchronous string conversion use `type: "string"` with `parse` and throw on failure. Keep it pure; error handling can run it again.
- For a Standard Schema, give it ownership of requiredness, defaults, choices and transformation. Omit `type` on a schema argument. On a schema flag keep a token type: `string` for text, `boolean` for a switch, `json` for a parsed JSON value. Accept the actual input shape, not the desired output type. Tools can probe schemas with missing values.

## Forward words deliberately

A normal `--` ends flag parsing but words still fill declared positionals. Use `variadic: "afterDoubleDash"` for a separate tail. A bare `--` or typed `extra: []` supplies `[]` and skips the default. For an optional tail without a default, check `args.extra === undefined` for omission instead of scanning argv. Use `args.extra ?? []` when forwarding both cases alike.

Use `variadic: "passthrough"` when the wrapped program owns everything from the first positional onward, including later flags. Test with the child's own `--help` and verify the exact forwarded array, not a joined shell string.
