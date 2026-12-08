---
"@crustjs/crust": minor
"create-crust": patch
---

The `crust` and `create-crust` CLIs use more of Crust's own Extensions.

- **`crust`:**
  - `crust build --json` prints the build result as one line of JSON on stdout, `{ "stageDir", "artifacts", "reports" }`, and sends progress to stderr. The `build` command now returns what `build()` resolves to.
  - `crust completion <shell>` prints a tab-completion script for bash, zsh, fish, or PowerShell.
  - `crust skills install` links a skill that teaches a coding agent the `crust` commands. The packages also ship man pages.
  - On a terminal, `crust publish` sends what `npm publish` prints to stderr, so stdout carries only the command's own lines and, with `--json`, nothing else.
- **`create-crust`:**
  - A mistyped flag is answered with the closest one: `Unknown flag "--runtme". Did you mean "--runtime"?`
  - The closing `Next steps:` block comes from `nextSteps()`, so it is written to stderr and stdout ends with `Created <name>!`.
