---
"@crustjs/cli": patch
---

A Bun package built with `--bytecode` ships its bundle once instead of twice. A Bun version that cannot use the bytecode runs that bundle from source. Bundles that import built-ins statically, such as `node:fs`, now get bytecode too.
