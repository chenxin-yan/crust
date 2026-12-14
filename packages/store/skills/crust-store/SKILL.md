---
name: crust-store
description: Persist typed settings or shared JSON state with @crustjs/store. Use for missing or invalid files, concurrent edits, private state and lock failures.
---

# Choose what a write may replace

Check the installed `@crustjs/store` declarations and every writer of the same file before changing its schema or lock protocol. Stop all writers before switching lock protocols. A writer that takes locks by age can steal a live lock.

- **Whole state, one writer:** `createStore` with `fields` gives typed reads and atomic replacement with `write(state)`. An unlocked write drops undeclared keys. Atomic replacement alone cannot protect a read followed by a write from another process.
- **Shared settings:** give all writers the same lock policy. Use `patch` for known keys and `update` when the next value depends on current state. Both operations require a lock. Locked stores retain unknown disk keys by default, even though `read()` only returns declared fields.

```ts
import { configDir, createStore, fileLock } from "@crustjs/store";

const settings = createStore({
	dirPath: configDir("my-cli"),
	name: "settings",
	fields: {
		theme: { type: "string", default: "light" },
		verbose: { type: "boolean", default: false },
	},
	lock: fileLock(),
});
await settings.patch({ verbose: true });
await settings.update((current) => ({ ...current, theme: "dark" }));
```

- **Private state:** choose `strictLock()` for additional ownership and permission checks on Unix and symlink refusal. This is not encryption. On a `LOCK` error surface `error.details.manualStep` after narrowing with `error instanceof CrustStoreError && error.is("LOCK")`. A long wait is not evidence that the owner died.
- **Your own document format and validation:** use `lockedFile` or `strictFile` from `@crustjs/store/file`. Handle an absent document explicitly. Their `update` callback returns the next whole document, or `undefined` to skip writing.

## Preserve the user's choices

Use an absolute `dirPath` such as `configDir(app)` for preferences or `stateDir(app)` for runtime state. Use a bare file stem as `name`. Defaults are applied in memory; `read()` does not create a file. Use `safeRead()` if absence means first run: branch on `missing`, `valid` (use `config`) and `invalid` (surface `error`). Treating invalid data as missing can destroy recoverable settings on the next save.

Test in an isolated absolute directory. Check a missing file, persisted `false`, and malformed JSON left intact. For a counter, race two locked increments and assert both survive the next read.
