// @ts-check
import { readFileSync } from "node:fs";

/**
 * Measure the same CLI against checkouts on either side of the execute() move.
 * @param {string} source
 * @param {string} dir
 * @param {string} specifier
 */
export function cliFixture(source, dir, specifier) {
	if (!source.includes("await execute(app);")) {
		return source;
	}
	const entry = Bun.resolveSync(specifier, dir);
	const { exports } = new Bun.Transpiler({ loader: "js" }).scan(readFileSync(entry));
	return exports.includes("execute")
		? source
		: source
				.replace("execute, Crust", "Crust")
				.replace("await execute(app);", "await app.execute();");
}
