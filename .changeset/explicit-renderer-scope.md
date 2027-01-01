---
"crustjs": minor
---

**Breaking:** Declare `defineExtension(id, { scope: "root" })` before calling `.renderer()`. Omitting `scope` still means `"subtree"`, even when you attach the Extension at the root. No change is needed for `.extend(json())`.

Narrow a dynamic scope before calling `defineExtension()`. A `.factory()` callback must return an Extension with the same scope as the handle it receives.
