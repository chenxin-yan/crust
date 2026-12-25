---
name: crust-tui
description: Use when running Vercel TUI on Node.js or OpenTUI on Bun with @crustjs/tui, especially for terminal restoration, cancellation and noninteractive commands.
---

# Give the renderer one lifetime

Prefer a prompt for one question. For a terminal app, await `runTui(mount, { signal })` with the action's signal. Both adapters need TTY input and output and reject noninteractive scopes (`--json`, typed `run()`) with `NonInteractiveError`. Offer a batch path or a clear error. Print only after restoration.

## Vercel TUI on Node.js 24+

Install `@crustjs/tui` and `tui`. Import `runTui` from `@crustjs/tui/vercel`. Return `{ view, keys }` (`keys` optional) from the synchronous mount callback. Use the supplied `stop()` to quit normally. Return false for unhandled keys so Ctrl+C cancels. Pass other terminal options in the second argument. Catch failures in component event handlers and async work: uncaught exceptions can exit the process without running Crust cleanup. For OS signals, use `onSignal` for essential cleanup before Vercel TUI exits (two seconds maximum).

## OpenTUI on Bun

Install `@crustjs/tui` and `@opentui/core`. Import `runTui` from `@crustjs/tui/opentui`.

Mount on the supplied renderer; a second one competes for the terminal. Add renderables to `renderer.root`, pass the renderer to Solid's `render`, or use React's `createRoot(renderer)`. Keep renderer imports inside the interactive path if other commands must load without OpenTUI.

Record the selection on explicit acceptance, then call `renderer.destroy()`. Returning from mount doesn't close the UI. Resolution means the renderer closed, not that the user confirmed: some OS signals also close it. Default Ctrl+C rejects with `AbortError`; an external abort rejects with its reason. Disable `exitOnCtrlC` only if the app handles that key and cleanup.

Exercise normal quit and interrupt in a real terminal or a timed Bun PTY test. Write a sentinel afterwards and check it appears on the restored screen. Pipe stdout and verify no frames appear. For compiled Solid apps, verify the build includes `@opentui/solid/bun-plugin`: a development preload alone does not transform the compiled entry.
