// A store of one field that replaces its whole file: tracks what createStore
// costs without a lock, so the locking code must stay out of it.
import { configDir, createStore } from "@crustjs/store";

export const store = createStore({
	dirPath: configDir("acme"),
	name: "preference",
	fields: { theme: { type: "string" } },
});
