import { describe, expect, it } from "vite-plus/test";

import type { CommandNode } from "../../src/command/node.ts";
import { createCommandNode, registerFlag } from "../../src/command/node.ts";
import { resolveCommand } from "../../src/command/router.ts";
import { CrustError } from "../../src/errors.ts";
import type { FlagsDef } from "../../src/types.ts";
import { makeNode } from "../support/helpers.ts";

describe("resolveCommand", () => {
	describe("unknown subcommand errors", () => {
		it.each(["buld", ""])("throws CrustError with structured details for %j", (input) => {
			const root = makeNode({
				meta: "crust",
				subCommands: { build: makeChild("build"), dev: makeChild("dev") },
			});

			expect(() => resolveCommand(root, [input])).toThrow(
				expect.objectContaining({
					code: "COMMAND_NOT_FOUND",
					message: expect.stringContaining(`Unknown command "${input}"`),
					details: expect.objectContaining({
						input,
						available: ["build", "dev"],
						commandPath: ["crust"],
						parentCommand: expect.objectContaining({
							meta: expect.objectContaining({ name: "crust" }),
							subCommands: expect.objectContaining({
								build: expect.anything(),
								dev: expect.anything(),
							}),
						}),
					}),
				}),
			);
		});
	});
});

function makeChild(name: string, aliases?: ReadonlyArray<string>): CommandNode {
	const node = createCommandNode(name);
	if (aliases) {
		node.meta.aliases = aliases;
	}
	node.run = () => {};
	return node;
}

describe("resolveCommand — aliases", () => {
	it("reports COMMAND_NOT_FOUND for inherited Object.prototype keys in argv", () => {
		const issue = makeChild("issue", ["i"]);
		const root = makeNode({ meta: "app", subCommands: { issue } });

		for (const candidate of ["constructor", "toString", "__proto__", "hasOwnProperty"]) {
			let caught: unknown;
			try {
				resolveCommand(root, [candidate, "x"]);
			} catch (error) {
				caught = error;
			}
			// Untrusted argv: an inherited prototype member must not resolve as a subcommand node.
			expect(caught).toBeInstanceOf(CrustError);
			expect(caught).toMatchObject({ code: "COMMAND_NOT_FOUND" });
		}
	});

	it("prefers the first registered sibling when aliases collide", () => {
		const start = makeChild("start", ["s"]);
		const serve = makeChild("serve", ["s"]);
		const root = makeNode({ meta: "app", subCommands: { start, serve } });

		const result = resolveCommand(root, ["s"]);
		expect(result.command).toBe(start);
		expect(result.commandPath).toEqual(["app", "start"]);
	});

	it("prefers a canonical name over an alias when both could match", () => {
		// Pathological: a sibling's alias happens to equal another sibling's canonical name.
		// TypeScript rejects this in statically known definitions. The resolver still
		// picks the canonical sibling first to keep runtime behavior deterministic.
		const foo = makeChild("foo");
		const bar = makeChild("bar", ["foo"]);
		const root = makeNode({ meta: "app", subCommands: { bar, foo } });

		const result = resolveCommand(root, ["foo"]);
		expect(result.command).toBe(foo);
		expect(result.commandPath).toEqual(["app", "foo"]);
	});
});

function makeContextOwnedRoot(): CommandNode {
	const deploy = makeNode({ meta: "deploy", subCommands: { service: makeChild("service") } });
	const root = makeNode({ meta: "app", subCommands: { deploy } });
	const key: FlagsDef[string] = { type: "string", short: "k" };
	registerFlag(root, "api-key", key, "owned");
	registerFlag(deploy, "api-key", key, "owned");
	return root;
}

function makeRoot(): CommandNode {
	const shared: FlagsDef = {
		quiet: { type: "boolean", short: "q" },
		config: { type: "string", short: "c" },
	};
	const translate = makeNode({
		meta: "translate",
		flags: shared,
		run() {},
	});
	return makeNode({
		meta: "app",
		flags: shared,
		subCommands: { translate },
	});
}

