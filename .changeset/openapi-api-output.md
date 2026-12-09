---
"@crustjs/openapi": minor
---

**Breaking:** the `api` command declares `.output()` and returns its data whether or not `--json` is given: the operations for `--list`, the definition for `--spec`, or the parsed response body (its text when it is not JSON or holds a number beyond a double, such as `1e309`). It prints the same text as before, and `run()` now gets the data as `result`, so an MCP tool for `api` returns it as structured content instead of the printed text. `--paginate` still prints one JSON line per page and returns every page in one array only under `--json`. Under `json()`'s `--json`, what an `.auth()` callback prints with `stdout()` is now held until `api` ends and dropped when it succeeds, as for the generated commands: print a sign-in URL or other instructions a person needs before the request can finish with `stderr()`.
