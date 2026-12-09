---
"@crustjs/openapi": patch
---

The `api` command declares `.output()` and returns its data whether or not `--json` is given: the operations for `--list`, the definition for `--spec`, the parsed response body, or every page body in one array for `--paginate`. It prints the same text as before, and `run()` now gets the data as `result`, so an MCP tool for `api` returns it as structured content instead of the printed text. Under `json()`'s `--json`, output is unchanged except for a failing `--paginate`: the lines of the pages fetched and the failing page's body, as `--paginate` prints them, now go to stderr before the error JSON.
