import { search } from "../../src/extensions/search.ts";
import type { SearchMatch } from "../../src/extensions/search.ts";
import { run, defineCommand } from "../../src/index.ts";

async function _searchRunIsTyped() {
	const app = defineCommand("app").extend(search());
	const outcome = await run(app, ["search"], { args: { task: ["rotate", "key"] } });
	if (outcome.status === "completed") {
		const _matches: ReadonlyArray<SearchMatch> = outcome.result;
	}
	// @ts-expect-error The task is a list of words.
	void run(app, ["search"], { args: { task: "rotate key" } });
}

async function _searchCommandNameIsTyped(dynamic: string) {
	const renamed = defineCommand("app").extend(search({ commandName: "find" }));
	await run(renamed, ["find"], { args: { task: ["x"] } });
	// @ts-expect-error The command is renamed.
	await run(renamed, ["search"], { args: { task: ["x"] } });
	// A dynamic name cannot be keyed statically, so the command tree stays open.
	await run(defineCommand("app").extend(search({ commandName: dynamic })), ["anything"]);
}
