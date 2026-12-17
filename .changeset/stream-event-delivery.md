---
"crustjs": minor
---

**Breaking:** `postRun` receives the command's outcome without an `events` array. Use `onEvent` to consume yields as they arrive, or `run()` / `runCommand()` for a bounded call whose outcome includes the event history. `execute()` no longer retains every event for the lifetime of a streaming command.
