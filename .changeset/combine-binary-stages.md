---
"@crustjs/cli": minor
---

Use `crust combine <stages...>` to assemble a Bun or Node.js binary release from separate runners before `crust publish`. The command validates the configured target set, rebuilds the launchers and replaces `.crust/` only after validation succeeds.
