---
"@crustjs/core": minor
---

With `strictFunctionTypes` turned off in your `tsconfig.json`, a builder is no longer assignable to a builder whose flags, arguments or Contexts differ, as with the option on: `const a: typeof plain = plain.flags({ token: { type: "string", required: true } })` is now a compile error there too. `run()` and `at()` on a builder union such as `(condition ? strict : plain).run([])` stay a compile error with the option off.
