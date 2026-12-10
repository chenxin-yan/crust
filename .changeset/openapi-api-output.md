---
"@crustjs/openapi": minor
---

**Breaking:** `api` returns its data as the command result, and refuses a binary body, when the Renderer selected for the invocation renders the result, as `json()`'s does under `--json`, instead of when a flag named `json` is set. A custom Renderer with `result` gets the data too, and a `--json` flag of another Extension no longer changes what `api` prints. If your own `--json` flag relied on this: to keep `api` returning its data, have the flag select a Renderer with `result`; to keep `api` writing the body, leave the Renderer without `result`. The binary-body error no longer names `--json`.
