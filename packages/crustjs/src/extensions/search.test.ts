import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import { describe, expect, it, vi } from "vite-plus/test";

import { runBuildHooks } from "../../tests/build-hooks.ts";
import { defined } from "../../tests/extensions/helpers.ts";
import { snapshot as snapshotApp, Crust, defineCommand, run } from "../index.ts";
import { captureExecute } from "../testing/index.ts";
import { BUILD_OUT_DIR_ENV } from "../tooling.ts";
import { help } from "./help.ts";
import { json } from "./json.ts";
import { formatMatches, searchCommands } from "./search-render.ts";
import { search } from "./search.ts";

function buildCli() {
	return new Crust("acme", { description: "Acme CLI" }).extend(search(), help()).add(
		defineCommand("keys", { description: "Manage API keys" }, (cmd) =>
			cmd.add(
				defineCommand("rotate", { description: "Rotate an API key" }, (sub) =>
					sub.action(() => {}),
				),
				defineCommand("list", (sub) => sub.action(() => {})),
			),
		),
		defineCommand("deploy", { description: "Deploy the app" }, (cmd) => cmd.action(() => {})),
		defineCommand("internal", { hidden: true, description: "Rotate the secret" }, (cmd) =>
			cmd.add(
				defineCommand("secret", { description: "Rotate the secret" }, (sub) =>
					sub.action(() => {}),
				),
			),
		),
	);
}

