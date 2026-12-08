import { spinner } from "./spinner.ts";
import type { SpinnerHandle } from "./spinner.ts";

type Equal<A, B> =
	(<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;
type Expect<T extends true> = T;

// Compile-time regression checks; intentionally never invoked.
function _spinnerReturnTypeTests() {
	// A stored options object with a synchronous task runs the task, so it returns a Promise.
	const syncOptions = { message: "Working", task: () => 42 };
	const stored = spinner(syncOptions);
	type _StoredSyncTaskIsPromise = Expect<Equal<typeof stored, Promise<number>>>;

	const inlineSync = spinner({ message: "Working", task: () => "done" });
	type _InlineSyncTaskIsPromise = Expect<Equal<typeof inlineSync, Promise<string>>>;

	const inlineAsync = spinner({ message: "Working", task: async () => 42 });
	type _AsyncTaskUnwraps = Expect<Equal<typeof inlineAsync, Promise<number>>>;

	// Without a task, the imperative handle overload applies.
	const handleOptions = { message: "Working" };
	const handle = spinner(handleOptions);
	type _NoTaskIsHandle = Expect<Equal<typeof handle, SpinnerHandle>>;
}
