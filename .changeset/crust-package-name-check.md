---
"@crustjs/crust": patch
---

`crust build` now requires package.json `name` to be a name npm accepts for a new package. A bare scope such as `"@acme"` used to stage platform packages named `@acme/undefined-linux-x64`, and a name such as `"../evil"` or one with uppercase letters reached npm only to be refused there.
