---
"@crustjs/extensions": patch
"@crustjs/core": minor
---

`--help` on a command with many subcommands starts faster: help lists each subcommand from its metadata instead of building a documentation entry for it. For 200 subcommands this is about 15% fewer instructions on Bun and 4% on Node. The output is unchanged.

`@crustjs/core/tooling` exports `listedChildren(command)`: a command's listed children, each with its name, `meta`, and `.group()` heading, in listing order, read without building a lazily defined child. A `buildCommandDocumentation()` entry now documents its `children` the first time they are read, so a renderer that never reads them never builds a child.
