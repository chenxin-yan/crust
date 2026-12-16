---
"crustjs": minor
---

**Breaking:** Opt into the built-in Help and Config commands by passing the imported command to the base factory. Replace `helpWithCommand()` with `help({ command: helpCommand })` from `crustjs/extensions`, and `defineConfigWithCommand(options)` with `defineConfig({ ...options, command: configCommand })` from `crustjs/config`. Use `help` in section filters. Omit the contribution to leave its implementation out of your bundle.

To rename the command from `completion`, `schema`, `search`, `skills` or `telemetry`, change `command` to `commandName`. For example, use `search({ commandName: "find" })`. Standalone completion renderers ignore `commandName` on shared options and always suggest `completion` in script headers.

Call `skills()` without an empty options object. The factory types `SkillOptions` and `SkillExtension` are now `SkillsOptions` and `SkillsExtension`.
