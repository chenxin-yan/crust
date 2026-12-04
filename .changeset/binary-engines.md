---
"@crustjs/crust": patch
---

Bun binary builds no longer copy `engines.bun` into the platform packages or a binary-only root package, since the executables embed Bun. A binary root package that publishes library `exports` without its own `engines.node` now declares the npm launcher's Node.js requirement (`>=24`).
