---
"@crustjs/cli": patch
---

Node.js packages now keep their code cache when the bundle uses `eval` or `Function`, as bundles with Zod or TypeScript do. A bundle that calls `eval` directly, or visibly passes an `import()` to either, stays plain. If an `import()` still runs in generated code, Node.js prints its experimental loader warning; set `crust.codeCache` to `false` to avoid it.
