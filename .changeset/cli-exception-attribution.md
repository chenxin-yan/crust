---
"@crustjs/cli": patch
---

Fix missing internal exception reports when running `crust` with Bun. Recognize failures in more CLI helpers on Node.js and Bun without sending error messages, file paths or raw stacks.
