---
"crustjs": patch
---

Reading a command's metadata no longer sets up snapshot accessors for every child on the first invocation. This reduces startup work for commands such as subcommand help in large CLIs.
