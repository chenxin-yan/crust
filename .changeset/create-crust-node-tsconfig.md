---
"create-crust": patch
---

A Node.js project's `tsconfig.json` now checks the source as Node.js runs it: `module` and `moduleResolution` are `NodeNext` and `erasableSyntaxOnly` is on, as in the Quick Start's manual setup. `tsc` used to accept an import without its file extension and syntax Node.js cannot strip, such as an `enum`, which then failed in `dev`, in `test` and through the linked command.

Scaffolded projects also change in three smaller ways:

- A Bun project declares `engines.bun` (`>=1.4.0`), as a Node.js project declares `engines.node`.
- `@types/bun` is `^1.4.0` instead of `latest`.
- `src/app.ts` reads its description from `package.json`, where it was written a second time.
