import { describe, expect, it } from "vite-plus/test";

import { createCommandNode, registerFlag } from "../command/node.ts";
import { resolveCommand } from "../command/router.ts";
import type { FlagsDef } from "../types.ts";
import { parseArgs } from "./parser.ts";
import { normalizeArg, ownDefinition } from "./spellings.ts";

const flags = {
	quiet: { type: "boolean", short: "q", aliases: ["silent"] },
	config: { type: "string", short: "c", aliases: ["config-file"] },
	verbose: { type: "boolean", aliases: ["chatty"] },
} satisfies FlagsDef;

describe("flag spelling table", () => {
	it("drives parsing and routing for equals values and short bundles", () => {
		const root = createCommandNode("app");
		for (const [name, def] of Object.entries(flags)) {
			registerFlag(root, name, def, "local");
		}
		// Routing only forwards pre-subcommand flags the child can parse, so the
		// child carries the same flags (as Context propagation would).
		const run = createCommandNode("run");
		for (const [name, def] of Object.entries(flags)) {
			registerFlag(run, name, def, "owned");
		}
		root.subCommands.run = run;

		expect(resolveCommand(root, ["--config=app.json", "run"])).toMatchObject({
			commandPath: ["app", "run"],
			argv: ["--config=app.json"],
		});
		expect(resolveCommand(root, ["-qcapp.json", "run"])).toMatchObject({
			commandPath: ["app", "run"],
			argv: ["-qcapp.json"],
		});

		expect(parseArgs(root, ["--config=app.json"]).flags.config).toBe("app.json");
		expect(parseArgs(root, ["-qcapp.json"]).flags).toMatchObject({
			quiet: true,
			config: "app.json",
		});
	});
});

describe("definition snapshots", () => {
	// The spread reads every getter first; the copied collection reads it again and wins.
	it("reads a getter-backed collection in the same order and keeps the last read", () => {
		let argReads = 0;
		const arg = {
			name: "mode",
			type: "string" as const,
			get choices() {
				argReads += 1;
				return [String(argReads)];
			},
		};
		expect(normalizeArg(arg).choices).toEqual(["3"]);
		let flagReads = 0;
		const flag = {
			type: "string" as const,
			get aliases() {
				flagReads += 1;
				return [`alias-${flagReads}`];
			},
		};
		expect(ownDefinition(flag).aliases).toEqual(["alias-3"]);
	});
});
