---
"@crustjs/core": patch
---

When a boolean member of an exclusive flag group reads an environment variable that is not a boolean word, such as `ALL=maybe`, the error now says the value is not a boolean instead of reporting a conflict with another member set in the environment.
