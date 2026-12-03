import { Crust } from "@crustjs/core";

import { search } from "./search.ts";
import type { SearchMatch } from "./search.ts";

async function _searchRunIsTyped() {
	const app = new Crust("app").extend(search());
	const outcome = await app.run(["search"], { args: { task: ["rotate", "key"] } });
	if (outcome.status === "completed") {
		const matches: ReadonlyArray<SearchMatch> = outcome.result;
		void matches;
	}
	// @ts-expect-error The task is a list of words.
	void app.run(["search"], { args: { task: "rotate key" } });
}

async function _searchCommandNameIsTyped(dynamic: string) {
	const renamed = new Crust("app").extend(search({ command: "find" }));
	await renamed.run(["find"], { args: { task: ["x"] } });
	// @ts-expect-error The command is renamed.
	await renamed.run(["search"], { args: { task: ["x"] } });
	// A dynamic name cannot be keyed statically, so the command tree stays open.
	await new Crust("app").extend(search({ command: dynamic })).run(["anything"]);
}
