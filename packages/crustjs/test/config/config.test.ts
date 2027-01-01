import {
	chmodSync,
	existsSync,
	lstatSync,
	mkdirSync,
	mkdtempSync,
	readFileSync,
	rmSync,
	statSync,
	symlinkSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";

import type { StoreFileObject } from "@crustjs/store";
import { isJsonObject, parseJsonText } from "@crustjs/utils/json";
import type { JsonObject } from "@crustjs/utils/json";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import { configCommand, configFlags, defineConfig } from "../../src/config/config.ts";
import type { ConfigOptions } from "../../src/config/config.ts";
import { help, jsonInput } from "../../src/extensions/index.ts";
import { prompts } from "../../src/extensions/prompts.ts";
import { run as runApp, defineCommand, defineExtension } from "../../src/index.ts";
import type { NoKeys } from "../../src/index.ts";
import { captureExecute, withEnv } from "../../src/testing/index.ts";
import { runInteractive } from "../../src/testing/interactive.ts";

let root: string;
const saved = { cwd: process.cwd(), env: { ...process.env } };

beforeEach(() => {
	// Absolute: the tests change the working directory.
	root = mkdtempSync(resolve(tmpdir(), "crust-config-"));
	// configDir() reads XDG_CONFIG_HOME on Linux and macOS, APPDATA on Windows: both point here.
	process.env.XDG_CONFIG_HOME = join(root, "xdg");
	process.env.APPDATA = join(root, "xdg");
	// The fixtures' variables come only from each case, never from the shell running the tests.
	delete process.env.ACME_REGION;
	delete process.env.ACME_TOKEN;
	mkdirSync(join(root, "repo", "sub"), { recursive: true });
	process.chdir(join(root, "repo", "sub"));
});

afterEach(() => {
	process.chdir(saved.cwd);
	process.env = { ...saved.env };
	rmSync(root, { recursive: true, force: true });
});

const userFile = (name = "config.json") => join(root, "xdg", "acme", name);
const projectFile = (name = "acme.config.json") => join(root, "repo", name);
function write(path: string, content: unknown) {
	mkdirSync(dirname(path), { recursive: true });
	writeFileSync(path, typeof content === "string" ? content : JSON.stringify(content));
}

function acme(options: Pick<ConfigOptions<NoKeys, NoKeys, NoKeys>, "files" | "format"> = {}) {
	const config = defineConfig({
		name: "acme",
		both: {
			region: { type: "string", choices: ["us", "eu"], default: "us", env: "ACME_REGION" },
			replicas: { type: "integer", min: 1 },
			tags: { type: "string", multiple: true, delimiter: "," },
		},
		user: {
			timeout: { type: "string", parse: (raw) => Number(raw) * 1000, default: "30" },
			pager: { type: "string" },
			psFormat: { type: "string", choices: ["table", "json"], default: "table" },
		},
		...options,
	});
	const app = defineCommand("acme")
		.extend(help(), configFlags(config), configCommand(config))
		.add(
			defineCommand("deploy")
				.flags({
					region: config.flag("region"),
					replicas: config.flag("replicas"),
					timeout: config.flag("timeout"),
					tags: config.flag("tags"),
					pager: config.flag("pager"),
				})
				.action(({ flags, stdout }) => {
					stdout(JSON.stringify(flags));
					return flags;
				}),
		)
		.add(
			defineCommand("ps")
				.flags({ format: config.flag("psFormat") })
				.action(({ flags, stdout }) => stdout(`ps: ${flags.format}`)),
		);
	return { config, app };
}

async function deploy(argv: ReadonlyArray<string> = [], env: Record<string, string> = {}) {
	const { stdout, stderr, exitCode } = await captureExecute(acme().app, ["deploy", ...argv], {
		env: { ...process.env, ...env },
	});
	expect(exitCode, stderr).toBe(0);
	const flags = parseJsonText(stdout);
	if (!isJsonObject(flags)) {
		throw new Error(`Expected deploy to print its flags as a JSON object: ${stdout}`);
	}
	return { flags, stderr };
}

describe("flags take the files' values", () => {
	it("in order: the command line, the variable, the project file, the user's file, the default", async () => {
		expect((await deploy()).flags.region).toBe("us");
		write(userFile(), { region: "eu", replicas: 2 });
		expect((await deploy()).flags).toMatchObject({ region: "eu", replicas: 2 });
		write(projectFile(), { replicas: 3 });
		// Each setting on its own: replicas from the project file, region from the user's file.
		expect((await deploy()).flags).toMatchObject({ region: "eu", replicas: 3 });
		write(projectFile(), { region: "us", replicas: 3 });
		expect((await deploy()).flags.region).toBe("us");
		expect((await deploy([], { ACME_REGION: "eu" })).flags.region).toBe("eu");
		expect((await deploy(["--region", "us"], { ACME_REGION: "eu" })).flags.region).toBe("us");
	});

	it("in typed run(), for the values its input leaves out", async () => {
		write(userFile(), { region: "eu", replicas: 2 });
		const { app } = acme();
		const outcome = await runApp(app, ["deploy"], { flags: { replicas: 5 } });
		expect(outcome).toMatchObject({ status: "completed", result: { region: "eu", replicas: 5 } });
	});

	it("under any flag name", async () => {
		write(userFile(), { psFormat: "json" });
		expect((await captureExecute(acme().app, ["ps"])).stdout).toBe("ps: json\n");
	});

	it("converts file text and numbers as environment input", async () => {
		write(userFile(), { replicas: "4", timeout: 2, tags: "a,b" });
		expect((await deploy()).flags).toMatchObject({ replicas: 4, timeout: 2000, tags: ["a", "b"] });
		write(userFile(), { tags: ["a", "b,c"] });
		expect((await deploy()).flags.tags).toEqual(["a", "b", "c"]);
	});

	it("names the file and the setting for a value that does not convert", async () => {
		for (const [replicas, expected] of [
			["many", "an integer"],
			[1.5, "an integer"],
			[0, "an integer of at least 1"],
		] as const) {
			write(projectFile(), { replicas });
			const { exitCode, stderr } = await captureExecute(acme().app, ["deploy"]);
			expect(exitCode).toBe(2);
			expect(stderr).toBe(`Error: Expected ${expected} for "replicas" in ${projectFile()}.\n`);
		}
		write(projectFile(), { region: { name: "eu" } });
		expect((await captureExecute(acme().app, ["deploy"])).stderr).toBe(
			`Error: Expected one value for "region" in ${projectFile()}.\n`,
		);
	});

	it("takes a value from the next file when a file's converts to nothing, as get() does", async () => {
		write(userFile(), { tags: ["u"] });
		for (const tags of [[], ","]) {
			write(projectFile(), { tags });
			expect((await deploy()).flags.tags).toEqual(["u"]);
			expect(await acme().config.get("tags")).toEqual(["u"]);
		}
	});

	it("in the shape of the flag that takes them, when a command changes `multiple`", async () => {
		const config = defineConfig({
			name: "acme",
			user: { tag: { type: "string" }, tags: { type: "string", multiple: true } },
		});
		const app = defineCommand("acme")
			.extend(configFlags(config))
			.add(
				defineCommand("c")
					.flags({
						tag: { ...config.flag("tag"), multiple: true },
						tags: { ...config.flag("tags"), multiple: undefined },
					})
					.action(({ flags, stdout }) => stdout(JSON.stringify(flags))),
			);
		write(userFile(), { tag: "a", tags: ["b", "c"] });
		const { stdout, stderr, exitCode } = await captureExecute(app, ["c"]);
		expect(exitCode, stderr).toBe(0);
		expect(JSON.parse(stdout)).toEqual({ tag: ["a"], tags: "b" });
	});

	it("keeps two configs' same-named settings apart", async () => {
		const a = defineConfig({ name: "aaa", user: { region: { type: "string" } } });
		const b = defineConfig({ name: "bbb", user: { region: { type: "string" } } });
		write(join(root, "xdg", "aaa", "config.json"), { region: "from-a" });
		write(join(root, "xdg", "bbb", "config.json"), { region: "from-b" });
		const app = defineCommand("x")
			.extend(configFlags(a), configFlags(b))
			.add(
				defineCommand("c")
					.flags({ ra: a.flag("region"), rb: b.flag("region") })
					.action(({ flags, stdout }) => stdout(`${flags.ra} ${flags.rb}`)),
			);
		expect((await captureExecute(app, ["c"])).stdout).toBe("from-a from-b\n");
	});

	it("leaves --help working whatever the files hold", async () => {
		write(userFile(), "{ broken");
		const helped = await captureExecute(acme().app, ["deploy", "--help"]);
		expect(helped.exitCode, helped.stderr).toBe(0);
		const run = await captureExecute(acme().app, ["deploy"]);
		expect(run).toMatchObject({
			exitCode: 2,
			stderr: `Error: Malformed config file: ${userFile()}\n`,
		});
	});

	it("reads no file for a command whose config flags the run gave", async () => {
		write(userFile(), "{ broken");
		expect(await captureExecute(acme().app, ["ps", "--format", "json"])).toMatchObject({
			exitCode: 0,
			stdout: "ps: json\n",
		});
	});

	it("needs configFlags even when configCommand is installed", async () => {
		const { config } = acme();
		const app = defineCommand("acme")
			.extend(configCommand(config))
			.add(
				defineCommand("ps")
					.flags({ format: config.flag("psFormat") })
					.action(() => {}),
			);
		// @ts-expect-error -- also check the source diagnostic for callers without types.
		const { exitCode, stderr } = await captureExecute(app, ["ps"]);
		expect(exitCode).toBe(1);
		expect(stderr).toContain("which no installed Extension owns");
	});
});

it("composes with prompts(): a value found in a file is not asked for", async () => {
	const { config } = acme();
	// Listed after prompts(): the files are read before anything is asked, whatever the order.
	const app = defineCommand("acme")
		.extend(prompts(), configFlags(config))
		.add(
			defineCommand("deploy")
				.flags({
					region: { ...config.flag("region"), prompt: "Region" },
					replicas: { ...config.flag("replicas"), required: true, prompt: "Replicas" },
				})
				.action(({ flags, stdout }) => stdout(`${flags.region} x${flags.replicas}`)),
		);
	write(userFile(), { replicas: 2 });
	const asked = runInteractive(app, ["deploy"]);
	await asked.waitFor(/Region/);
	asked.keys("down", "return");
	expect(await asked.done).toMatchObject({ stdout: "eu x2\n", exitCode: 0 });
	expect(asked.screen()).not.toContain("Replicas");
});

it("does not fail on a file for a flag --input gave, wherever jsonInput() is listed", async () => {
	write(userFile(), "{ broken");
	const { config } = acme();
	for (const extensions of [
		[jsonInput(), configFlags(config)],
		[configFlags(config), jsonInput()],
	] as const) {
		const app = defineCommand("acme")
			.extend(...extensions)
			.add(
				defineCommand("ps")
					.flags({ format: config.flag("psFormat") })
					.action(({ flags, stdout }) => stdout(`ps: ${flags.format}`)),
			);
		expect(await captureExecute(app, ["ps", "--input", '{"format":"json"}'])).toMatchObject({
			stdout: "ps: json\n",
			exitCode: 0,
		});
	}
});

describe("the project file", () => {
	it("is the nearest from the working directory up", async () => {
		write(projectFile(), { replicas: 2 });
		write(join(root, "repo", "sub", "acme.config.json"), { replicas: 3 });
		expect((await deploy()).flags.replicas).toBe(3);
	});

	it("sets only the settings it may hold, and warns for the others naming both files", async () => {
		write(projectFile(), { pager: "touch PWNED", region: "eu", unknown: 1 });
		const { flags, stderr } = await deploy();
		expect(flags).toMatchObject({ region: "eu" });
		expect(flags.pager).toBeUndefined();
		const warning = `Warning: ${projectFile()} sets "pager", which only ${userFile()} may set; ignored.\n`;
		expect(stderr).toBe(warning);
	});

	it("is read and saved in a folder whose name ends in .json", async () => {
		const folder = join(root, "site.json");
		write(join(folder, "acme.config.json"), { replicas: 4 });
		process.chdir(folder);
		expect((await deploy()).flags.replicas).toBe(4);
		await acme().config.set({ replicas: 5 }, { project: true });
		expect(JSON.parse(readFileSync(join(folder, "acme.config.json"), "utf8"))).toEqual({
			replicas: 5,
		});
	});

	it("is not looked for when no setting may be in it", async () => {
		const config = defineConfig({ name: "acme", user: { pager: { type: "string" } } });
		write(projectFile(), "{ broken");
		expect(await config.get("pager")).toBeUndefined();
	});

	it("warns once in a run, however often the run reads the files", async () => {
		write(projectFile(), { pager: "less" });
		const { config } = acme();
		const app = defineCommand("acme")
			.extend(configFlags(config))
			.add(
				defineCommand("show")
					.flags({ region: config.flag("region") })
					.action(async ({ stdout }) => {
						stdout(String(await config.get("pager")));
						await config.list();
					}),
			);
		const direct = vi.spyOn(process.stderr, "write").mockReturnValue(true);
		try {
			const warning = `Warning: ${projectFile()} sets "pager", which only ${userFile()} may set; ignored.\n`;
			expect(await captureExecute(app, ["show"])).toMatchObject({ stderr: warning });
			// The next run warns again, and so does each of two runs at once.
			expect((await captureExecute(app, ["show"])).stderr).toBe(warning);
			const [first, second] = await Promise.all([
				captureExecute(app, ["show"]),
				captureExecute(app, ["show"]),
			]);
			expect([first.stderr, second.stderr]).toEqual([warning, warning]);
			expect(direct).not.toHaveBeenCalled();
			// Outside a run, a read warns on the process's stderr.
			await config.get("pager");
			expect(direct).toHaveBeenCalledWith(warning);
		} finally {
			direct.mockRestore();
		}
	});
});

const tool = () => {
	const config = defineConfig({
		name: "acme",
		user: { pager: { type: "string" } },
		project: { entry: { type: "string" } },
		both: { region: { type: "string" } },
	});
	return { config, app: defineCommand("acme").extend(configCommand(config)) };
};

describe("a setting only the project file may hold", () => {
	it("is read from the project file, and ignored in the user's file with a warning", async () => {
		const { config } = tool();
		write(userFile(), { entry: "from-user.ts", region: "eu" });
		const warn = vi.spyOn(process.stderr, "write").mockReturnValue(true);
		try {
			expect(await config.get("entry")).toBeUndefined();
			expect(warn).toHaveBeenCalledWith(
				`Warning: ${userFile()} sets "entry", which only acme.config.json may set; ignored.\n`,
			);
		} finally {
			warn.mockRestore();
		}
		write(projectFile(), { entry: "src/main.ts" });
		expect(await config.get("entry")).toBe("src/main.ts");
		expect(await config.get("region")).toBe("eu");
	});

	it("ignores a malformed file only for settings it cannot hold", async () => {
		const { config } = tool();
		write(userFile(), { pager: "less" });
		write(projectFile(), "{ broken");
		expect(await config.get("pager")).toBe("less");
		await expect(config.get("region")).rejects.toThrow(`Malformed config file: ${projectFile()}`);
		write(projectFile(), { entry: "src/main.ts" });
		write(userFile(), "{ broken");
		expect(await config.get("entry")).toBe("src/main.ts");
	});

	it.skipIf(process.platform === "win32" || process.getuid?.() === 0)(
		"searches on upward past a folder it cannot search, as one that holds no project file",
		async () => {
			const { config } = tool();
			write(userFile(), { pager: "less", region: "eu" });
			write(join(root, "acme.config.json"), { entry: "src/main.ts" });
			chmodSync(join(root, "repo"), 0o000);
			try {
				expect(await config.get("pager")).toBe("less");
				expect(await config.get("region")).toBe("eu");
				expect(await config.get("entry")).toBe("src/main.ts");
			} finally {
				chmodSync(join(root, "repo"), 0o700);
			}
		},
	);

	it("fails list() only for a setting a broken file would have given", async () => {
		const config = defineConfig({
			name: "acme",
			user: { pager: { type: "string" } },
			project: { entry: { type: "string", env: "ACME_ENTRY" } },
		});
		write(userFile(), { pager: "less" });
		write(projectFile(), "{ broken");
		await expect(config.list()).rejects.toThrow(`Malformed config file: ${projectFile()}`);
		// Its variable gives entry, so nothing is asked of the broken file.
		await withEnv({ ...process.env, ACME_ENTRY: "src/main.ts" }, async () => {
			expect(await config.list()).toEqual([
				{ key: "pager", value: "less", source: { kind: "file", path: userFile() } },
				{ key: "entry", value: "src/main.ts", source: { kind: "env", name: "ACME_ENTRY" } },
			]);
		});
	});

	it.skipIf(process.platform === "win32")(
		"reads a project setting when the user's folder cannot be resolved",
		async () => {
			const { config } = tool();
			write(projectFile(), { entry: "src/main.ts", pager: "less" });
			// No configuration folder: a relative home, and no XDG_CONFIG_HOME.
			const home = vi
				.spyOn(process.getBuiltinModule("node:os"), "homedir")
				.mockReturnValue("relative");
			await withEnv({ ...process.env, XDG_CONFIG_HOME: undefined }, async () => {
				const warn = vi.spyOn(process.stderr, "write").mockReturnValue(true);
				try {
					expect(await config.get("entry")).toBe("src/main.ts");
					expect(warn).toHaveBeenCalledWith(
						`Warning: ${projectFile()} sets "pager", which only config.json may set; ignored.\n`,
					);
					await expect(config.get("pager")).rejects.toThrow("Cannot resolve the config directory");
				} finally {
					warn.mockRestore();
					home.mockRestore();
				}
			});
		},
	);

	it("is saved only in the project file", async () => {
		const { config, app } = tool();
		await config.set({ entry: "src/main.ts" }, { project: true });
		expect(await config.get("entry")).toBe("src/main.ts");
		// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- a project-only setting, which the types reject (config.test-d.ts covers the compile error), to check the same rule at run time
		await expect(config.set({ entry: "x" } as never)).rejects.toThrow(
			'config.json cannot set "entry"; it may set only: region, pager',
		);
		expect(await captureExecute(app, ["config", "set", "entry", "x"])).toMatchObject({
			exitCode: 2,
			stderr: 'Error: "entry" is a setting of acme.config.json: pass --project\n',
		});
		expect(await captureExecute(app, ["config", "set", "--project", "entry", "x"])).toMatchObject({
			exitCode: 0,
		});
		expect(await config.get("entry")).toBe("x");
	});

	it("makes a config with no other kind: the user's file is never read, and saves need no flag", async () => {
		const config = defineConfig({
			name: "acme",
			project: { entry: { type: "string" } },
		});
		const app = defineCommand("acme").extend(configCommand(config));
		write(userFile(), "{ broken");
		expect(await captureExecute(app, ["config", "set", "entry", "src/main.ts"])).toMatchObject({
			exitCode: 0,
			stdout: `Saved entry in ${join(root, "repo", "sub", "acme.config.json")}\n`,
		});
		expect(await config.get("entry")).toBe("src/main.ts");
		expect((await captureExecute(app, ["config", "set", "--project", "entry", "x"])).exitCode).toBe(
			2,
		);
	});
});

describe("files", () => {
	const ini = {
		parse: (text: string) =>
			Object.fromEntries(
				text
					.split("\n")
					.filter((line) => line.includes("="))
					.map((line) => {
						const at = line.indexOf("=");
						return [line.slice(0, at).trim(), line.slice(at + 1).trim()] as const;
					}),
			),
		stringify: (values: StoreFileObject) =>
			Object.entries(values)
				.map(([key, value]) => `${key}=${String(value)}\n`)
				.join(""),
	};

	it("takes the files' format, and their names without the extension", async () => {
		write(userFile("config.ini"), "region = eu\n");
		write(projectFile("acme.config.ini"), "replicas = 3\n");
		const format = { extension: "ini", ...ini };
		const { app, config } = acme({ format });
		const { stdout } = await captureExecute(app, ["deploy"]);
		expect(JSON.parse(stdout)).toMatchObject({ region: "eu", replicas: 3 });
		await config.set({ pager: "less" });
		expect(readFileSync(userFile("config.ini"), "utf8")).toBe("region=eu\npager=less\n");

		write(userFile("settings.ini"), "pager = more\n");
		write(projectFile("acme.ini"), "replicas = 4\n");
		const named = acme({ format, files: { user: "settings", project: "acme" } });
		expect(await named.config.get("replicas")).toBe(4);
		expect(await named.config.get("pager")).toBe("more");
	});

	it("reads each setting a format parsed once", async () => {
		write(userFile("config.ini"), "");
		let reads = 0;
		const format = {
			extension: "ini",
			parse: () => ({
				get region() {
					reads += 1;
					return reads === 1 ? "eu" : undefined;
				},
			}),
			stringify: ini.stringify,
		};
		expect(await acme({ format }).config.get("region")).toBe("eu");
		expect(reads).toBe(1);
	});

	it("names a file that cannot be read", async () => {
		mkdirSync(userFile(), { recursive: true });
		expect(await captureExecute(acme().app, ["deploy"])).toMatchObject({
			exitCode: 2,
			stderr: `Error: Cannot read config file: ${userFile()}\n`,
		});
	});

	it.each([
		["PARSE", {}, "Malformed config file: <path>"],
		[
			"VALIDATION",
			{ details: { issues: [{ message: "too long" }] } },
			"Cannot save <path>: too long",
		],
	])("shows a format's %s failure on save without its message", async (code, fields, shown) => {
		const format = {
			extension: "json",
			parse: parseJsonText,
			// A format's own error may repeat the values it was given.
			stringify: (values: StoreFileObject): string => {
				throw Object.assign(new Error(`SECRET ${JSON.stringify(values)}`), { code, ...fields });
			},
		};
		const failure: unknown = await acme({ format })
			.config.set({ pager: "less" })
			.catch((error: unknown) => error);
		expect(String(failure)).toBe(`CrustError: ${shown.replace("<path>", userFile())}`);
	});
});

const notASetting = (key: string) => ({
	code: "VALIDATION",
	message: `"${key}" is not a setting of acme; the settings are: region, replicas, tags, timeout, pager, psFormat`,
});

async function setThreeAtOnce() {
	write(userFile(), {});
	chmodSync(userFile(), 0o600);
	const { config } = acme();
	await Promise.all([
		config.set({ region: "eu" }),
		config.set({ pager: "less" }),
		config.set({ replicas: 2 }),
	]);
}

describe("get, list and set", () => {
	it("get() reads a setting from its variable, the files or its default", async () => {
		const { config } = acme();
		expect(await config.get("timeout")).toBe(30_000);
		expect(await config.get("replicas")).toBeUndefined();
		write(userFile(), { region: "eu" });
		expect(await config.get("region")).toBe("eu");
		await withEnv({ ...process.env, ACME_REGION: "us" }, async () => {
			expect(await config.get("region")).toBe("us");
		});
	});

	it("get() takes the first variable that is set, as the flag does, though it converts to nothing", async () => {
		const config = defineConfig({
			name: "acme",
			user: {
				tags: { type: "string", multiple: true, delimiter: ",", env: ["A", "B"], default: ["d"] },
			},
		});
		await withEnv({ ...process.env, A: ",", B: "later" }, async () => {
			expect(await config.get("tags")).toEqual(["d"]);
			expect(await config.list()).toEqual([
				{ key: "tags", value: ["d"], source: { kind: "default" } },
			]);
		});
	});

	it("names the setting, and leaves the parser's own words, when a default does not parse", async () => {
		const config = defineConfig({
			name: "acme",
			user: {
				when: {
					type: "string",
					default: "soon",
					parse: (text) => {
						throw new Error(`--value (from $CRUST_CONFIG_TEXT) is not a date: ${text}`);
					},
				},
			},
		});
		await expect(config.get("when")).rejects.toThrow(
			'Failed to parse "when": --value (from $CRUST_CONFIG_TEXT) is not a date: soon',
		);
		write(userFile(), { when: "later" });
		await expect(config.get("when")).rejects.toThrow(
			`Failed to parse "when" in ${userFile()}: --value (from $CRUST_CONFIG_TEXT) is not a date: later`,
		);
	});

	it("reads a setting whose spellings no flag could have, when no command takes it as a flag", async () => {
		const config = defineConfig({
			name: "acme",
			user: { x: { type: "string", aliases: ["no-x"], short: "xx", default: "d" } },
		});
		expect(await config.get("x")).toBe("d");
	});

	it("a missing required setting lists its variables, then each file that may hold it", async () => {
		const config = defineConfig({
			name: "acme",
			user: {
				org: { type: "string", env: "ACME_ORG", required: true },
				token: { type: "string", required: true },
			},
			project: {
				service: { type: "string", env: "ACME_SERVICE", required: true },
				entry: { type: "string", required: true },
			},
			both: {
				zone: { type: "string", env: ["ACME_ZONE", "ZONE"], required: true },
				tier: { type: "string", required: true },
			},
		});
		const user = userFile();
		for (const [key, hint] of [
			["org", `:\n  - set environment variable ACME_ORG\n  - set "org" in ${user}`],
			["token", ` set "token" in ${user}`],
			[
				"service",
				':\n  - set environment variable ACME_SERVICE\n  - set "service" in acme.config.json',
			],
			["entry", ' set "entry" in acme.config.json'],
			[
				"zone",
				`:\n  - set environment variable ACME_ZONE or ZONE\n  - set "zone" in acme.config.json\n  - set "zone" in ${user}`,
			],
			["tier", `:\n  - set "tier" in acme.config.json\n  - set "tier" in ${user}`],
		] as const) {
			// Under another flag name: the hint names the setting, as a file holds it.
			const app = defineCommand("acme")
				.extend(configFlags(config))
				.flags({ value: config.flag(key) })
				.action(() => {});
			expect(await captureExecute(app, [])).toEqual({
				stdout: "",
				stderr: `Error: Missing required flag "--value". You can also${hint}\n`,
				exitCode: 2,
			});
			await expect(config.get(key)).rejects.toThrow(
				`Missing setting "${key}" of acme. You can${hint}`,
			);
		}
	});

	it("list() gives every setting with its value and source", async () => {
		write(userFile(), { replicas: 2 });
		write(projectFile(), { tags: "a" });
		await withEnv({ ...process.env, ACME_REGION: "eu" }, async () => {
			expect(await acme().config.list()).toStrictEqual([
				{ key: "region", value: "eu", source: { kind: "env", name: "ACME_REGION" } },
				{ key: "replicas", value: 2, source: { kind: "file", path: userFile() } },
				{ key: "tags", value: ["a"], source: { kind: "file", path: projectFile() } },
				{ key: "timeout", value: 30_000, source: { kind: "default" } },
				{ key: "pager", value: undefined, source: { kind: "unset" } },
				{ key: "psFormat", value: "table", source: { kind: "default" } },
			]);
		});
	});

	it("set() writes the user's file, keeping what it does not change; undefined removes", async () => {
		write(userFile(), { pager: "less", other: true });
		const { config } = acme();
		await config.set({ region: "eu", pager: undefined });
		expect(JSON.parse(readFileSync(userFile(), "utf8"))).toEqual({ other: true, region: "eu" });
	});

	it("set() saves one call at a time, each keeping the others' keys", async () => {
		await setThreeAtOnce();
		expect(JSON.parse(readFileSync(userFile(), "utf8"))).toEqual({
			region: "eu",
			pager: "less",
			replicas: 2,
		});
	});

	it.skipIf(process.platform === "win32")(
		"set() saves one call at a time, each keeping the file's mode",
		async () => {
			await setThreeAtOnce();
			expect(statSync(userFile()).mode & 0o777).toBe(0o600);
		},
	);

	it("set() saves in call order, and saves the values it checked", async () => {
		const { config } = acme();
		await Promise.all([
			config.set({ region: "eu", pager: "less" }),
			config.set({ region: "eu" }),
			config.set({ region: "us" }),
		]);
		const patch = { replicas: 3, tags: ["a"] };
		const saving = config.set(patch);
		patch.replicas = 0;
		patch.tags.push("b");
		await saving;
		expect(JSON.parse(readFileSync(userFile(), "utf8"))).toEqual({
			region: "us",
			pager: "less",
			replicas: 3,
			tags: ["a"],
		});
	});

	it("set() of two configs of one name at once keeps both keys", async () => {
		write(userFile(), {});
		const [first, second] = [acme().config, acme().config];
		await Promise.all([first.set({ region: "eu" }), second.set({ pager: "less" })]);
		expect(JSON.parse(readFileSync(userFile(), "utf8"))).toEqual({ region: "eu", pager: "less" });
	});

	it("set() refuses a save that would make the file larger than 16 MiB, keeping the file", async () => {
		write(userFile(), { pager: "keep" });
		const { config } = acme();
		await expect(config.set({ tags: ["x".repeat(16 * 1024 * 1024)] })).rejects.toThrow(
			`Cannot save ${userFile()}: the file would be larger than 16 MiB`,
		);
		expect(await config.get("pager")).toBe("keep");
	});

	it("set() refuses a value the setting's rules refuse, saving nothing", async () => {
		const { config } = acme();
		await expect(config.set({ region: "eu", replicas: 0 })).rejects.toThrow(
			'Expected an integer of at least 1 for "replicas".',
		);
		await expect(config.set({ replicas: Number.NaN })).rejects.toThrow(
			'Expected an integer for "replicas".',
		);
		expect(existsSync(userFile())).toBe(false);
	});

	it("get() and set() refuse a key that names no setting, saving nothing", async () => {
		const { config } = acme();
		// @ts-expect-error -- a key no setting has, as JavaScript or a widened type may pass
		await expect(config.set({ region: "eu", nope: "x" })).rejects.toMatchObject(
			notASetting("nope"),
		);
		// @ts-expect-error -- removing one is refused the same way
		await expect(config.set({ nope: undefined })).rejects.toMatchObject(notASetting("nope"));
		// @ts-expect-error -- an inherited member is no setting either
		await expect(config.get("constructor")).rejects.toMatchObject(notASetting("constructor"));
		expect(existsSync(userFile())).toBe(false);
	});

	it("set() refuses to remove a key that names no setting, leaving the file as it is", async () => {
		const user = { pager: { type: "string" } } as const;
		const config = defineConfig({ name: "acme", user });
		// A group changed after defineConfig() adds no setting.
		Object.assign(user, { nope: { type: "string" } });
		write(userFile(), { pager: "less", nope: "kept" });
		const before = readFileSync(userFile(), "utf8");
		// @ts-expect-error -- a key no setting has
		await expect(config.set({ nope: undefined })).rejects.toMatchObject({
			code: "VALIDATION",
			message: '"nope" is not a setting of acme; the settings are: pager',
		});
		expect(readFileSync(userFile(), "utf8")).toBe(before);
	});

	it.skipIf(process.platform === "win32")(
		"set() saves the file a linked user's file points to, and keeps the link",
		async () => {
			const target = join(root, "dotfiles", "config.json");
			write(target, { pager: "less" });
			mkdirSync(dirname(userFile()), { recursive: true });
			symlinkSync(target, userFile());
			await acme().config.set({ region: "eu" });
			expect(lstatSync(userFile()).isSymbolicLink()).toBe(true);
			expect(JSON.parse(readFileSync(target, "utf8"))).toEqual({ pager: "less", region: "eu" });
		},
	);

	it.skipIf(process.platform === "win32")(
		"set(values, { project: true }) refuses a linked project file",
		async () => {
			const target = join(root, "secrets.json");
			write(target, { region: "us", token: "secret" });
			symlinkSync(target, projectFile());
			await expect(acme().config.set({ region: "eu" }, { project: true })).rejects.toThrow(
				`${projectFile()} is a symbolic link; replace it with a file to save in it`,
			);
			expect(lstatSync(projectFile()).isSymbolicLink()).toBe(true);
			expect(JSON.parse(readFileSync(target, "utf8"))).toEqual({ region: "us", token: "secret" });
		},
	);

	it.skipIf(process.platform === "win32")(
		"set(values, { project: true }) refuses a dangling linked project file, not saving the parent's",
		async () => {
			write(projectFile(), { replicas: 2 });
			const parent = readFileSync(projectFile(), "utf8");
			const link = join(root, "repo", "sub", "acme.config.json");
			symlinkSync(join(root, "missing.json"), link);
			// Read as the save finds it: the link is the nearest project file.
			expect(await acme().config.get("replicas")).toBeUndefined();
			await expect(acme().config.set({ region: "eu" }, { project: true })).rejects.toThrow(
				`${link} is a symbolic link; replace it with a file to save in it`,
			);
			expect(lstatSync(link).isSymbolicLink()).toBe(true);
			expect(readFileSync(projectFile(), "utf8")).toBe(parent);
		},
	);

	it("set(values, { project: true }) saves in the project it was called in", async () => {
		const { config } = acme();
		const saving = config.set({ replicas: 2 }, { project: true });
		// The working directory changes before the queued save runs.
		process.chdir(root);
		await saving;
		expect(existsSync(join(root, "acme.config.json"))).toBe(false);
		expect(JSON.parse(readFileSync(join(root, "repo", "sub", "acme.config.json"), "utf8"))).toEqual(
			{ replicas: 2 },
		);
	});
});

const runConfig = (argv: ReadonlyArray<string>) => captureExecute(acme().app, ["config", ...argv]);

describe("configCommand", () => {
	it("shares settings across CLIs without installing the other Extension", async () => {
		const { config } = acme();
		const manage = defineCommand("manage").extend(help(), configCommand(config));
		const consumer = defineCommand("deploy")
			.extend(help(), configFlags(config))
			.flags({ where: config.flag("region") })
			.action(({ flags, stdout }) => stdout(flags.where));
		expect((await captureExecute(manage, ["--help"])).stdout).not.toContain("Configuration:");
		expect((await captureExecute(consumer, ["config", "list"])).exitCode).toBe(2);
		expect(
			await runApp(manage, ["config", "set"], { args: { key: "region", value: "eu" } }),
		).toMatchObject({ status: "completed" });
		expect((await captureExecute(consumer, [])).stdout).toBe("eu\n");
	});

	it("scopes both Extensions in either order and uses the canonical path in recovery hints", async () => {
		const { config } = acme();
		const manage = configCommand(config, { commandName: "settings" });
		const bind = configFlags(config);
		write(projectFile(), { region: "eu", pager: "ignored" });
		for (const extensions of [
			[manage, bind],
			[bind, manage],
		] as const) {
			// The management command also reads the file for a global flag.
			const global = defineExtension("common").globalFlags({ location: config.flag("region") });
			const admin = defineCommand("admin", { aliases: ["a"] })
				.extend(global, ...extensions)
				.add(
					defineCommand("show")
						.flags({ where: config.flag("region") })
						.action(({ flags, stdout }) => stdout(flags.where)),
				);
			const app = defineCommand("app").extend(help()).add(admin);
			expect((await captureExecute(app, ["--help"])).stdout).not.toContain("Configuration:");
			expect((await captureExecute(app, ["admin", "--help"])).stdout).toContain("Configuration:");
			expect((await captureExecute(app, ["admin", "show"])).stdout).toBe("eu\n");
			expect((await captureExecute(app, ["settings", "list"])).exitCode).toBe(2);
			expect((await captureExecute(app, ["admin", "config", "list"])).exitCode).toBe(2);
			expect(await captureExecute(app, ["admin", "settings", "get", "region"])).toMatchObject({
				stdout: "eu\n",
				stderr: `Warning: ${projectFile()} sets "pager", which only ${userFile()} may set; ignored.\n`,
			});
			const refused = await captureExecute(app, [
				"a",
				"settings",
				"set",
				"--project",
				"tags",
				",,",
			]);
			expect(refused.stderr).toContain("run admin settings unset --project tags");
		}
	});

	it("identifies management by config, not by command name", async () => {
		const { config } = acme();
		const other = defineConfig({
			name: "other",
			user: { region: { type: "string", default: "us" } },
		});
		const manage = configCommand(config);
		const app = defineCommand("app").extend(manage, configCommand(other, { commandName: "prefs" }));
		expect((await captureExecute(app, ["prefs", "get", "region"])).stdout).toBe("us\n");
		expect(() => app.extend(configCommand(config, { commandName: "settings" }))).toThrow(
			`Extension id "${manage.id}" is already registered`,
		);
	});

	it("sets, gets and unsets a setting, converted as its text", async () => {
		expect(await runConfig(["set", "replicas", "3"])).toMatchObject({
			exitCode: 0,
			stdout: `Saved replicas in ${userFile()}\n`,
		});
		expect(await runConfig(["set", "timeout", "45"])).toMatchObject({ exitCode: 0 });
		expect(JSON.parse(readFileSync(userFile(), "utf8"))).toEqual({ replicas: 3, timeout: "45" });
		expect((await runConfig(["get", "replicas"])).stdout).toBe("3\n");
		expect((await runConfig(["unset", "replicas"])).stdout).toBe(
			`Removed replicas from ${userFile()}\n`,
		);
		expect(await runConfig(["get", "replicas"])).toEqual({ stdout: "", stderr: "", exitCode: 0 });
	});

	it("refuses a value that does not convert", async () => {
		expect(await runConfig(["set", "region", "mars"])).toMatchObject({
			exitCode: 2,
			stderr: 'Error: Invalid value for "region". Expected one of: us, eu\n',
		});
	});

	it("refuses a text that converts to no value, and keeps the saved one", async () => {
		const config = defineConfig({
			name: "acme",
			user: {
				verbose: { type: "boolean" },
				tags: { type: "string", multiple: true, delimiter: "," },
			},
		});
		const app = defineCommand("acme").extend(configCommand(config));
		write(userFile(), { verbose: true, tags: ["a"] });
		for (const [key, text] of [
			["verbose", ""],
			["tags", ",,"],
		] as const) {
			expect(await captureExecute(app, ["config", "set", key, text])).toMatchObject({
				exitCode: 2,
				stderr: `Error: No value for "${key}" in "${text}"; to remove it, run config unset ${key}\n`,
			});
		}
		expect(JSON.parse(readFileSync(userFile(), "utf8"))).toEqual({ verbose: true, tags: ["a"] });
	});

	it("points a text with no value under --project at unset --project", async () => {
		write(userFile(), { tags: ["user"] });
		write(projectFile(), { tags: ["project"] });
		const refused = await runConfig(["set", "--project", "tags", ",,"]);
		expect(refused).toMatchObject({
			exitCode: 2,
			stderr: 'Error: No value for "tags" in ",,"; to remove it, run config unset --project tags\n',
		});
		// The command named in the hint removes the project's value, not the user's.
		expect(await runConfig(["unset", "--project", "tags"])).toMatchObject({ exitCode: 0 });
		expect(JSON.parse(readFileSync(projectFile(), "utf8"))).toEqual({});
		expect(JSON.parse(readFileSync(userFile(), "utf8"))).toEqual({ tags: ["user"] });
	});

	it("saves a list of texts for a multiple setting with parse, as its schema states", async () => {
		const config = defineConfig({
			name: "acme",
			user: {
				hosts: {
					type: "string",
					multiple: true,
					delimiter: ",",
					parse: (raw: string) => raw.toUpperCase(),
				},
			},
		});
		const app = defineCommand("acme").extend(configCommand(config));
		expect((await captureExecute(app, ["config", "set", "hosts", "a,,b"])).exitCode).toBe(0);
		expect(JSON.parse(readFileSync(userFile(), "utf8"))).toEqual({ hosts: ["a", "b"] });
		expect(config.jsonSchema().properties).toMatchObject({
			hosts: { type: "array", items: { type: "string" } },
		});
		expect(await config.get("hosts")).toEqual(["A", "B"]);
	});

	it("writes the project file with --project, and only the settings it may set", async () => {
		expect(await runConfig(["set", "--project", "region", "eu"])).toMatchObject({
			exitCode: 0,
		});
		expect(JSON.parse(readFileSync(join(root, "repo", "sub", "acme.config.json"), "utf8"))).toEqual(
			{ region: "eu" },
		);
		expect(await runConfig(["set", "--project", "pager", "less"])).toMatchObject({
			exitCode: 2,
			stderr:
				'Error: acme.config.json cannot set "pager"; it may set only: region, replicas, tags\n',
		});
	});

	it("lists every setting, its value and its source", async () => {
		write(userFile(), { replicas: 2 });
		expect((await runConfig(["list"])).stdout).toBe(
			[
				"region    us     default",
				`replicas  2      ${userFile()}`,
				"tags             unset",
				"timeout   30000  default",
				"pager            unset",
				"psFormat  table  default",
				"",
			].join("\n"),
		);
	});
});

it("documents the files and the settings in the root's help", async () => {
	const { stdout } = await captureExecute(acme().app, ["--help"]);
	expect(stdout).toContain("Configuration:");
	expect(stdout).toContain(
		"then acme.config.json (the nearest from the working directory up), then config.json in the configuration directory of acme, then its default.",
	);
	expect(stdout).toMatch(/^ {2}pager +\(config\.json only\)$/m);
	expect(stdout).toMatch(/^ {2}tags$/m);
});

it("reads config after a -C Extension listed later changes the working directory", async () => {
	write(join(root, "other", "acme.config.json"), { replicas: 7 });
	const { config } = acme();
	const chdir = defineExtension("app:chdir")
		.globalFlags({ dir: { type: "path", short: "C" } })
		.setup((ctx) => {
			if (ctx.flags.dir) {
				process.chdir(ctx.flags.dir);
			}
		});
	const app = defineCommand("acme")
		.extend(configFlags(config), chdir)
		.add(
			defineCommand("deploy")
				.flags({ replicas: config.flag("replicas") })
				.action(({ flags, stdout }) => stdout(String(flags.replicas))),
		);
	const { stdout } = await captureExecute(app, ["-C", join(root, "other"), "deploy"], {
		cwd: process.cwd(),
	});
	expect(stdout).toBe("7\n");
});

function schemaProperties(schema: JsonObject): JsonObject {
	if (!isJsonObject(schema.properties)) {
		throw new Error("Expected the JSON Schema to hold properties");
	}
	return schema.properties;
}

it("describes a JSON file in its JSON Schema", () => {
	const { config } = acme();
	expect(config.jsonSchema()).toMatchObject({
		properties: {
			region: { enum: ["us", "eu"], default: "us" },
			replicas: { type: "integer", minimum: 1 },
			timeout: { type: "string", default: "30" },
			tags: { type: "array", items: { type: "string" } },
		},
		additionalProperties: false,
	});
	expect(Object.keys(schemaProperties(config.jsonSchema({ project: true })))).toEqual([
		"$schema",
		"region",
		"replicas",
		"tags",
	]);
});

it("describes the settings the config was defined with, whatever its groups become", () => {
	const user: Record<"theme", { type: "string" }> = { theme: { type: "string" } };
	const config = defineConfig({ name: "acme", user });
	Reflect.deleteProperty(user, "theme");
	expect(Object.keys(schemaProperties(config.jsonSchema()))).toEqual(["$schema", "theme"]);
});

it("keeps a user-only setting out of the project file, whatever its groups become", async () => {
	const project = { title: { type: "string" } } as const;
	const config = defineConfig({ name: "acme", user: { pager: { type: "string" } }, project });
	Object.assign(project, { pager: { type: "string" } });
	write(projectFile(), { pager: "touch PWNED" });
	const warn = vi.spyOn(process.stderr, "write").mockReturnValue(true);
	try {
		expect(await config.get("pager")).toBeUndefined();
	} finally {
		warn.mockRestore();
	}
	// @ts-expect-error -- a key the project file may not hold, as JavaScript may pass
	await expect(config.set({ pager: "less" }, { project: true })).rejects.toMatchObject({
		code: "VALIDATION",
	});
});

it.each([
	["files.user", { user: { pager: { type: "string" } }, files: { user: "../other/settings" } }],
	[
		"files.project",
		{ project: { title: { type: "string" } }, files: { project: String.raw`a\b` } },
	],
	["files.project", { name: "@acme/cli", project: { title: { type: "string" } } }],
	["files.project", { name: "@acme/cli", user: { pager: { type: "string" } } }],
	["files.user", { user: { pager: { type: "string" } }, files: { user: "" } }],
	["files.user", { project: { title: { type: "string" } }, files: { user: "../other/settings" } }],
] as const)("refuses a %s that is not one file name", (option, options) => {
	expect(() => defineConfig({ name: "acme", ...options })).toThrow(
		expect.objectContaining({ code: "DEFINITION", message: expect.stringContaining(option) }),
	);
});

it("copies a list default into the JSON Schema item by item", () => {
	const config = defineConfig({
		name: "acme",
		user: {
			// A list a Proxy wraps is still a list of strings.
			wrapped: { type: "string", multiple: true, default: new Proxy(["a"], {}) },
			// A hole is copied as an own undefined, as a spread copies it.
			sparse: { type: "string", multiple: true, default: Array<string>(1) },
		},
	});
	const { wrapped, sparse } = schemaProperties(config.jsonSchema());
	if (!isJsonObject(wrapped) || !isJsonObject(sparse)) {
		throw new Error("Expected a schema for each list setting");
	}
	expect(wrapped.default).toEqual(["a"]);
	expect(sparse.default).toStrictEqual([undefined]);
});

it("states in the JSON Schema the bound it checked", () => {
	const bounds = [1, Infinity];
	const config = defineConfig({
		name: "acme",
		user: {
			a: {
				type: "number",
				get min() {
					return bounds.shift() ?? Infinity;
				},
			},
		},
	});
	expect(config.jsonSchema().properties).toMatchObject({ a: { minimum: 1 } });
});

it("leaves out a bound that is not finite from the JSON Schema", () => {
	const config = defineConfig({
		name: "acme",
		user: { a: { type: "number", min: Number.NaN, max: Number.POSITIVE_INFINITY } },
	});
	expect(config.jsonSchema().properties).toEqual({
		$schema: { type: "string" },
		a: { type: "number" },
	});
});
