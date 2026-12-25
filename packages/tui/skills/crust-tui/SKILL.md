---
name: crust-tui
description: Use when running Vercel TUI on Node.js or OpenTUI on Bun with @crustjs/tui, especially for terminal restoration, cancellation and noninteractive commands.
---

# Give the renderer one lifetime

Choose a full-screen UI only when both stdin and stdout are terminals. A single question usually needs only a prompt. Both adapters reject non-interactive scopes such as `--json` and typed `run()` with `NonInteractiveError`. Pass the action's `signal` and await restoration before printing a result.

## Vercel TUI on Node.js 24+

Install `@crustjs/tui` and `tui`. Import `runTui` from `@crustjs/tui/vercel`. Return `{ view, keys }` from the synchronous mount callback. Use the supplied `stop()` to quit normally. Return false for unhandled keys so Ctrl+C cancels. Pass other terminal options in the second argument. Catch failures in component event handlers and async work: uncaught exceptions can exit the process without running Crust cleanup. For OS signals, use `onSignal` for essential cleanup before Vercel TUI exits (two seconds maximum).

## OpenTUI on Bun

Install `@crustjs/tui` and `@opentui/core`. Import `runTui` from `@crustjs/tui/opentui`.

1. Await `runTui(mount, { signal })`. It requires TTYs on stdin **and stdout** and rejects a non-interactive scope (`--json` or `run()`) even on a terminal. Handle its `NonInteractiveError` with a deliberate batch path or a clear usage error. Keep renderer-only imports inside the interactive path if the rest of the CLI must load without OpenTUI.
2. Mount onto the renderer supplied by the adapter. For core, add renderables to `renderer.root`. For Solid use `render(() => <App />, renderer)` from `@opentui/solid`; for React use `createRoot(renderer).render(<App />)` from `@opentui/react`. A second renderer would compete for the terminal.
3. On normal quit call `renderer.destroy()`. Returning from the mount callback alone doesn't finish the session. Keep the selection outside the mount callback and print or return it only after `runTui` resolves and restores the terminal.
4. Pass the host's abort signal. With default Ctrl+C handling, cancellation rejects with `AbortError`; an external abort rejects with its reason. Use `exitOnCtrlC: false` only if the app owns that key and its cleanup. Let mount and write errors propagate.

Exercise normal quit and interrupt in a real terminal or a timed Bun PTY test. Write a sentinel afterwards and check it appears on the restored screen. Pipe stdout and verify no frames appear. For compiled Solid apps, verify the build includes `@opentui/solid/bun-plugin`: a development preload alone does not transform the compiled entry.
