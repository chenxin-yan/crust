---
"@crustjs/core": patch
---

A `type: "json"` flag or argument without a schema now rejects typed `run()` input that is not JSON data, such as `NaN` or `{ nested: new URL(...) }`, with a `PARSE` error, as it already did with a schema. The action and hooks receive a checked copy of a JSON value instead of the object passed in.
