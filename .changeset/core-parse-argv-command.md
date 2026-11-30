---
"@crustjs/core": minor
---

`ParsedCommandArgv`, what `ctx.parseCommandArgv(path, argv)` resolves to, also carries the parsed command's snapshot as `command`, from the same projection as `ctx.command`: projected when first read, its children built only when read. An Extension no longer walks `ctx.rootCommand` along the path to find it.
