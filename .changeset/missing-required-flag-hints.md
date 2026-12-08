---
"@crustjs/core": minor
"@crustjs/config": patch
---

The error for a missing required flag now lists other ways to provide the value:

```text
Missing required flag "--org". You can also:
  - set environment variable ACME_ORG
  - set "org" in acme.config.json
  - set "org" in /home/me/.config/acme/config.json
```

- **`@crustjs/core`:**
  - A flag with `env` gets a step for its variables: `Missing required flag "--token". You can also set environment variable APP_TOKEN`. Two or more steps are listed one per line. A flag without `env` keeps its message, as does a required list flag or argument passed an empty value (`--tags ""`), which no variable or stored value can fill. A required exclusive group lists its visible members' variables. `parseFlagValues()` follows the same rules.
  - A `defaults` hook may return `hints: { args?, flags? }`: other ways to provide a value it could not supply, each a string or an array of strings, written as a lowercase step such as `set "region" in acme.config.json` or `run "acme login"`. Core shows them only when a required argument or flag is still missing at validation, after the step for the flag's variables. Hints supply no value and leave `ctx.sources` unchanged.
- **`@crustjs/config`:**
  - A required setting read through `config.flag()` that nothing sets now fails with its variables and its key in each file that may hold it, under `execute()`, `--json` and typed `run()` alike, as shown above.
  - The error from `config.get()` for a missing required setting uses the same steps, under `Missing setting "org" of acme. You can:`, and lists both files for a setting of the `both` group instead of only the user's.
