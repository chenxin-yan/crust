---
"@crustjs/crust": patch
---

Fixes to the command tree `crust build` prints:

- A command module kept eager that only lazy modules import is marked `○` with `loads with its importer`: it stays out of startup, but loads whenever that module does, not only for its own command.
- A project file whose name starts with two dots, such as `..config.ts`, is a project file again: it can load on use and is named in the tree. A file on another Windows drive is no longer taken for one.
- A `Kept eager` line keeps the file and the reason apart for a path that holds `": "`.
