---
"@crustjs/core": minor
"@crustjs/config": patch
---

The error for a missing required flag now says where its value can be set:

- **`@crustjs/core`:**
  - `Missing required flag "--token"` is followed by the flag's `env` variables: `Missing required flag "--token": set $APP_TOKEN`. A flag without `env` keeps the message it had, as does a required list flag or argument given empty (`--tags ""`), which no variable or stored value can fill. A required exclusive group names its listed members' variables. The same holds for `parseFlagValues()`.
  - A `defaults` hook may return `hints: { args?, flags? }`, places where a value it could not supply may be set, each one string or a list. Core names them only in the error for a required argument or flag that is still missing at validation, after the variables: `Missing required flag "--region": set $ACME_REGION or "region" in acme.config.json`. Hints bind nothing and leave `ctx.sources` unchanged.
- **`@crustjs/config`:**
  - A required setting taken as a flag with `config.flag()` that nothing gives now fails with its variables and its key in each file that may hold it, under `execute()`, `--json` and typed `run()` alike: `Missing required flag "--org": set $ACME_ORG or "org" in acme.config.json or /home/me/.config/acme/config.json`.
  - `config.get()`'s error for a missing required setting of the `both` group names both files, not only the user's: `Missing setting "org" of acme: set $ACME_ORG or "org" in acme.config.json or /home/me/.config/acme/config.json`, without the trailing period it had.
