---
"@crustjs/core": minor
---

`rendersResult(stdout)` tells an action whether the Renderer selected for its invocation renders the action's result: `true` when a selector returned a Renderer with `result`, for the `stdout` the action and its Contexts receive, and `false` without one and for any other stream. An action returns its data instead of printing it without naming the Extension or flag that selected the Renderer.
