---
"crustjs": minor
---

**Breaking:** Install the Help and Config commands as independent Extensions. Omit an Extension to keep its implementation out of the bundle.

- Replace `.extend(help({ command: helpCommand }))` with `.extend(help(), helpCommand())`. Use `help()` for `--help` and `helpCommand()` for `help [command...]`. In command gates, compare `command.extension` with `helpCommand.id`. Keep `help` in section filters.
- Remove `command: configCommand` from `defineConfig()`. Replace `.extend(config.extension)` with `.extend(configFlags(config))` for file-backed flags and the Configuration section. Add `configCommand(config)` where you want `config get`, `set`, `unset` and `list`. Typed `run()` now checks these subcommand paths. In gates, replace `config.extension.id` with the id of the `configCommand(config)` Extension, not `configFlags(config).id`.
- Rename either command with `helpCommand({ commandName: "guide" })` or `configCommand(config, { commandName: "settings" })`.
