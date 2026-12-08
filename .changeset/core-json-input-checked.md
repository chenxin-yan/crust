---
"@crustjs/core": minor
---

A `type: "json"` flag or argument without a schema now rejects typed `run()` input that is not JSON data, such as `NaN` or `{ nested: new URL(...) }`, with a `PARSE` error, as it already did with a schema.

**Breaking:** typed `run()` JSON values no longer keep their identity. Supplied JSON is copied when it is bound: hooks see the copy, and so does the action unless a schema transforms it, so mutating that value no longer changes the object passed in.
