---
"@crustjs/crust": patch
---

`crust publish` now checks, before it contacts npm, that every command's `bin/<command>.js` and every platform binary the launcher starts is a regular file in its staged package. A stage missing one used to publish a version with no runnable command, which a rerun then skipped as already published.
