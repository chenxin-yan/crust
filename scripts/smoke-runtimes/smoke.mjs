import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { createAuth } from "@crustjs/auth";
import { isInGitRepo } from "@crustjs/create";
import { handler } from "@crustjs/effect";
import { padEnd, stringWidth, table, truncate, wrap } from "@crustjs/format";
import { createLogger, text as logText } from "@crustjs/log";
import { createMcpServer } from "@crustjs/mcp";
import { progress, spinner } from "@crustjs/progress";
import { canPrompt, confirm, NonInteractiveError } from "@crustjs/prompts";
import { createStore } from "@crustjs/store";
import { bold, createStyle, fg, link, pipe, red } from "@crustjs/style";
import { defineCommand, execute } from "crustjs";
import { completion } from "crustjs/completion";
import { defineConfig } from "crustjs/config";
import { defineEnv } from "crustjs/env";
import { help, json } from "crustjs/extensions";
import { man } from "crustjs/man";
import { defineApi } from "crustjs/openapi";
import { loadPackagedSkills } from "crustjs/skills";
import { captureExecute } from "crustjs/testing";

const roots = {
	auth: createAuth,
	completion,
	config: defineConfig,
	core: defineCommand,
	create: isInGitRepo,
	effect: handler,
	env: defineEnv,
	extensions: help,
	format: table,
	log: createLogger,
	man,
	mcp: createMcpServer,
	openapi: defineApi,
	progress,
	prompts: confirm,
	skills: loadPackagedSkills,
	store: createStore,
	style: createStyle,
	testing: captureExecute,
};
for (const [name, value] of Object.entries(roots)) {
	assert(value !== undefined, `Missing public export for ${name}`);
}

const paint = createStyle({ mode: "always" });
assert(paint(red)("crust") === "\u001b[31mcrust\u001b[39m", "expected red ANSI output");
assert(stringWidth("abc") === 3, "expected ASCII width 3");
assert(stringWidth("界") === 2, "expected CJK width 2");
assert(stringWidth("👋") === 2, "expected emoji width 2");
// Exercise the built fallback through layout consumers on Node, not just Bun.
for (const [input, width] of [
	["\u{1F1E6}", 1],
	["\u001b[38:2::1:2:3mX\u001b[0m", 1],
	["\u0600a", 1],
	["\u1160", 0],
	["\u{1f469}\u001b\u0018\u200d\u{1f4bb}", 2],
	["\u{1f469}\u001b\u001a\u200d\u{1f4bb}", 2],
	["\u{1f469}\u001b\u009c\u200d\u{1f4bb}", 2],
]) {
	assert.equal(stringWidth(input), width);
	assert.equal(padEnd(input, 4), input + " ".repeat(4 - width));
	assert.equal(
		table([{ Text: input }], { columns: ["Text"], border: true }),
		`| Text |\n|------|\n| ${input}${" ".repeat(5 - width)}|`,
	);
}
assert.equal(wrap("a 界", 2), "a\n界");
assert.equal(truncate("👩‍💻xyz", 3), "👩‍💻…");
const docs = pipe(pipe(fg("#ff0000"), bold), link("https://crustjs.com"));
assert.equal(
	paint(docs)("x"),
	"\u001b]8;;https://crustjs.com\u001b\\\u001b[1m\u001b[38;2;255;0;0mx\u001b[39m\u001b[22m\u001b]8;;\u001b\\",
);
assert.throws(() => fg("not-a-color"), TypeError, "expected TypeError for invalid color input");

const skillsRoot = await mkdtemp(join(tmpdir(), "crust-runtime-skills-"));
try {
	const skillDir = join(skillsRoot, "smoke-skill");
	await mkdir(skillDir);
	await writeFile(
		join(skillDir, "SKILL.md"),
		"---\nname: smoke-skill\ndescription: Runtime smoke skill\n---\n\n# Smoke\n",
	);
	const skills = loadPackagedSkills(skillsRoot);
	assert(skills.length === 1, "expected one packaged skill");
	assert(skills[0]?.description === "Runtime smoke skill", "expected parsed description");
} finally {
	await rm(skillsRoot, { recursive: true, force: true });
}

const storeRoot = await mkdtemp(join(tmpdir(), "crust-runtime-store-"));
try {
	const store = createStore({
		dirPath: storeRoot,
		name: "smoke",
		fields: { theme: { type: "string", default: "light" } },
	});
	await store.write({ theme: "dark" });
	assert((await store.read()).theme === "dark", "expected persisted store value");
} finally {
	await rm(storeRoot, { recursive: true, force: true });
}

const { stdout: output } = await captureExecute(
	defineCommand("runtime-smoke")
		.extend(help())
		.action(() => {}),
	["--help"],
);
assert(
	output.includes("runtime-smoke") && output.includes("Usage:"),
	`Sample CLI help output was incomplete:\n${output}`,
);

const rows = [{ id: 1, name: "Lee" }];
const users = defineCommand("users")
	.extend(json())
	.action(({ stderr }) => {
		createLogger({ sink: logText({ output: stderr }) }).info("Loaded users", {
			count: rows.length,
		});
		return rows;
	})
	.print((result) => table(result, { columns: ["id", "name"] }));
const human = await captureExecute(users, [], { isTTY: true, columns: 16 });
assert.equal(human.stdout, "id  name\n1   Lee\n");
assert.match(human.stderr, /Loaded users\n│/);
const machine = await captureExecute(users, ["--json"]);
assert.equal(machine.stdout, JSON.stringify(rows) + "\n");
assert.equal(machine.stderr, "info   Loaded users  count: 1\n");

const ambientErrors = [];
await execute(
	defineCommand("ambient-dist").action(async () => {
		await spinner({
			message: "Dist bridge",
			task: async () => undefined,
			theme: { success: (text) => text, message: (text) => text },
		});
	}),
	{
		argv: [],
		io: {
			stdout: { write() {} },
			stderr: { write: (chunk) => ambientErrors.push(String(chunk).replace(/\n$/, "")) },
		},
	},
);
assert.deepEqual(ambientErrors, ["✓ Dist bridge"]);

if (!canPrompt()) {
	await assert.rejects(confirm({ message: "Continue?" }), NonInteractiveError);
} else {
	console.log("runtime-smoke: skipping non-TTY assertion in an interactive terminal");
}

assert(
	isInGitRepo(new URL("../../", import.meta.url).pathname),
	"expected checkout to be a Git worktree",
);

console.log(`runtime-smoke-ok (${Object.keys(roots).length} package roots)`);
