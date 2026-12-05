---
"@crustjs/crust": minor
---

Node.js runtime packages now start faster from the third run: each bundle that can run as a script runs from a small launcher with a V8 code cache kept in `crust-code-cache` under the user's cache directory, so a run skips compiling the code it runs. Any other bundle ships as before, and the build's `Code cache:` line says why. Set `"crust": { "codeCache": false }` to ship the plain bundle, or `NODE_DISABLE_COMPILE_CACHE` to run without the cache.
