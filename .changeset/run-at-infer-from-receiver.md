---
"@crustjs/core": minor
---

`app.run()` and `app.at()` type-check faster: about 16% fewer type instantiations on a 100-command app that calls them. They now infer their types from the app they are called on, as `.flags()`, `.args()`, `.add()` and `.command()` do, so explicit type arguments are a compile error (`FIX_EXPLICIT_TYPE_ARGUMENTS`). Breaking for `app.run<["deploy"]>(…)`, `app.at<["deploy"]>(…)` and instantiation expressions such as `Awaited<ReturnType<typeof app.run<["deploy"]>>>`: drop the type arguments from calls, and write `ShapeRunOutcome<CommandShapeAt<(typeof app)["_types"]["shape"], ["deploy"]>>` to name a path's outcome type. Calls without type arguments are unchanged.
