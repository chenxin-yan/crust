---
"@crustjs/tui": minor
---

Run Vercel TUI apps on Node.js 24+ with `runTui` from `@crustjs/tui/vercel`. Install `tui` alongside `@crustjs/tui`. The adapter restores the terminal on normal quit, Ctrl+C and cancellation, and rejects noninteractive invocations before mounting.

**Breaking:** Move OpenTUI imports from `@crustjs/tui` to `@crustjs/tui/opentui`. The package root no longer exports a renderer. Both renderers are optional peers, so install `@opentui/core` explicitly for Bun.
