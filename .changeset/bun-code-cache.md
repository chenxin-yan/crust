---
"@crustjs/cli": minor
---

Bun packages now start from Bun's compile cache by default: about 12 ms instead of 16 ms for a small CLI, and 54 ms instead of 132 ms for one bundling TypeScript. The first launch of a build runs without the cache, the second takes two to five times as long to write it, and later launches are faster. Package files now include `bin/_<command>.cjs` beside `bin/<command>.js`.

Bun caches every module the CLI loads at runtime, including a user's config file, and keeps its source in the user's private cache directory.

Set `"codeCache": false` under `crust` in `package.json` to ship the plain bundle, as for Node.js packages. Users can set `NODE_DISABLE_COMPILE_CACHE=1`. A CLI started with Bun flags, or in a directory with a `bunfig.toml`, runs without the cache.
