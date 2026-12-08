---
"@crustjs/crust": minor
"create-crust": patch
---

**Breaking:** `@crustjs/crust` no longer depends on `tsdown` and `@tsdown/exe`, which build Node.js binaries. `crust build` uses the project's own copies.

- **Node.js binary projects:** add both to `devDependencies` at the exact versions the build asks for. Without them, or with other versions, the build stops before it replaces `.crust/` and prints the versions to install.
- **Every other project:** installing `@crustjs/crust` no longer downloads tsdown and its native bundler, about 29 MB on Linux x64. It also installs with npm older than 11.6, which crashes on any package that depends on tsdown 0.23.8.
- **`create-crust`:** a project created with `--runtime node --artifact binary` lists both packages in `devDependencies`.