describe("search", () => {
	it("prints the best matches for people, best first", async () => {
		const { stdout, stderr, exitCode } = await captureExecute(buildCli(), [
			"search",
			"rotate api key",
		]);

		expect({ stderr, exitCode }).toEqual({ stderr: "", exitCode: 0 });
		expect(stdout).toBe(
			[
				"acme keys rotate  Rotate an API key",
				"acme keys         Manage API keys",
				"acme keys list",
				"",
			].join("\n"),
		);
	});

	it("prints only the matches as JSON under --json, groups and itself included", async () => {
		const app = buildCli().extend(json());
		const { stdout, stderr, exitCode } = await captureExecute(app, [
			"search",
			"find",
			"keys",
			"--json",
		]);

		expect({ stderr, exitCode }).toEqual({ stderr: "", exitCode: 0 });
		expect(JSON.parse(stdout)).toEqual([
			{ command: "acme keys", description: "Manage API keys", hasAction: false },
			{ command: "acme keys rotate", description: "Rotate an API key", hasAction: true },
			{ command: "acme keys list", hasAction: true },
			{
				command: "acme search",
				description: "Find the commands that best match a task described in words",
				hasAction: true,
			},
		]);
	});

	it("returns no matches and exits 0 when nothing matches, hidden commands included", async () => {
		const plain = await captureExecute(buildCli(), ["search", "secret"]);
		expect(plain).toMatchObject({ stdout: 'No command matches "secret".\n', exitCode: 0 });

		const app = buildCli().extend(json());
		const data = await captureExecute(app, ["search", "secret", "--json"]);
		expect(data).toMatchObject({ stdout: "[]\n", stderr: "", exitCode: 0 });
	});

	it("ships only searchable text and returns the live matches without walking the tree", async ({
		onTestFinished,
	}) => {
		vi.stubGlobal("__CRUST_ENTRY__", "acme");
		onTestFinished(() => {
			vi.unstubAllGlobals();
		});
		const app = new Crust("acme", { sections: [{ title: "Notes", body: "private notes" }] })
			.extend(search({ commandName: "find" }), json())
			.command("keys", (cmd) =>
				cmd
					.command("rotate", { aliases: ["renew"], description: "Rotate a key" }, (sub) =>
						sub
							.args({ name: "account", type: "string", description: "Account holder" })
							.flags({
								region: { type: "string", description: "Datacenter", default: "private default" },
								privateFlag: { type: "boolean", hidden: true },
							})
							.action(() => {}),
					)
					.command("zulu", (sub) => sub.action(() => {}))
					.command("alpha", (sub) => sub.action(() => {})),
			)
			.command("privateGroup", { hidden: true }, (cmd) =>
				cmd.command("privateSub", (sub) => sub.action(() => {})),
			);
		const { files, error } = await runBuildHooks(app);
		expect(error).toBeUndefined();
		const path = "search/v1-acme.json";
		expect([...files.keys()]).toEqual([path]);
		const catalog = defined(files.get(path), "search catalog");
		expect(catalog).not.toMatch(/private|json|additionalProperties|Find a command/i);
		const dir = await mkdtemp(join(tmpdir(), "crust-search-"));
		onTestFinished(async () => {
			vi.unstubAllEnvs();
			await rm(dir, { recursive: true, force: true });
		});
		vi.stubEnv(BUILD_OUT_DIR_ENV, dir);
		const file = join(dir, path);
		await mkdir(dirname(file));
		await writeFile(file, "[{}]");

		const root = await snapshotApp(app);
		const tasks = ["key", "renew", "holder", "datacenter", "find", "private"];
		const live = tasks.map((task) => searchCommands({ rootCommand: root }, task));
		expect(live.map((matches) => matches.map((match) => match.command))).toEqual([
			["acme keys", "acme keys rotate", "acme keys zulu", "acme keys alpha"],
			["acme keys rotate"],
			["acme keys rotate"],
			["acme keys rotate"],
			["acme find"],
			[],
		]);
		expect(() => searchCommands({ rootCommand: root }, "key", "acme")).toThrow(
			/search.*crust build/i,
		);
		await writeFile(file, catalog);
		const staged = {
			get rootCommand(): never {
				throw new Error("Staged search must not load the command tree");
			},
		};
		expect(tasks.map((task) => searchCommands(staged, task, "acme"))).toEqual(live);
	});

	it("rejects a root that cannot safely name a catalog", async ({ onTestFinished }) => {
		vi.stubGlobal("__CRUST_ENTRY__", "acme");
		onTestFinished(() => {
			vi.unstubAllGlobals();
		});
		const { error } = await runBuildHooks(new Crust("a/../../b").extend(search()));
		expect(error).toContain("Invalid search catalog name");
	});

	it("keeps unvalidated builds, other roots and same-name programmatic calls live", async ({
		onTestFinished,
	}) => {
		vi.stubGlobal("__CRUST_BUILT__", true);
		onTestFinished(() => {
			vi.unstubAllGlobals();
		});
		const other = await snapshotApp(new Crust("other").extend(search()));
		expect(searchCommands({ rootCommand: other }, "find")).toMatchObject([
			{ command: "other search" },
		]);
		vi.stubGlobal("__CRUST_ENTRY__", "acme");
		const nested = new Crust("acme")
			.extend(search())
			.command("inner", (cmd) => cmd.action(() => {}));
		expect(await run(nested, ["search"], { args: { task: ["inner"] } })).toMatchObject({
			status: "completed",
			result: [{ command: "acme inner" }],
		});
	});

	it("publishes the match array as the command's output schema", async () => {
		const snapshot = await snapshotApp(buildCli());

		expect(snapshot.subCommands.search?.outputSchema).toMatchObject({
			type: "array",
			items: { type: "object", required: ["command", "hasAction"] },
		});
	});

	it("tells people about itself in the root help", async () => {
		const { stdout } = await captureExecute(buildCli(), ["--help"]);

		expect(stdout).toContain("Find a command");
		expect(stdout).toContain('acme search "<task>"');
	});

	it("prints one line per match, aligned by display width", () => {
		expect(
			formatMatches(
				[
					{ command: "acme 鍵", description: "Rotate a key\nand print it", hasAction: true },
					{ command: "acme x", description: "Line one\r\n\nline two", hasAction: true },
					{ command: "acme keys", hasAction: false },
				],
				"key",
			),
		).toBe(
			["acme 鍵    Rotate a key and print it", "acme x     Line one line two", "acme keys"].join(
				"\n",
			),
		);
	});

	it("takes another command name, used by its documentation section too", async () => {
		const app = new Crust("acme")
			.extend(search({ commandName: "find" }), help())
			.add(
				defineCommand("search", { description: "Search issues" }, (cmd) => cmd.action(() => {})),
			);

		expect((await captureExecute(app, ["find", "issues"])).stdout).toBe(
			"acme search  Search issues\n",
		);
		expect((await captureExecute(app, ["--help"])).stdout).toContain('acme find "<task>"');
	});
});
