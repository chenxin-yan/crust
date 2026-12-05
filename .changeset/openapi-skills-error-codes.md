---
"@crustjs/openapi": minor
"@crustjs/skills": minor
---

`ApiResponseError` has the `code` `API_RESPONSE`, and the skills errors have `SKILL_CONFLICT`, `SKILL_SOURCE_CONFLICT` and `SKILL_SOURCE_UNAVAILABLE`, so `--json` and MCP print a code an agent can branch on. The new own property also appears when such an error is spread or passed to `JSON.stringify()`.
