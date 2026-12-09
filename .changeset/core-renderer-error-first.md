---
"@crustjs/core": minor
---

**Breaking:** a selected Renderer's `error` now prints a failure in place of a function an `onError` hook returned. Every `onError` hook still runs first, in `.extend()` order, and may add to the error; the first function returned prints only when no Renderer with `error` was selected, or for a cancellation, which a Renderer's `error` never receives, and is the outcome's `by` only then. An `onError` printer that must show under a Renderer, such as a `--debug` stack under `--json`, should add what it shows to the error instead.

When routing or argv syntax fails, Core now calls the Renderer selector after the `onError` hooks, as it calls it after setups otherwise, with the context they get, whose `flags` hold what the command line gave, so such failures render through the selected Renderer. A selector that throws or returns `undefined` leaves Core's default.

`onError` hooks get `ctx.defer(cleanup)`, callable while the hooks run: the cleanup runs once the failure has been rendered, last registered first, also when rendering threw; one that throws is reported as a cleanup failure.

The Renderer selector's `ctx.flags` is typed as `onError`'s is, each flag possibly `undefined`, since it now also runs after a routing or argv failure.
