---
"@crustjs/extensions": minor
"@crustjs/mcp": minor
"@crustjs/skills": minor
"@crustjs/utils": minor
"@crustjs/prompts": minor
"@crustjs/tui": minor
"@crustjs/core": minor
---

An agent can branch on a failure's code, and the indexes it reads no longer repeat the flags every command shares.

- `json()` prints an error's `code` when it is an identifier-like string, such as Node's `ENOENT` or your own `NOT_FOUND`: `{"code":"NOT_FOUND","message":"No item 2"}`. An MCP tool failure starts with that code instead of the error's class name. Only the shape is checked, so a code of that shape set by a library you call is printed too. `ConfirmationRequiredError` has the code `CONFIRMATION_REQUIRED`, and the `NonInteractiveError` of `@crustjs/prompts` and `@crustjs/tui` has `NON_INTERACTIVE`. `@crustjs/utils/json` exports `errorCode(error)`, which reads it.
- An unknown command prints as JSON when `--json` is typed before any `--`: `my-cli delpoy --json` writes `{"code":"COMMAND_NOT_FOUND","message":"Unknown command \"delpoy\".","details":{…}}` to stderr, where `json()` alone printed Core's plain `Error:` line and `didYouMean()` printed its own text. With `didYouMean()` the JSON message ends with its suggestion, whatever the `.extend()` order.

**Behavior change:** `details.parentCommand`, the parent's whole Command Snapshot, is no longer enumerable on the `COMMAND_NOT_FOUND` errors that Core, `help`, and `schema` raise and that `unknownCommand()` returns. `JSON.stringify(error)`, `json()`, a spread, and `Object.keys(error.details)` leave it out, and serializing the error no longer builds every lazy command; read it as `error.details.parentCommand`. `details.available` still names the commands.

**Behavior change:** the `--llms` index of two or more commands lists a flag once, under "Global flags" before the commands, when every command inherits it with the same definition, such as `--help` or `--json`. Each command still lists the rest of its flags.

**Behavior change:** a generated skill documents such a flag once, under "Global Flags" in `SKILL.md`, and each command's file links there instead of repeating it.

`@crustjs/core/tooling` exports `sharedInheritedFlags(commands)`, which both renderers use: the flags every one of two or more given commands inherits with one definition. A flag that two Contexts define differently under one name is not shared, even where the two print alike, and a member of an exclusive group is shared only when the whole group is the same.
