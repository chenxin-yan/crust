---
"@crustjs/openapi": patch
---

Use the build index to load generated OpenAPI commands without copying the spec's paths or repeating name and collision checks. This especially speeds up commands and `api preview` when groups share the full spec.
