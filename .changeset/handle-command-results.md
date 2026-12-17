---
"crustjs": patch
---

Use `defineExtension("app:checks").onResult(handler)` to share default exit codes and fallback printers across commands. Hooks see the validated result in registration order. Return `undefined` to decline or an object with `exitCode`, `print`, or both. The first decision wins as a whole. An explicit action code wins over the default, and a result renderer or command printer replaces only the fallback printer.
