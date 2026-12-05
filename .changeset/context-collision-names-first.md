---
"@crustjs/core": patch
---

When two Contexts passed in one `.provide()` or `.use()` call own the same flag, the collision error now names the first Context instead of saying "of a Context".
