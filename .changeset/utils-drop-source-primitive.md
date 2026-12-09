---
"@crustjs/utils": minor
---

**Breaking:** `@crustjs/utils` is published for the Crust packages' own use. Its `./source` and `./primitive` entries are removed. `BaseValueType` moves: `import type { BaseValueType } from "@crustjs/utils/json"`. `findNearestPackageRoot()`, `tryCoerceNumber()`, `tryCoerceBoolean()` and `ResolvePrimitive` have no public replacement; each had one caller and now lives in it.
