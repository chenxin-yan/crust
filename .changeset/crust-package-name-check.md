---
"@crustjs/crust": minor
---

**Breaking:** `crust build` and `crust publish` require package.json `name` to be a name npm accepts for a new package, such as `my-cli` or `@scope/my-cli`. A bare scope such as `"@acme"` used to stage platform packages named `@acme/undefined-linux-x64`, and a name such as `"../evil"` or one with uppercase letters was built and refused only by npm. Rename the package to a name npm accepts.
