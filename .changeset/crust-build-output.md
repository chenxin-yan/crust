---
"@crustjs/crust": minor
"@crustjs/core": patch
---

`crust build` prints one line per step with what it took, and the command tree of each bin.

```text
crust build  my-cli 1.4.0 · bun binary · 2 targets

✓ Type check   typescript 7.0.2 (tsc --noEmit)                          134 ms
✓ Compiler     bun 1.4.4 (/usr/local/bin/bun) · bytecode                  8 ms
✓ Snapshot     my-cli · crust:man 11 files · crust:skills 13 files       65 ms
✓ Compile      linux-x64     .crust/linux-x64/bin/my-cli-bun-linux-x64  111.2 MB  300 ms
✓ Compile      darwin-arm64  .crust/darwin-arm64/bin/my-cli-bun-darwin-arm64  91.2 MB  495 ms

Commands · my-cli
┌ ○ deploy       src/commands/deploy.ts
├ ● logs         src/commands/logs.ts
├ ○ db           src/commands/db.ts
│ └ ○ migrate    src/commands/db/migrate.ts
└ · skills       crust:skills

○ lazy (loaded on use)   ● eager (loaded at startup)   · not checked

Kept eager
  src/commands/logs.ts  runs code as it loads (const started)

✓ Staged 3 packages in .crust/ (root, linux-x64, darwin-arm64) · 1.2 s
```

- Every command is listed with the file that defines it and whether it loads on use or at startup. A command the build did not check is marked `·`: one an Extension adds, named with the Extension's id, or one whose file the build cannot place. Commands with the same name in different groups are told apart.
- Which command modules load on use is decided once per bin and shown in its tree, not under the first target. A `Commands` line says what the check found when there is no tree: one reason keeps every module eager, or the CLI has no subcommands.
- Outputs are shown by their path from the project, with their size and build time. A runtime package's line says `code cache on` or `bytecode on`, or that it is off and why.
- Several reasons a command module stays eager are shorter, such as `runs code as it loads (const started)`; the build guide explains each rule.
- **Breaking** for scripts that read this output: the `Runtime:`, `Artifact:`, `Type check:`, `Compiler:`, `Staging …`, `Kept eager:`, `Lazy commands:`, `Code cache:`, `Bytecode:` and `Manifest:` lines are gone. `build()` returns the same result, and `.crust/manifest.json` is where it was.
