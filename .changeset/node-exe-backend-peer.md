---
"@crustjs/crust": minor
"create-crust": patch
---

**Breaking:** `tsdown` and `@tsdown/exe`, which build Node.js binaries, are now optional peer dependencies of `@crustjs/crust` instead of optional dependencies. `crust build` uses the project's own copies.

- **Node.js binary projects:** add both to `devDependencies` at the exact versions `@crustjs/crust` pins. Without them, or with other versions, the build stops before it replaces `.crust/` and prints the versions to install.
- **Every other project:** installing `@crustjs/crust` no longer downloads tsdown and its native bundler, about 29 MB on Linux x64.
- **`create-crust`:** a project created with `--runtime node --artifact binary` lists both packages in `devDependencies`.
