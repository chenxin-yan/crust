---
"create-crust": patch
---

By default, `create-crust` reports successful scaffolds from the first run, including CI. It sends only the initializer version and whether the run was in CI. Outside CI, it shares a monthly activity count with `crust` without sending an installation ID. Set `CRUST_TELEMETRY=0` before running or use `npx @crustjs/cli telemetry disable` to opt out of both tools.
