---
name: crust-tui
description: Mount OpenTUI with @crustjs/tui on Bun. Use when a full-screen CLI hangs on exit, runs with redirected streams, needs cancellation or fails only after compilation.
---

# Give the renderer one lifetime

Check `@crustjs/tui` and its `@opentui/core` peer against the installed declarations. This adapter needs Bun, not Node. Choose a full-screen UI only when both stdin and stdout are terminals. A single question usually needs only a prompt.

1. Await `runTui(mount, { signal })`. It requires TTYs on stdin **and stdout** and rejects a non-interactive scope (`--json` or `run()`) even on a terminal. Handle its `NonInteractiveError` with a deliberate batch path or a clear usage error. Keep renderer-only imports inside the interactive path if the rest of the CLI must load without OpenTUI.
2. Mount onto the renderer supplied by the adapter. For core, add renderables to `renderer.root`. For Solid use `render(() => <App />, renderer)` from `@opentui/solid`; for React use `createRoot(renderer).render(<App />)` from `@opentui/react`. A second renderer would compete for the terminal.
3. On normal quit call `renderer.destroy()`. Returning from the mount callback alone doesn't finish the session. Keep the selection outside the mount callback and print or return it only after `runTui` resolves and restores the terminal.
4. Pass the host's abort signal. With default Ctrl+C handling, cancellation rejects with `AbortError`; an external abort rejects with its reason. Use `exitOnCtrlC: false` only if the app owns that key and its cleanup. Let mount and write errors propagate.

Exercise normal quit and interrupt in a real terminal or a timed Bun PTY test. Write a sentinel afterwards and check it appears on the restored screen. Pipe stdout and verify no frames appear. For compiled Solid apps, verify the build includes `@opentui/solid/bun-plugin`: a development preload alone does not transform the compiled entry.
