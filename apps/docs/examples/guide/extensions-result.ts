import { defineCommand, defineExtension, execute } from "crustjs";
import { json } from "crustjs/extensions";

const changes = defineExtension("app:changes").onResult((result) => {
	if (result !== "changed") {
		return undefined;
	}
	return { exitCode: 1, print: () => "Changes detected" };
});

const text = defineExtension("app:text").onResult((result) => {
	if (typeof result !== "string") {
		return undefined;
	}
	return { print: () => result };
});

const check = defineCommand("check")
	.extend(changes)
	.add(
		defineCommand("format").action(() => "changed"),
		defineCommand("lint").action(() => "clean"),
	);

await execute(check.extend(text, json()));
