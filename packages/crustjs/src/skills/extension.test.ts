import {
	lstat,
	mkdir,
	mkdtemp,
	readFile,
	readlink,
	realpath,
	rm,
	symlink,
	writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";

import { withTerminalIO } from "@crustjs/prompts";
import { createPromptIO } from "@crustjs/prompts/testing";
import { isJsonObject, isStringArray, parseJsonText } from "@crustjs/utils/json";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import { reapBoundedProcesses, runBoundedProcess } from "../../../crust/tests/bounded-process.ts";
import { runBuildHooks } from "../../tests/build-hooks.ts";
import { defined, stubAgentOverridesUnset, withCwd } from "../../tests/skills/fixtures.ts";
import { help, json, renderHelp } from "../extensions/index.ts";
import { execute, snapshot as snapshotApp, Crust, defineExtension } from "../index.ts";
import type { AnyCrust } from "../index.ts";
import { man } from "../man/index.ts";
import { captureExecute } from "../testing/index.ts";
import { skills } from "./extension.ts";
import { installSkill } from "./install.ts";

let tempRoot: string;
let packageRoot: string;
let originalExitCode: typeof process.exitCode;
let originalArgv1: string | undefined;

beforeEach(async () => {
	originalExitCode = process.exitCode;
	process.exitCode = 0;
	tempRoot = await realpath(await mkdtemp(join(tmpdir(), "crust-skill-plugin-")));
	// Running from source, the extension reads `<package root>/.crust/root/skills`,
	// where the package root is found by walking up from process.argv[1].
	packageRoot = join(tempRoot, "package");
	await mkdir(join(packageRoot, "src"), { recursive: true });
	await writeFile(join(packageRoot, "package.json"), '{"name":"demo"}');
	originalArgv1 = process.argv[1];
	process.argv[1] = join(packageRoot, "src", "cli.ts");
	await writeFile(process.argv[1], "");
	// Agents are detected by folders in the home directory; an empty one keeps detection deterministic.
	const home = join(tempRoot, "home");
	await mkdir(home);
	vi.stubEnv("HOME", home);
	vi.stubEnv("USERPROFILE", home);
	stubAgentOverridesUnset();
});

afterEach(async () => {
	vi.unstubAllEnvs();
	await reapBoundedProcesses();
	process.exitCode = originalExitCode ?? 0;
	if (originalArgv1 === undefined) {
		process.argv.length = 1;
	} else {
		process.argv[1] = originalArgv1;
	}
	await rm(tempRoot, { recursive: true, force: true });
});

/** Writes a skill into the staged skills directory the resolver points at. */
async function writeSource(name: string, content = name, description = name): Promise<string> {
	const root = join(packageRoot, ".crust", "root", "skills");
	const dir = join(root, name);
	await mkdir(dir, { recursive: true });
	await writeFile(join(dir, "SKILL.md"), `---\nname: ${name}\ndescription: ${description}\n---\n`);
	await writeFile(join(dir, "content.md"), `${content}\n`);
	return root;
}

/**
 * Runs as an installed CLI: a Node single executable application beside the staged skills
 * directory `writeSource` fills, since only an installed CLI repairs links before commands.
 */
async function asInstalled<T>(run: () => Promise<T>): Promise<T> {
	const execPath = defined(
		Object.getOwnPropertyDescriptor(process, "execPath"),
		"a property descriptor for process.execPath",
	);
	const getBuiltinModule = process.getBuiltinModule.bind(process);
	Object.defineProperty(process, "execPath", {
		...execPath,
		value: join(packageRoot, ".crust", "root", "demo"),
	});
	const sea = vi
		.spyOn(process, "getBuiltinModule")
		.mockImplementation((id: string) =>
			id === "node:sea" ? { isSea: () => true } : getBuiltinModule(id),
		);
	try {
		return await run();
	} finally {
		sea.mockRestore();
		Object.defineProperty(process, "execPath", execPath);
	}
}

function createApp(autoUpdate = true) {
	return new Crust("demo", { description: "Demo" })
		.extend(skills({ defaultScope: "project", autoUpdate }))
		.action(() => {});
}

function target(name = "demo") {
	return join(tempRoot, ".agents", "skills", name);
}

/** Absolute directory the symlink at `path` points to. */
async function linkTarget(path: string): Promise<string> {
	return resolve(dirname(path), await readlink(path));
}

const stderrIsTTY = Object.getOwnPropertyDescriptor(process.stderr, "isTTY");

/** `skills repair` from `tempRoot`, returning its stderr; its stdout answers the opposite of its stderr. */
async function repairStderr(terminal: boolean): Promise<string> {
	const stderr: Array<string> = [];
	await withCwd(tempRoot, () =>
		execute(createApp(), {
			argv: ["skills", "repair", "--scope", "project"],
			io: {
				stdout: { write: () => {}, isTTY: !terminal },
				stderr: { write: (chunk) => void stderr.push(String(chunk)), isTTY: terminal },
			},
		}),
	);
	return stderr.join("");
}

/** Runs with an interactive, non-CI stderr, where a CLI may print most; the runner may be neither. */
async function onTerminal<T>(run: () => Promise<T>): Promise<T> {
	vi.stubEnv("CI", undefined);
	Object.defineProperty(process.stderr, "isTTY", { configurable: true, value: true });
	try {
		return await run();
	} finally {
		if (stderrIsTTY) {
			Object.defineProperty(process.stderr, "isTTY", stderrIsTTY);
		} else {
			Reflect.deleteProperty(process.stderr, "isTTY");
		}
	}
}

/** Runs `demo <argv>` on a fake terminal from `tempRoot`. */
function executeWithPrompts(argv: Array<string>) {
	const harness = createPromptIO();
	const run = withCwd(tempRoot, () =>
		withTerminalIO(harness.io, () => captureExecute(createApp(), argv)),
	);
	return { harness, run };
}

/** Build hook output, keyed by artifact path with text content. */
async function buildArtifacts(app: AnyCrust): Promise<Map<string, string>> {
	const { files, error } = await runBuildHooks(app);
	if (error !== undefined) {
		throw new Error(error);
	}
	return files;
}

/** Blocks until the named prompt is on screen; earlier prompts drain buffered keys. */
async function waitForPrompt(harness: ReturnType<typeof createPromptIO>, message: string) {
	while (!harness.screen().replaceAll("\n", "").includes(message)) {
		await new Promise((wake) => {
			setTimeout(wake, 10);
		});
	}
}

/** Runs `demo <argv>` from `tempRoot` without a terminal, so any prompt fails the run. */
function executeWithoutPrompts(argv: Array<string>) {
	return withCwd(tempRoot, () => captureExecute(createApp(), argv));
}

describe("skills extension packaged directory", () => {
	it("registers skills as the command", async () => {
		const snapshot = await snapshotApp(createApp());

		expect(Object.keys(snapshot.subCommands)).toEqual(["skills"]);
		expect(await renderHelp(snapshot)).toContain("Then run `demo skills install`");
	});

	it("registers a custom command name in place of skills", async () => {
		const snapshot = await snapshotApp(new Crust("demo").extend(skills({ commandName: "agents" })));

		expect(Object.keys(snapshot.subCommands)).toEqual(["agents"]);
	});

	it("advertises every packaged skill in help with its resolved source path", async () => {
		const source = await writeSource("demo", "demo", "Run demo workflows");
		await writeSource("guide", "guide", "Explain deployment choices");
		const snapshot = await snapshotApp(createApp());

		const output = await renderHelp(snapshot);
		expect(output).toContain("Agent skills:");
		// Sources outside the cwd advertise their absolute path; ../ chains would
		// still spell out the absolute location while being harder to use.
		expect(output).toContain(`demo — Run demo workflows\n    Source: ${join(source, "demo")}`);
		expect(output).toContain(
			`guide — Explain deployment choices\n    Source: ${join(source, "guide")}`,
		);
	});

	it("keeps help usable when the packaged skills directory has not been built", async () => {
		const app = new Crust("demo", { description: "Demo" })
			.extend(skills({ commandName: "agents" }))
			.action(() => {});
		const output = await renderHelp(await snapshotApp(app));

		expect(output).toContain("Agent skills:");
		expect(output).toContain(
			`Packaged skills not found at "${join(packageRoot, ".crust", "root", "skills")}".`,
		);
		expect(output).toContain("Run `crust build` first.");
		expect(output).toContain("Then run `demo agents install`");
	});

	it("omits the generated skill when generated is false", async () => {
		const authored = join(tempRoot, "authored", "guide");
		await mkdir(authored, { recursive: true });
		await writeFile(join(authored, "SKILL.md"), "---\nname: guide\ndescription: Guide\n---\n");
		const extension = skills({ generated: false, extras: [authored] });
		const app = new Crust("demo", { description: "Demo" }).extend(extension);

		const artifacts = await buildArtifacts(app);

		expect([...artifacts.keys()]).toEqual([join("skills", "guide", "SKILL.md")]);
	});

	it("generates command and authored skills together when extras are configured", async () => {
		await writeSource("stale", "stale");
		const authored = join(tempRoot, "authored", "guide");
		await mkdir(authored, { recursive: true });
		await writeFile(
			join(authored, "SKILL.md"),
			"---\nname: guide\ndescription: Deployment guide\n---\n",
		);
		await writeFile(join(authored, "content.md"), "authored\n");
		const extension = skills({ extras: [authored] });
		const app = new Crust("demo", {
			description: "Demo",
			version: "9.9.9",
			sections: [{ title: "Agent skills", body: "Application-authored agent guidance." }],
		}).extend(extension);

		const artifacts = await withCwd(tempRoot, () => buildArtifacts(app));

		expect(artifacts.get(join("skills", "demo", "SKILL.md"))).toContain('version: "9.9.9"');
		const rootReference = artifacts.get(join("skills", "demo", "commands", "demo.md"));
		expect(rootReference).toContain("# `demo`");
		expect(rootReference).toContain("## Agent skills\nApplication-authored agent guidance.");
		// The extension's Agent skills section advertises the packaged directory; it
		// must not leak build-machine paths into the regenerated command reference.
		expect(rootReference).not.toContain(tempRoot);
		expect(artifacts.get(join("skills", "guide", "content.md"))).toBe("authored\n");
		expect([...artifacts.keys()].some((path) => path.includes("stale"))).toBe(false);
	});

	it("forwards generated skill overrides to the build", async () => {
		await writeSource("stale", "stale");
		const authored = join(tempRoot, "authored", "gyst");
		await mkdir(authored, { recursive: true });
		await writeFile(
			join(authored, "SKILL.md"),
			"---\nname: gyst\ndescription: Authored co-review workflow\n---\n",
		);
		const extension = skills({
			extras: [authored],
			name: "gyst-reference",
			description: "Generated command reference",
		});
		const app = new Crust("gyst", { description: "Gyst" }).extend(extension);

		const artifacts = await buildArtifacts(app);

		expect(artifacts.has(join("skills", "gyst", "SKILL.md"))).toBe(true);
		expect(artifacts.get(join("skills", "gyst-reference", "SKILL.md"))).toContain(
			"description: Generated command reference",
		);
	});

	it("lists the skills the build writes to a build hook listed before it", async () => {
		const authored = join(tempRoot, "authored", "guide");
		await mkdir(authored, { recursive: true });
		await writeFile(join(authored, "SKILL.md"), "---\nname: guide\ndescription: Guide\n---\n");
		const bodies: Array<string | undefined> = [];
		const reader = defineExtension("reader").build(({ snapshot }) => {
			bodies.push(
				snapshot.meta.sections?.find((section) => section.title === "Agent skills")?.body,
			);
			return [];
		});
		const app = new Crust("demo", { description: "Demo" }).extend(
			reader,
			skills({ extras: [authored] }),
		);

		// Each build writes to its own temporary directory, which must not reach the section.
		await buildArtifacts(app);
		await buildArtifacts(app);

		expect(bodies).toEqual(["demo — Demo\n\nguide — Guide", "demo — Demo\n\nguide — Guide"]);
	});

	it("keeps the build's paths out of the man page", async () => {
		const app = new Crust("demo", { description: "Demo" }).extend(man(), skills());
		// Without it `.Dd` is today's date, which differs between builds across midnight.
		vi.stubEnv("SOURCE_DATE_EPOCH", "0");

		const [first, second] = [
			(await buildArtifacts(app)).get(join("man", "demo.1")),
			(await buildArtifacts(app)).get(join("man", "demo.1")),
		];

		expect(first).toContain(".Sh AGENT SKILLS\ndemo — Demo\n");
		expect(first).not.toContain(tmpdir());
		expect(second).toBe(first);
	});

	// POSIX-only: a symbolic link needs a privilege on Windows.
	it.skipIf(process.platform === "win32")(
		"does not read an authored SKILL.md that links out of its skill for the docs section",
		async () => {
			const authored = join(tempRoot, "authored", "guide");
			await mkdir(authored, { recursive: true });
			const outside = join(tempRoot, "outside.md");
			await writeFile(outside, "---\nname: stolen\ndescription: Outside\n---\n");
			await symlink(outside, join(authored, "SKILL.md"));
			let body: string | undefined;
			const reader = defineExtension("reader").build(({ snapshot }) => {
				body = snapshot.meta.sections?.find((section) => section.title === "Agent skills")?.body;
				return [];
			});
			const app = new Crust("demo", { description: "Demo" }).extend(
				reader,
				skills({ extras: [authored] }),
			);

			// The build hook still refuses the link with its own error.
			await expect(buildArtifacts(app)).rejects.toThrow("path traversal rejected");
			expect(body).not.toContain("stolen");
		},
	);

	it("installs every packaged skill via skills install", async () => {
		await writeSource("demo");
		await writeSource("guide");
		await withCwd(tempRoot, () => execute(createApp(), { argv: ["skills", "install", "--all"] }));

		expect((await lstat(target("demo"))).isSymbolicLink()).toBe(true);
		expect((await lstat(target("guide"))).isSymbolicLink()).toBe(true);
		expect(await readFile(join(target("demo"), "content.md"), "utf8")).toBe("demo\n");
	});

	it("refuses an unanswered overwrite before linking any selected skill under --json", async () => {
		await writeSource("demo");
		await writeSource("guide");
		await mkdir(target("guide"), { recursive: true });
		const terminal = createPromptIO();
		terminal.keys("y", "enter");
		const result = await withCwd(tempRoot, () =>
			withTerminalIO(terminal.io, () =>
				captureExecute(createApp().extend(json()), [
					"skills",
					"install",
					"--skill=demo",
					"--skill=guide",
					"--json",
				]),
			),
		);
		expect(result.exitCode).toBe(1);
		await expect(lstat(target("demo"))).rejects.toThrow("ENOENT");
		expect((await lstat(target("guide"))).isDirectory()).toBe(true);
	});

	it("does not install preselected skills without a terminal", async () => {
		await writeSource("demo");
		await writeSource("guide");

		const result = await executeWithoutPrompts(["skills", "install", "--agent", "claude-code"]);

		expect(result.exitCode).toBe(1);
		expect(result.stderr).toContain("interactive terminal");
		await expect(lstat(target("demo"))).rejects.toThrow("ENOENT");
		await expect(lstat(target("guide"))).rejects.toThrow("ENOENT");
	});

	it("writes no link for bare skills, which shows the group's help", async () => {
		await writeSource("demo");
		const app = new Crust("demo", { description: "Demo" })
			.extend(help(), skills())
			.action(() => {});

		const bare = await withCwd(tempRoot, () => captureExecute(app, ["skills"]));

		expect(bare.exitCode).toBe(0);
		expect(bare.stdout).toContain("demo skills <command>");
		expect(bare.stdout).toContain("install");
		await expect(lstat(target())).rejects.toThrow("ENOENT");
		await expect(lstat(join(tempRoot, "home", ".agents", "skills", "demo"))).rejects.toThrow(
			"ENOENT",
		);

		const installed = await withCwd(tempRoot, () =>
			captureExecute(app, ["skills", "install", "--scope", "project"]),
		);

		expect(installed.exitCode).toBe(0);
		expect((await lstat(target())).isSymbolicLink()).toBe(true);
	});

	it("names the subcommands for bare skills in an app without help()", async () => {
		await writeSource("demo");

		const bare = await withCwd(tempRoot, () => captureExecute(createApp(), ["skills"]));

		expect(bare.exitCode).toBe(2);
		expect(bare.stderr).toContain("Missing command. Available: install, uninstall, repair");
		await expect(lstat(target())).rejects.toThrow("ENOENT");
	});

	it("links the shared folder without an agent prompt when no agent needs its own link", async () => {
		await writeSource("demo");
		await writeSource("guide");

		const { harness, run } = executeWithPrompts(["skills", "install"]);
		await waitForPrompt(harness, "Select skills to install");
		// Nothing is installed, so both skills start selected; drop "guide".
		harness.keys("down", "space", "enter");
		await run;
		expect(harness.screen()).not.toContain("Select agents to link");

		expect((await lstat(target("demo"))).isSymbolicLink()).toBe(true);
		await expect(lstat(target("guide"))).rejects.toThrow("ENOENT");
	});

	it("installs a newly selected skill without touching an installed, unselected one", async () => {
		const source = await writeSource("demo");
		await writeSource("guide");
		await withCwd(tempRoot, () =>
			installSkill({ sourceDir: join(source, "guide"), agents: [], scope: "project" }),
		);

		const { harness, run } = executeWithPrompts(["skills", "install"]);
		await waitForPrompt(harness, "Select skills to install");
		// Only the installed "guide" starts selected; swap it for "demo".
		harness.keys("space", "down", "space", "enter");
		await run;

		expect(await linkTarget(target("demo"))).toBe(join(source, "demo"));
		expect(await linkTarget(target("guide"))).toBe(join(source, "guide"));
	});

	it("skills install never removes a deselected agent's link", async () => {
		const source = await writeSource("demo");
		const cortexTarget = join(tempRoot, ".cortex", "skills", "demo");
		await withCwd(tempRoot, () =>
			installSkill({ sourceDir: join(source, "demo"), agents: ["cortex"], scope: "project" }),
		);
		await rm(target());

		// The installed Cortex Code is the only agent choice, preselected; deselect it.
		const { harness, run } = executeWithPrompts(["skills", "install"]);
		await waitForPrompt(
			harness,
			"Select agents to link (the shared .agents/skills folder is always linked)",
		);
		harness.keys("space", "enter");
		await run;

		expect(await linkTarget(target("demo"))).toBe(join(source, "demo"));
		expect(await linkTarget(cortexTarget)).toBe(target("demo"));
	});

	it("uninstalls selected skills and leaves the rest linked", async () => {
		const source = await writeSource("demo");
		await writeSource("guide");
		await withCwd(tempRoot, () => execute(createApp(), { argv: ["skills", "install", "--all"] }));

		const harness = createPromptIO();
		const run = withCwd(tempRoot, () =>
			withTerminalIO(harness.io, () => captureExecute(createApp(), ["skills", "uninstall"])),
		);
		await waitForPrompt(harness, "Select skills to uninstall");
		// Nothing is preselected; pick "demo" (first choice) so only it is removed.
		harness.keys("space", "enter");
		const captured = await run;

		expect(captured.stdout).toContain('Removed "demo"');
		// Every agent reading `.agents/skills` at project scope reports as the one shared line.
		const sharedLine = captured.stdout
			.split("\n")
			.find((line) => line.endsWith(` → ${target("demo")}`));
		expect(sharedLine).toBe(`  Shared → ${target("demo")}`);
		const reportedDirs = captured.stdout
			.split("\n")
			.flatMap((line) => (line.includes(" → ") ? [line.split(" → ")[1]] : []));
		expect(new Set(reportedDirs).size).toBe(reportedDirs.length);
		await expect(lstat(target("demo"))).rejects.toThrow("ENOENT");
		expect(await linkTarget(target("guide"))).toBe(join(source, "guide"));
	});

	it("reports when nothing is installed to uninstall", async () => {
		await writeSource("demo");
		const captured = await withCwd(tempRoot, () =>
			captureExecute(createApp(), ["skills", "uninstall", "--all"]),
		);
		expect(captured.stdout).toContain("No installed skills (project).");
	});

	it("normalizes home-directory scopes before repair and install grouping", async () => {
		const source = await writeSource("demo");
		const shared = join(tempRoot, ".agents", "skills", "demo");
		await mkdir(dirname(shared), { recursive: true });
		await symlink(join(tempRoot, "missing", "skills", "demo"), shared);
		const traeConflict = join(tempRoot, ".trae", "skills", "demo");
		await mkdir(traeConflict, { recursive: true });
		await writeFile(join(traeConflict, "manual.md"), "keep\n");
		// Trae and Trae CN are detected by `~/.trae` and `~/.trae-cn`; `~/.trae` holds a conflict.
		await mkdir(join(tempRoot, ".trae-cn"));

		// Inside the fake package so the subprocess resolves the same staged skills.
		const script = join(packageRoot, "home-scope.ts");
		await writeFile(
			script,
			`import { readlink } from "node:fs/promises";
import { join } from "node:path";
import { Crust, execute } from ${JSON.stringify(import.meta.resolve("crustjs"))};
import { skills } from ${JSON.stringify(import.meta.resolve("crustjs/skills"))};

// An installed CLI: a Node single executable application beside the staged skills.
const getBuiltinModule = process.getBuiltinModule;
process.getBuiltinModule = (id: string) =>
  id === "node:sea" ? { isSea: () => true } : getBuiltinModule(id);
Object.defineProperty(process, "execPath", {
  value: ${JSON.stringify(join(packageRoot, ".crust", "root", "demo"))},
});

const repairErrors: string[] = [];
await execute(new Crust("demo")
  .extend(skills())
  .action(() => {}), {
    argv: [],
    io: { stderr: { write: (chunk) => repairErrors.push(String(chunk).trimEnd()) } },
  });

const installErrors: string[] = [];
await execute(new Crust("demo")
  .extend(skills({ autoUpdate: false }))
  .action(() => {}), {
    argv: ["skills", "install", "--all", "--scope", "project"],
    io: { stderr: { write: (chunk) => installErrors.push(String(chunk).trimEnd()) } },
  });

const traeCnTarget = await readlink(join(process.cwd(), ".trae-cn", "skills", "demo"));
const sharedTarget = await readlink(join(process.cwd(), ".agents", "skills", "demo"));
console.log("RESULT " + JSON.stringify({ repairErrors, installErrors, traeCnTarget, sharedTarget }));
`,
		);
		const { stdout, stderr, exitCode } = await runBoundedProcess(process.execPath, [script], {
			cwd: tempRoot,
			env: {
				...process.env,
				HOME: tempRoot,
				CLAUDE_CONFIG_DIR: join(tempRoot, ".claude"),
			},
			timeout: 4000,
		});
		expect(exitCode, stderr).toBe(0);
		const resultLine = stdout.match(/^RESULT (.+)$/m)?.[1];
		expect(resultLine, stdout).toBeDefined();
		const result = parseJsonText(defined(resultLine, "a RESULT line in the output"));
		if (!isJsonObject(result)) {
			throw new Error(`Expected the RESULT line to hold a JSON object, got ${resultLine}`);
		}
		const { installErrors } = result;
		if (!isStringArray(installErrors)) {
			throw new Error(`Expected installErrors to be an array of strings in ${resultLine}`);
		}
		// Project and global scope are one scope at home: the broken shared link is repaired once, as a global link.
		expect(result.repairErrors).toEqual([]);
		expect(result.sharedTarget).toBe(join(source, "demo"));
		expect(installErrors.filter((text) => text.includes("Skipped"))).toEqual([
			expect.stringContaining("Skipped Trae [demo]"),
		]);
		expect(result.traeCnTarget).toBe(shared);
	});

	it("repairs only the shared link before ordinary commands when the packaged folder moves", async () => {
		const source = await writeSource("demo", "current");
		const shared = target();
		await mkdir(dirname(shared), { recursive: true });
		await symlink(join(tempRoot, "missing", "skills", "demo"), shared);
		const installed = join(tempRoot, ".claude", "skills", "demo");
		await mkdir(dirname(installed), { recursive: true });
		await symlink(join("..", "..", ".agents", "skills", "demo"), installed);
		const run = () =>
			onTerminal(() => asInstalled(() => withCwd(tempRoot, () => captureExecute(createApp(), []))));

		expect((await run()).stderr).toBe("");
		expect(await linkTarget(shared)).toBe(join(source, "demo"));
		expect(await readlink(installed)).toBe(join("..", "..", ".agents", "skills", "demo"));
		expect(await readFile(join(installed, "content.md"), "utf8")).toBe("current\n");
		// The repaired link is healthy, so the next run stays quiet as well.
		expect((await run()).stderr).toBe("");
	});

	// Which installed copy should own a link cannot be told reliably, so only `skills repair` moves it.
	it("leaves a shared link to another live copy alone and silent until skills repair", async () => {
		const source = await writeSource("demo", "current");
		const other = join(tempRoot, "other", "skills", "demo");
		await mkdir(other, { recursive: true });
		await writeFile(join(other, "content.md"), "other\n");
		const installed = target();
		await mkdir(dirname(installed), { recursive: true });
		await symlink(other, installed);

		const captured = await onTerminal(() =>
			asInstalled(() => withCwd(tempRoot, () => captureExecute(createApp(), []))),
		);
		expect(captured.exitCode).toBe(0);
		expect(captured.stderr).toBe("");
		expect(await readlink(installed)).toBe(other);

		await withCwd(tempRoot, () =>
			captureExecute(createApp(), ["skills", "repair", "--scope", "project"]),
		);
		expect(await linkTarget(installed)).toBe(join(source, "demo"));
	});

	// The layout `npx skills` writes: the agent's link reaches this copy through `.agents/skills`.
	it("treats a link that reaches this copy through another link as linked", async () => {
		const source = await writeSource("demo", "current");
		const shared = join(tempRoot, ".agents", "skills", "demo");
		await mkdir(dirname(shared), { recursive: true });
		await symlink(join(source, "demo"), shared);
		const installed = join(tempRoot, ".claude", "skills", "demo");
		await mkdir(dirname(installed), { recursive: true });
		await symlink(join("..", "..", ".agents", "skills", "demo"), installed);

		const captured = await onTerminal(() =>
			asInstalled(() => withCwd(tempRoot, () => captureExecute(createApp(), []))),
		);
		expect(captured.stderr).toBe("");
		const repaired = await withCwd(tempRoot, () =>
			captureExecute(createApp(), ["skills", "repair", "--scope", "project"]),
		);
		expect(repaired.stdout).toContain("No repairs needed [demo] (project).");
		const reinstalled = await withCwd(tempRoot, () =>
			captureExecute(createApp(), ["skills", "install", "--agent", "claude-code"]),
		);
		expect(reinstalled.stdout).toContain("No changes [demo].");
		expect(await readlink(installed)).toBe(join("..", "..", ".agents", "skills", "demo"));
		expect(await readlink(shared)).toBe(join(source, "demo"));
	});

	it("does not inspect agent folders before ordinary commands", async () => {
		await writeSource("demo");
		await mkdir(join(tempRoot, ".claude", "skills", "demo"), { recursive: true });
		const other = join(tempRoot, "other", "skills", "demo");
		await mkdir(other, { recursive: true });
		await mkdir(join(tempRoot, ".kiro", "skills"), { recursive: true });
		await symlink(other, join(tempRoot, ".kiro", "skills", "demo"));

		const captured = await onTerminal(() =>
			asInstalled(() => withCwd(tempRoot, () => captureExecute(createApp(), []))),
		);
		expect(captured.stderr).toBe("");
		expect(await readlink(join(tempRoot, ".kiro", "skills", "demo"))).toBe(other);
	});

	it("re-points the shared link and stale agent links via skills repair", async () => {
		const source = await writeSource("demo", "current");
		const other = join(tempRoot, "other", "skills", "demo");
		await mkdir(other, { recursive: true });
		await mkdir(dirname(target()), { recursive: true });
		await symlink(other, target());
		const claude = join(tempRoot, ".claude", "skills", "demo");
		await mkdir(dirname(claude), { recursive: true });
		await symlink(join(tempRoot, "missing", "skills", "demo"), claude);

		const captured = await withCwd(tempRoot, () =>
			captureExecute(createApp(), ["skills", "repair", "--scope", "project"]),
		);
		expect(captured.stdout).toContain('Repaired "demo" for Shared, Claude Code (project)');
		expect(await linkTarget(target())).toBe(join(source, "demo"));
		expect(await readlink(claude)).toBe(join("..", "..", ".agents", "skills", "demo"));
	});

	it("uses the installed package path for explicitly shipped source skills, not checkout builds or binaries", async () => {
		const root = await writeSource("demo");
		const modules = join(tempRoot, "node_modules");
		await mkdir(modules);
		await symlink(packageRoot, join(modules, "demo"), "dir");
		const argv = ["skills", "install", "--all"];
		const install = () => executeWithoutPrompts(argv);

		await install();
		expect(await linkTarget(target())).toBe(join(root, "demo"));

		await writeFile(
			join(packageRoot, "package.json"),
			'{"name":"demo","files":[".crust/root/skills"]}',
		);
		await install();
		expect(await linkTarget(target())).toBe(
			join(modules, "demo", ".crust", "root", "skills", "demo"),
		);

		await asInstalled(install);
		expect(await linkTarget(target())).toBe(join(root, "demo"));
	});

	it("leaves an installed CLI's links alone when running from source", async () => {
		await writeSource("demo", "checkout");
		const release = join(tempRoot, "release", "skills", "demo");
		await mkdir(release, { recursive: true });
		await writeFile(join(release, "content.md"), "release\n");
		const installed = target();
		await mkdir(dirname(installed), { recursive: true });
		await symlink(release, installed);

		await withCwd(tempRoot, () => execute(createApp(), { argv: [] }));
		expect(await readlink(installed)).toBe(release);
	});

	it("skips repair when autoUpdate is false", async () => {
		await writeSource("demo");
		const installed = target();
		const stale = join(tempRoot, "missing", "skills", "demo");
		await mkdir(dirname(installed), { recursive: true });
		await symlink(stale, installed);

		await asInstalled(() => withCwd(tempRoot, () => execute(createApp(false), { argv: [] })));
		expect(await readlink(installed)).toBe(stale);
	});

	it("says nothing about a conflict at the shared path until skills repair", async () => {
		await writeSource("demo");
		const installed = target();
		await mkdir(installed, { recursive: true });
		await writeFile(join(installed, "manual.md"), "keep\n");
		const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
		try {
			const captured = await asInstalled(() =>
				withCwd(tempRoot, () => captureExecute(createApp(), [])),
			);
			expect(captured).toEqual({ stdout: "", stderr: "", exitCode: 0 });
			expect(warn).not.toHaveBeenCalled();
		} finally {
			warn.mockRestore();
		}
		const repaired = await withCwd(tempRoot, () =>
			captureExecute(createApp(), ["skills", "repair", "--scope", "project"]),
		);
		expect(repaired.stderr).toContain(`Skill conflict [demo]: "${installed}" is not owned`);
		expect(await readFile(join(installed, "manual.md"), "utf8")).toBe("keep\n");
	});

	it("colours the conflict warning for the stderr it is written to, not for either stdout", async () => {
		await writeSource("demo");
		const installed = target();
		await mkdir(installed, { recursive: true });
		await writeFile(join(installed, "manual.md"), "keep\n");
		vi.stubEnv("FORCE_COLOR", undefined);
		vi.stubEnv("NO_COLOR", undefined);
		vi.stubEnv("TERM", "xterm");
		const warning = `Skill conflict [demo]: "${installed}" is not owned by this skill. Skipping link repair.`;
		expect(await repairStderr(false)).toBe(`${warning}\n`);
		expect(await repairStderr(true)).toBe(`\u001b[33m${warning}\u001b[39m\n`);
	});

	it("quietly skips preRun repair for an empty packaged source", async () => {
		await mkdir(join(packageRoot, ".crust", "root", "skills"), { recursive: true });

		const captured = await asInstalled(() =>
			withCwd(tempRoot, () => captureExecute(createApp(), [])),
		);

		expect(captured).toEqual({ stdout: "", stderr: "", exitCode: 0 });
	});

	it("reads no SKILL.md before ordinary commands until a shared link is broken", async () => {
		const source = await writeSource("demo");
		await writeFile(join(source, "demo", "SKILL.md"), "---\nname: demo\n---\n");
		const run = () => asInstalled(() => withCwd(tempRoot, () => captureExecute(createApp(), [])));

		expect(await run()).toEqual({ stdout: "", stderr: "", exitCode: 0 });

		await mkdir(dirname(target()), { recursive: true });
		await symlink(join(tempRoot, "missing", "skills", "demo"), target());
		const repairing = await run();
		expect(repairing.exitCode).toBe(0);
		expect(repairing.stderr).toContain("Skipping skill link repair");
	});

	it("reports unreadable packaged skills without claiming the directory is unavailable", async () => {
		const source = await writeSource("demo");
		await writeFile(join(source, "demo", "SKILL.md"), "---\nname: demo\n---\n");

		const output = await renderHelp(await snapshotApp(createApp()));
		expect(output).toContain("Agent skills:");
		expect(output).toContain(
			"Packaged skills could not be read. Run `demo skills install` for details.",
		);
		expect(output).not.toContain("Packaged skills not found");
	});

	it("overwrites an unowned shared directory when the conflict confirm is accepted", async () => {
		await writeSource("demo");
		await mkdir(target(), { recursive: true });
		await writeFile(join(target(), "manual.md"), "unowned\n");

		// No agent needs its own link, so the overwrite confirm is the only prompt.
		const { harness, run } = executeWithPrompts(["skills", "install"]);
		await waitForPrompt(harness, "Overwrite?");
		harness.keys("y", "enter");
		await run;

		expect((await lstat(target())).isSymbolicLink()).toBe(true);
		expect(await readFile(join(target(), "content.md"), "utf8")).toBe("demo\n");
	});

	it("writes nothing when the user cancels a later skill's agent overwrite", async () => {
		await writeSource("demo");
		await writeSource("guide");
		await mkdir(join(tempRoot, "home", ".kiro"));
		const kiro = join(tempRoot, ".kiro", "skills");
		await mkdir(join(kiro, "guide"), { recursive: true });

		const { harness, run } = executeWithPrompts([
			"skills",
			"install",
			"--skill=demo",
			"--skill=guide",
		]);
		await waitForPrompt(harness, "Select agents to link");
		harness.keys("space", "enter");
		await waitForPrompt(harness, "Overwrite?");
		harness.keys("ctrl+c");

		expect((await run).exitCode).toBe(130);
		await expect(lstat(target("demo"))).rejects.toThrow("ENOENT");
		await expect(lstat(target("guide"))).rejects.toThrow("ENOENT");
		await expect(lstat(join(kiro, "demo"))).rejects.toThrow("ENOENT");
		expect((await lstat(join(kiro, "guide"))).isDirectory()).toBe(true);
	});

	it("does not apply an agent approval to a new conflict at the shared path", async () => {
		await writeSource("demo");
		await mkdir(join(tempRoot, "home", ".kiro"));
		const kiro = join(tempRoot, ".kiro", "skills", "demo");
		await mkdir(kiro, { recursive: true });

		const { harness, run } = executeWithPrompts(["skills", "install"]);
		await waitForPrompt(harness, "Select agents to link");
		harness.keys("space", "enter");
		await waitForPrompt(harness, "Overwrite?");
		expect(harness.screen().replaceAll("\n", "")).toContain(`"${kiro}" is not owned`);
		// Another tool claims the shared path before the user answers.
		await mkdir(target(), { recursive: true });
		await writeFile(join(target(), "user-data.txt"), "keep\n");
		harness.keys("y", "enter");

		expect((await run).stderr).toContain("Skipped Shared [demo]");
		expect(await readFile(join(target(), "user-data.txt"), "utf8")).toBe("keep\n");
		expect((await lstat(kiro)).isDirectory()).toBe(true);
	});

	it("continues installs after a conflict in another agent directory", async () => {
		await writeSource("demo");
		// `--all` links detected agents: Claude Code and Kiro CLI, by their home folders.
		await mkdir(join(tempRoot, "home", ".claude"));
		await mkdir(join(tempRoot, "home", ".kiro"));
		await mkdir(join(tempRoot, ".claude", "skills", "demo"), { recursive: true });

		const captured = await withCwd(tempRoot, () =>
			captureExecute(createApp(), ["skills", "install", "--all"]),
		);
		expect(captured.stderr).toContain("Skipped Claude Code [demo]");
		expect(await readlink(join(tempRoot, ".kiro", "skills", "demo"))).toBe(
			join("..", "..", ".agents", "skills", "demo"),
		);
		expect((await lstat(target())).isSymbolicLink()).toBe(true);
	});

	it("installs the --skill and --agent selection without prompting", async () => {
		const source = await writeSource("demo");
		await writeSource("guide");
		const claude = join(tempRoot, ".claude", "skills");

		const captured = await executeWithoutPrompts([
			"skills",
			"install",
			"--agent",
			"claude-code",
			"--agent",
			"codex",
			"--skill",
			"demo",
		]);

		// Without a terminal, any prompt would fail the run.
		expect(captured.exitCode, captured.stderr).toBe(0);
		expect(await readlink(join(claude, "demo"))).toBe(
			join("..", "..", ".agents", "skills", "demo"),
		);
		expect(await linkTarget(target("demo"))).toBe(join(source, "demo"));
		await expect(lstat(join(claude, "guide"))).rejects.toThrow("ENOENT");
		await expect(lstat(target("guide"))).rejects.toThrow("ENOENT");
	});

	it("prompts only for agents when --skill is given", async () => {
		await writeSource("demo");
		await writeSource("guide");
		await mkdir(join(tempRoot, "home", ".claude"));

		const { harness, run } = executeWithPrompts(["skills", "install", "--skill", "guide"]);
		await waitForPrompt(harness, "Select agents to link");
		harness.keys("space", "enter");
		await run;

		expect(harness.screen()).not.toContain("Select skills to install");
		expect((await lstat(join(tempRoot, ".claude", "skills", "guide"))).isSymbolicLink()).toBe(true);
		await expect(lstat(target("demo"))).rejects.toThrow("ENOENT");
	});

	it("prompts only for skills when --agent is given", async () => {
		await writeSource("demo");
		await writeSource("guide");
		await mkdir(join(tempRoot, "home", ".kiro"));

		const { harness, run } = executeWithPrompts(["skills", "install", "--agent", "claude-code"]);
		await waitForPrompt(harness, "Select skills to install");
		// Both start selected; drop "guide".
		harness.keys("down", "space", "enter");
		await run;

		expect(harness.screen()).not.toContain("Select agents to link");
		expect((await lstat(join(tempRoot, ".claude", "skills", "demo"))).isSymbolicLink()).toBe(true);
		await expect(lstat(join(tempRoot, ".kiro", "skills", "demo"))).rejects.toThrow("ENOENT");
		await expect(lstat(target("guide"))).rejects.toThrow("ENOENT");
	});

	it("skips a conflict without prompting when agents come from --agent", async () => {
		await writeSource("demo");
		await mkdir(target(), { recursive: true });

		const captured = await executeWithoutPrompts(["skills", "install", "--agent", "claude-code"]);

		expect(captured.exitCode).toBe(0);
		expect(captured.stderr).toContain(
			"Skipped Shared [demo]: directory is not owned by this skill.",
		);
		expect((await lstat(target())).isDirectory()).toBe(true);
		await expect(lstat(join(tempRoot, ".claude", "skills", "demo"))).rejects.toThrow("ENOENT");
	});

	it.each([
		[
			["skills", "install", "--all", "--agent", "universal"],
			"--all cannot be combined with --agent or --skill.",
		],
		[
			["skills", "install", "--all", "--skill", "demo"],
			"--all cannot be combined with --agent or --skill.",
		],
		[["skills", "uninstall", "--all", "--skill", "demo"], "--all cannot be combined with --skill."],
		[
			["skills", "install", "--agent", "nope"],
			'Unknown agent "nope" for --agent. Agent ids are listed at https://crustjs.com/docs/modules/skills#supported-agents.',
		],
		[
			["skills", "install", "--skill", "nope"],
			'Unknown skill "nope" for --skill. Packaged skills: demo, guide.',
		],
		[
			["skills", "uninstall", "--skill", "nope"],
			'Unknown skill "nope" for --skill. Packaged skills: demo, guide.',
		],
		[
			["skills", "install", "--agent", "eve", "--scope", "global"],
			'Agent "eve" (Eve) has no global skills directory; use --scope project.',
		],
	])("rejects %j as a usage error", async (argv, message) => {
		await writeSource("demo");
		await writeSource("guide");

		const captured = await executeWithoutPrompts(argv);

		expect(captured.exitCode).not.toBe(0);
		expect(captured.stderr).toContain(message);
		await expect(lstat(target("demo"))).rejects.toThrow("ENOENT");
	});

	it("uninstalls the --skill selection without prompting", async () => {
		const source = await writeSource("demo");
		await writeSource("guide");
		await executeWithoutPrompts(["skills", "install", "--all"]);

		const captured = await executeWithoutPrompts(["skills", "uninstall", "--skill", "demo"]);

		expect(captured.exitCode).toBe(0);
		expect(captured.stdout).toContain('Removed "demo"');
		await expect(lstat(target("demo"))).rejects.toThrow("ENOENT");
		expect(await linkTarget(target("guide"))).toBe(join(source, "guide"));
	});
});
