---
"@crustjs/openapi": minor
---

**Breaking:** `api` returns its data as the command result, and refuses a binary body, when the Renderer selected for the invocation renders the result, as `json()`'s does under `--json`, instead of when a flag named `json` is set. A custom Renderer with `result` gets the data too, and a `--json` flag of another Extension no longer changes what `api` prints. The binary-body error now ends `the result holds only text and JSON bodies, so write the bytes to stdout without the output format that prints results` instead of naming `--json`.
