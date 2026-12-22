---
"crustjs": minor
---

Import `apiClient` from `crustjs/openapi` when you only need a typed client. Register it with `.extend(client)` and declare `.use(client)` where you read `ctx.api`. The client ships the pinned spec without generated commands or raw endpoint access.
