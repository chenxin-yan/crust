import { describe, expect, it } from "vite-plus/test";

import { createCommandNode, registerFlag } from "../../src/command/node.ts";
import { resolveCommand } from "../../src/command/router.ts";
import { parseArgs } from "../../src/parsing/parser.ts";
import type { FlagsDef } from "../../src/types.ts";
import { makeNode } from "../support/helpers.ts";

const flags = {
	quiet: { type: "boolean", short: "q" },
	config: { type: "string", short: "c" },
} satisfies FlagsDef;

describe("flag spelling table", () => {
	it("drives parsing and routing for equals values and short bundles", () => {
		const run = createCommandNode("run");
		const root = makeNode({ meta: "app", subCommands: { run } });
		for (const [name, def] of Object.entries(flags)) {
			registerFlag(root, name, def, "local");
			registerFlag(run, name, def, "owned");
		}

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
