// @ts-check
import { readFileSync } from "node:fs";

/**
 * Stage the PR's fixtures in the measured checkout's syntax, without adding
 * adapter code to the bundle. Only the comparison harness needs old spellings.
 * @param {string} source
 * @param {string} dir
 * @param {string} specifier
 * @param {boolean} [direct] Use direct declarations where available, recipes on older checkouts.
 */
export function cliFixture(source, dir, specifier, direct = false) {
	/** @param {string} entry @param {string} name */
	const hasExport = (entry, name) =>
		specifier === "crustjs" &&
		new Bun.Transpiler({ loader: "js" })
			.scan(readFileSync(Bun.resolveSync(entry, dir)))
			.exports.includes(name);
	// Both the active workload and the one-setting app bind flags. Older versions
	// built the binding Extension as part of the config itself.
	if (source.includes("configFlags(config)") && !hasExport("crustjs/config", "configFlags")) {
		source = source
			.replace(/^import \{ configFlags \} from .*;$/m, "")
			.replace("configFlags, defineConfig", "defineConfig")
			.replace("configFlags(config)", "config.extension");
	}
	if (!source.includes("const app = defineCommand(")) {
		return source;
	}
	// The service API changed after the command builder. Compare all three
	// revisions with the same generated operations, status command and preview.
	if (
		source.includes("await execute(api.command(app));") &&
		!hasExport("crustjs/openapi", "apiCommand")
	) {
		source = source
			.replace("apiCommand, defineApi", "defineApi")
			.replace("command: apiCommand,", "")
			.replace(
				"await execute(api.command(app));",
				"await execute(app.extend(api.extension).add(...api.commands));",
			);
	}
	const entry = Bun.resolveSync(specifier, dir);
	const { exports } = new Bun.Transpiler({ loader: "js" }).scan(readFileSync(entry));
	if (!exports.includes("Crust")) {
		if (direct) {
			const deferred = "defineCommand(name, meta).defer(configure)";
			if (!source.includes(deferred)) {
				throw new Error("Expected the shared 100-command fixture to defer its configuration");
			}
			return source.replace(deferred, "configure(defineCommand(name, meta))");
		}
		return source;
	}
	// The small CLI and status used inline commands; the 100-command workload
	// already used lazy reusable definitions. Root providers implied reads.
	const legacy = source
		.replace("const app = defineCommand(", "const app = new Crust(")
		.replaceAll(/\.add\(\s*defineCommand\(([^)]+)\)/g, ".command($1, (command) => command")
		.replace(").defer(", ",")
		.replace(/\s*\.use\(greeting\)/, "")
		.replace(
			"import { defineCommand",
			source.includes(".defer(") ? "import { Crust, defineCommand" : "import { Crust",
		);
	return exports.includes("execute")
		? legacy
		: legacy
				.replace(", execute", "")
				.replace(/^await execute\((app.*)\);$/m, "await $1.execute();");
}
