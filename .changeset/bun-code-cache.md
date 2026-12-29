---
"@crustjs/cli": minor
---

Set `"codeCache": true` under `crust` in `package.json` to speed up repeated launches of a Bun runtime package. **Earlier releases ignored this setting on Bun.** If you already set it to `true`, your next build can include `bin/_<command>.cjs` beside the launcher. Omit it or set it to `false` to keep the plain bundle. Node.js packages still enable caching by default.

The second eligible launch writes the cache and can take several times as long. Leave caching off for short-lived installations or if the CLI imports sensitive modules: Bun can store their source, including a user's configuration file. Users can bypass the cache with `NODE_DISABLE_COMPILE_CACHE=1`. Explicit `--bytecode` takes precedence.
