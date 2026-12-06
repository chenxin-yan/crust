---
"@crustjs/crust": patch
---

A Node.js package's code cache and a Bun package's `--bytecode` build now stay on when the bundle still reads `import.meta` after bundling, such as a dependency's `import.meta?.env`, unless the parser that finds those reads (acorn) cannot parse the bundle: each read takes the launcher's `import.meta`, which has the plain bundle's values. In a 20-command app whose lazily loaded commands import `effect`, a light command ran about 56% fewer instructions on Node.js once its cache was written.
