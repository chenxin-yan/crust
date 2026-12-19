---
"@crustjs/cli": minor
"create-crust": patch
---

**Breaking for Node.js binary builds:** The CLI now requires `tsdown` and `@tsdown/exe` 0.23.10. Update both dev dependencies together. New projects use TypeScript 7.1.2 or later in the 7.x series and pin both build packages when targeting Node.js binaries.
