---
"@crustjs/crust": minor
"@crustjs/core": patch
"@crustjs/man": patch
"@crustjs/mcp": patch
"@crustjs/skills": patch
---

`crust build` leaves out the parts of Core a CLI never uses, so runtime packages and binaries are smaller: 23.8 KB gzip instead of 28.0 KB for a 30-command Node package with `help()` and `version()`.

- Before bundling, the build searches the bundled code outside Core for the names that reach three features: structured input (`run`, `at`, `runCommand`, `bindInput`, `bindText`, `defaults`), Contexts (`use`, `provide`), and the stdin reader (`stdin`). A feature nothing names is left out, and the build prints the result on a `Features:` line. A name counts as a member, a quoted key, or a destructured name.
- A call that reaches a left-out feature without naming it, such as `app[method]()` with a name computed at run time, throws, and `crust build left structured input out of this CLI, but a call reached it` is written to stderr. Set the new `"crust": { "prune": false }` in `package.json` to keep everything. A build with `crust.bunPlugins`, a runtime package with `crust.external`, a Node.js build whose entry starts with a `bun` shebang, and a build whose code loads a module by a computed path keep every feature.
- Core no longer makes a Node runtime package carry Bun's helper for `await using`.
- Importing a helper from `@crustjs/man`, `@crustjs/mcp`, or `@crustjs/skills` without calling its Extension no longer bundles the Extension.
