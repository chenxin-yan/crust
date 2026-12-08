---
"@crustjs/mcp": patch
---

`mcp` no longer loads the command modules of `hidden` and `mcp: false` commands when it starts. It read every command to check `include` paths, which in a CLI built by `crust build` loaded every module that otherwise loads on use. It now reads only the commands it serves as tools, and those on an `include` path.
