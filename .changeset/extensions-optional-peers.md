---
"@crustjs/extensions": minor
---

**Breaking:** `confirmation` and `ConfirmationRequiredError` are imported from `@crustjs/extensions/confirmation`, `telemetry` from `@crustjs/extensions/telemetry`, and `updateNotifier` from `@crustjs/extensions/update-notifier`, each with its types. `@crustjs/prompts` and `@crustjs/store` are optional peers: install `@crustjs/prompts` to use `confirmation` or `prompts()`, and `@crustjs/store` to use `telemetry` or `updateNotifier`. A CLI that uses none of them no longer installs either.
