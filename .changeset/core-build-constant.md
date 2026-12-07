---
"@crustjs/core": minor
---

Setting `CRUST_INTERNAL_BUILD=1` in the environment no longer turns off the definition checks when a CLI runs from source. Code a built CLI leaves out is now marked by the `__CRUST_BUILT__` constant, which `crust build` defines and no environment can set.
