import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { describe, expect, it } from "vite-plus/test";

import { completion } from "../../src/completion/index.ts";
import type { CompletionCommand } from "../../src/completion/spec.ts";
import { renderFish } from "../../src/completion/templates/fish.ts";
import { renderZsh } from "../../src/completion/templates/zsh.ts";
import { walkCommand } from "../../src/completion/walker.ts";
import { snapshot as snapshotApp, defineCommand } from "../../src/index.ts";
import { captureExecute } from "../../src/testing/index.ts";
import { defined } from "../support/helpers.ts";

describe("walker · validation", () => {
	it("rejects command names containing whitespace", async () => {
		const cli = defineCommand("bad")
			.add(defineCommand("ok").action(() => {}))
			.action(() => {});
		const snapshot = await snapshotApp(cli);
		const ok = defined(snapshot.subCommands.ok, "the ok command");
		// Core rejects this name; the walker still guards snapshots that come from elsewhere.
		const model = {
			...snapshot,
			subCommands: { "two words": { ...ok, meta: { ...ok.meta, name: "two words" } } },
		};
		expect(() => walkCommand(model)).toThrow(/invalid command name/);
	});

	it("rejects flag names with shell metacharacters", async () => {
		const cli = defineCommand("bad")
			.flags({ "a;rm": { type: "boolean" } })
			.action(() => {});
		const model = await snapshotApp(cli);
		expect(() => walkCommand(model)).toThrow(/invalid flag name/);
	});

	it("keeps a choice the scripts cannot hold out of them: the CLI answers for that definition", async () => {
		const cli = defineCommand("safe")
			.flags({
				target: { type: "string", choices: ["a", "two words", "$(x)"] },
				plain: { type: "string", choices: ["a", "b"] },
			})
			.args({ name: "plan", type: "string", choices: ["-1", "it's"] })
			.action(() => {});
		const spec = walkCommand(await snapshotApp(cli));
		expect(spec.flags.map(({ name, choices, complete }) => ({ name, choices, complete }))).toEqual([
			{ name: "target", choices: undefined, complete: "safe --target" },
			{ name: "plain", choices: ["a", "b"], complete: undefined },
		]);
		expect(spec.args[0]).toMatchObject({ complete: "safe plan" });
		expect(spec.args[0]?.choices).toBeUndefined();
	});

	it("strips control characters from descriptions instead of throwing", async () => {
		const cli = defineCommand("safe", {
			description: "first line\nsecond line\rstill same line",
		}).action(() => {});
		const spec = walkCommand(await snapshotApp(cli));
		// Newlines and CR collapse to spaces, so no raw newline can break
		// out of an emitted comment line.
		expect(spec.description).toBe("first line second line still same line");
	});
});

describe("--no- negation", () => {
	const spec: CompletionCommand = {
		name: "mycli",
		flags: [
			{ name: "force", spellings: ["--force", "--no-force"], type: "boolean", takesValue: false },
			{
				name: "color",
				spellings: ["--color"],
				type: "boolean",
				takesValue: false,
			},
		],
		args: [],
		subCommands: [],
	};

	it("zsh: emits --no-<name> as a separate spec", () => {
		const out = renderZsh(spec, "mycli", "1");
		expect(out).toContain("'--no-force[");
		expect(out).not.toContain("--no-color");
	});
});

describe("completion · --output-dir traversal", () => {
	it("rejects a root name containing path separators before rendering or writing files", async () => {
		const root = await mkdtemp(join(tmpdir(), "completion-traversal-"));
		const outputDir = join(root, "completions");
		try {
			const cli = defineCommand("../pwn", { version: "1.0.0" })
				.extend(completion())
				.action(() => {});
			for (const argv of [
				["completion", "bash"],
				["completion", "bash", "--output-dir", outputDir],
			]) {
				const { stderr, exitCode } = await captureExecute(cli, argv);
				expect(stderr).toMatch(/invalid root command name/);
				expect(exitCode).toBe(1);
				// Neither the output directory nor a path-traversing sibling should be written.
				expect(await readdir(root)).toEqual([]);
			}
		} finally {
			await rm(root, { recursive: true, force: true });
		}
	});
});

describe("renderFish · ordered subcommand predicate", () => {
	const spec: CompletionCommand = {
		name: "mycli",
		flags: [],
		args: [],
		subCommands: [
			{
				name: "build",
				flags: [],
				args: [],
				subCommands: [
					{
						name: "deploy", // same word at depth 2 and depth 1 below
						flags: [{ name: "fast", spellings: ["--fast"], type: "boolean", takesValue: false }],
						args: [],
						subCommands: [],
					},
				],
			},
			{
				name: "deploy", // depth-1 deploy
				flags: [{ name: "slow", spellings: ["--slow"], type: "boolean", takesValue: false }],
				args: [],
				subCommands: [],
			},
		],
	};

	it("gates each flag on its ordered command path", () => {
		const out = renderFish(spec, "mycli", "1");
		expect(out).toMatch(
			/-n '__mycli_path_at_arg \\'build\\' \\'deploy\\' \\'\*0\\' \\'\\''.*-l 'fast'/,
		);
		// Top-level deploy's `slow` flag is gated on the depth-1 path
		// `[deploy]`. Its block is empty (no children).
		expect(out).toMatch(/-n '__mycli_path_at_arg \\'deploy\\' \\'\*0\\' \\'\\''.*-l 'slow'/);
	});
});