describe("resolveCommand — known-flag skipping", () => {
	it.each([
		["separate value", ["--api-key", "secret", "deploy"]],
		["equals form", ["--api-key=secret", "deploy"]],
		["short form", ["-ksecret", "deploy"]],
	] as const)("routes past a Context-owned flag in %s", (_label, argv) => {
		const result = resolveCommand(makeContextOwnedRoot(), [...argv]);
		expect(result.commandPath).toEqual(["app", "deploy"]);
		expect(result.argv).toEqual(argv.slice(0, -1));
	});

	it("consumes a value that shadows a subcommand name", () => {
		// "--config translate" means config=translate, not the subcommand
		const result = resolveCommand(makeRoot(), ["--config", "translate"]);
		expect(result.commandPath).toEqual(["app"]);
		expect(result.argv).toEqual(["--config", "translate"]);
	});

	it("routes past bundled known short booleans", () => {
		const root = makeRoot();
		const force: FlagsDef[string] = { type: "boolean", short: "f" };
		registerFlag(root, "force", force, "owned");
		const translate = resolveCommand(root, ["translate"]).command;
		registerFlag(translate, "force", force, "owned");
		const result = resolveCommand(root, ["-qf", "translate"]);
		expect(result.commandPath).toEqual(["app", "translate"]);
		expect(result.argv).toEqual(["-qf"]);
	});

	it("still breaks on unknown flags", () => {
		const result = resolveCommand(makeRoot(), ["--bogus", "translate"]);
		expect(result.commandPath).toEqual(["app"]);
		expect(result.argv).toEqual(["--bogus", "translate"]);
	});

	it("skips flags at multiple routing levels and preserves token order", () => {
		const quiet: FlagsDef[string] = { type: "boolean", description: "quiet" };
		const deep: FlagsDef[string] = { type: "boolean", description: "deep" };
		const leaf = makeNode({
			meta: "leaf",
			flags: { quiet, deep },
			run() {},
		});
		const mid = makeNode({
			meta: "mid",
			flags: { quiet, deep },
			subCommands: { leaf },
		});
		const root = makeNode({
			meta: "app",
			flags: { quiet },
			subCommands: { mid },
		});
		const result = resolveCommand(root, ["--quiet", "mid", "--deep", "leaf", "rest"]);
		expect(result.commandPath).toEqual(["app", "mid", "leaf"]);
		expect(result.argv).toEqual(["--quiet", "--deep", "rest"]);
	});

	it("keeps a skipped flag ahead of the -- terminator", () => {
		const result = resolveCommand(makeRoot(), ["--quiet", "--", "translate"]);
		expect(result.commandPath).toEqual(["app"]);
		expect(result.argv).toEqual(["--quiet", "--", "translate"]);
	});

	it("forwards a flag the subcommand does not know, for its parser to report", () => {
		const translate = makeNode({ meta: "translate", run() {} });
		translate.meta.aliases = ["tr"];
		const root = makeNode({
			meta: "app",
			flags: { token: { type: "string", short: "t", description: "token" } },
			subCommands: { translate },
		});
		for (const argv of [
			["--token", "s3cr3t", "translate"],
			["-ts3cr3t", "tr"],
		]) {
			const result = resolveCommand(root, argv);
			expect(result.commandPath).toEqual(["app", "translate"]);
			expect(result.argv).toEqual(argv.slice(0, -1));
		}
	});

	it("forwards a flag through a subcommand that does not know it to one that does", () => {
		const config: FlagsDef[string] = { type: "string", short: "c", description: "config" };
		const leaf = makeNode({ meta: "leaf", flags: { config }, run() {} });
		const mid = makeNode({ meta: "mid", subCommands: { leaf } });
		const root = makeNode({ meta: "app", flags: { config }, subCommands: { mid } });
		const result = resolveCommand(root, ["-c", "prod", "mid", "leaf"]);
		expect(result.commandPath).toEqual(["app", "mid", "leaf"]);
		expect(result.argv).toEqual(["-c", "prod"]);
	});

	it("hints that a flag only a later subcommand knows goes after its name", () => {
		const leaf = makeNode({
			meta: "leaf",
			flags: { force: { type: "boolean", short: "f", description: "force" } },
			run() {},
		});
		const mid = makeNode({ meta: "mid", subCommands: { leaf } });
		const root = makeNode({
			meta: "app",
			flags: { config: { type: "string", short: "c", description: "config" } },
			subCommands: { mid },
		});
		for (const [argv, flag, spelling, path] of [
			[["--force", "mid", "leaf"], "force", "--force", "mid leaf"],
			[["--force=1", "mid", "leaf"], "force", "--force", "mid leaf"],
			[["mid", "-f", "leaf"], "f", "-f", "leaf"],
			[["--force", "--config=x", "mid", "leaf"], "force", "--force", "mid leaf"],
		] as const) {
			expect(() => resolveCommand(root, argv, true)).toThrow(
				expect.objectContaining({
					code: "PARSE",
					message: `Unknown flag "${spelling}"; flags of subcommand "${path}" go after its name`,
					details: { flag, reason: "unknown-flag" },
				}),
			);
		}
		// Nobody knows it, or the subcommand word follows `--` or is a flag's value: the parser
		// reports the plain error.
		for (const argv of [
			["--bogus", "mid", "leaf"],
			["--force", "--", "mid", "leaf"],
			["--force", "--config", "mid", "leaf"],
			["--force", "-c", "mid", "leaf"],
		]) {
			expect(resolveCommand(root, argv, true).commandPath).toEqual(["app"]);
		}
		// Only argv routing hints: a typed path, or the failure renderer recovering the route, does not.
		expect(resolveCommand(root, ["--force", "mid", "leaf"]).commandPath).toEqual(["app"]);
	});

	it("does not hint past a word the action's arguments take", () => {
		const ls = makeNode({
			meta: "ls",
			flags: { long: { type: "boolean", short: "l", description: "long" } },
			run() {},
		});
		const root = makeNode({
			meta: "app",
			args: [{ name: "file", type: "string" }],
			subCommands: { ls },
			run() {},
		});
		// `app notes.txt ls` runs the root action, so `ls -l` would not have run either.
		expect(resolveCommand(root, ["-l", "notes.txt", "ls"], true).commandPath).toEqual(["app"]);
	});
});

describe("resolveCommand — words that name no subcommand", () => {
	it("is an argument of a command whose action declares arguments", () => {
		const root = makeNode({
			meta: "app",
			args: [{ name: "file", type: "string" }],
			subCommands: { status: makeChild("status") },
			run() {},
		});
		const result = resolveCommand(root, ["stauts"]);
		expect(result.commandPath).toEqual(["app"]);
		expect(result.argv).toEqual(["stauts"]);
	});
});
