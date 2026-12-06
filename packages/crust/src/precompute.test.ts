import { spawnSync } from "node:child_process";
import {
	closeSync,
	existsSync,
	mkdirSync,
	mkdtempSync,
	openSync,
	readFileSync,
	rmSync,
	symlinkSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { which } from "@crustjs/utils/process";
import { afterAll, describe, expect, it } from "vite-plus/test";

import { build } from "./build.ts";
import { resolveBunBuildRunner } from "./compilers.ts";
import { resolveTerminalModule } from "./precompute.ts";
import { BUN_TARGETS, NODE_TARGETS, hostTarget } from "./targets.ts";
import type { BunTarget } from "./targets.ts";

const packageDir = (name: string) => {
	let dir = dirname(fileURLToPath(import.meta.resolve(name)));
	while (!existsSync(join(dir, "package.json"))) {
		dir = dirname(dir);
	}
	return dir;
};
const node = which("node");

/**
 * An entry whose `greet` flag default, shown by `greet --help`, is `greeting` (source). It sets
 * `globalThis.appRan` first, so a preload can tell whether any of the app ran.
 */
const entry = (greeting: string, extensions = 'help(), version("1.2.3")') =>
	`globalThis.appRan = true;\n` +
	`import { Crust, defineCommand } from "@crustjs/core";\n` +
	`import { help, version } from "@crustjs/extensions";\n` +
	`const greet = defineCommand("greet", { description: "Greet" }, (c) => c.flags({ name: { type: "string", default: ${greeting}, description: "Name" } }).action(({ flags, stdout }) => stdout(flags.name)));\n` +
	`await new Crust("pre", { description: "Precompute test" }).extend(${extensions}).add(greet).execute();\n`;

const ARGVS = [["--help"], ["--version"], ["greet", "--help"]];

describe.skipIf(node === null || process.platform === "win32")("precomputed output", () => {
	const tmpDir = mkdtempSync(join(tmpdir(), "crust-precompute-"));
	const bin = join(tmpDir, ".crust", "root", "bin");
	const sidecar = join(bin, "pre.precomputed.json");
	const host = hostTarget(BUN_TARGETS);
	const executable =
		host && join(tmpDir, ".crust", BUN_TARGETS.info[host].alias, "bin", `pre-${host}`);
	const buildProject = async (
		source: string,
		crust: Record<string, unknown> = {},
		options: {
			validate?: boolean | undefined;
			files?: Record<string, string> | undefined;
			/** More package.json fields. */
			pkg?: Record<string, unknown> | undefined;
		} = {},
	) => {
		rmSync(tmpDir, { recursive: true, force: true });
		mkdirSync(join(tmpDir, "src"), { recursive: true });
		mkdirSync(join(tmpDir, "node_modules", "@crustjs"), { recursive: true });
		for (const name of ["@crustjs/core", "@crustjs/extensions"]) {
			symlinkSync(packageDir(name), join(tmpDir, "node_modules", name), "dir");
		}
		writeFileSync(
			join(tmpDir, "package.json"),
			JSON.stringify({
				name: "pre",
				version: "0.1.0",
				...options.pkg,
				crust: { runtime: "node", artifact: "package", ...crust },
			}),
		);
		writeFileSync(join(tmpDir, "src", "cli.ts"), source);
		for (const [file, content] of Object.entries(options.files ?? {})) {
			mkdirSync(dirname(join(tmpDir, file)), { recursive: true });
			writeFileSync(join(tmpDir, file), content);
		}
		const logged: Array<string> = [];
		await build({
			cwd: tmpDir,
			typecheck: false,
			validate: options.validate,
			onLog: (line) => logged.push(line),
		});
		return logged.flatMap((line) => (line.includes("Precomputed:") ? [line.trim()] : []));
	};
	const spawn = (command: string, args: Array<string>, env: NodeJS.ProcessEnv = {}) => {
		const { stdout, stderr, status } = spawnSync(command, args, {
			encoding: "utf8",
			env: {
				PATH: process.env.PATH,
				NODE_DISABLE_COMPILE_CACHE: process.env.NODE_DISABLE_COMPILE_CACHE,
				...env,
			},
			stdio: ["ignore", "pipe", "pipe"],
			timeout: 10_000,
		});
		return { stdout, stderr, status };
	};
	const run = (args: Array<string>, env: NodeJS.ProcessEnv = {}) =>
		spawn(node!, [join(bin, "pre.js"), ...args], env);

	afterAll(() => rmSync(tmpDir, { recursive: true, force: true }));

	it("ships help and version beside the bundle, printed as the app prints them", async () => {
		expect(await buildProject(entry('"anon"'))).toEqual([
			"Precomputed: 3 output(s) of --help and --version for pre",
		]);
		const outputs = JSON.parse(readFileSync(sidecar, "utf8"));
		expect(Object.keys(outputs)).toEqual(["--help", "--version", "greet\0--help"]);
		for (const argv of ARGVS) {
			const fast = run(argv);
			// FORCE_COLOR=0 skips the precomputed output and colours nothing: the app's own answer.
			expect(fast).toEqual(run(argv, { FORCE_COLOR: "0" }));
			expect(fast.stdout).toBe(outputs[argv.join("\0")]);
		}
		expect(run(["greet"]).stdout).toBe("anon\n");
		// The code cache launcher runs the check before it reads the bundle beside it.
		const script = join(bin, "_pre.js");
		const code = readFileSync(script);
		rmSync(script);
		expect(run(["--help"])).toEqual({ stdout: outputs["--help"], stderr: "", status: 0 });
		expect(run(["greet"]).status).not.toBe(0);
		writeFileSync(script, code);
		// A doctored sidecar proves the check printed it, not the app; other argvs still reach the app.
		writeFileSync(sidecar, JSON.stringify({ ...outputs, "--version": "sidecar\n" }));
		expect(run(["--version"])).toEqual({ stdout: "sidecar\n", stderr: "", status: 0 });
		expect(run(["-h"]).stdout).toBe(outputs["--help"]);
		expect(run(["--version", "--help"]).stdout).not.toBe("sidecar\n");
		rmSync(sidecar);
		expect(run(["--version"])).toEqual(run(["--version"], { FORCE_COLOR: "0" }));
		expect(run(["--version"]).stdout).toBe("pre v1.2.3\n");
	}, 60_000);

	it("prints precomputed output only when stdin is the null device, as in the build", async () => {
		// Help that reads its default from stdin, as a CLI reading configuration would, and says
		// whether the passes gave it the null device.
		const source = `import { fstatSync, readFileSync, statSync } from "node:fs";\n${entry('readFileSync(0, "utf8").trim() || (fstatSync(0).rdev === statSync("/dev/null").rdev ? "anon" : "not-null")')}`;
		expect(await buildProject(source)).toEqual([
			"Precomputed: 3 output(s) of --help and --version for pre",
		]);
		const outputs = JSON.parse(readFileSync(sidecar, "utf8"));
		expect(outputs["greet\0--help"]).toContain("anon");
		writeFileSync(sidecar, JSON.stringify({ ...outputs, "greet\0--help": "sidecar\n" }));
		const help = (stdin: "ignore" | "pipe" | number, input?: string) =>
			spawnSync(node!, [join(bin, "pre.js"), "greet", "--help"], {
				encoding: "utf8",
				env: { PATH: process.env.PATH },
				stdio: [stdin, "pipe", "pipe"],
				input,
				timeout: 10_000,
			}).stdout;
		expect(help("ignore")).toBe("sidecar\n");
		expect(help("pipe", "piped")).toContain("piped");
		const config = join(tmpDir, "config.txt");
		writeFileSync(config, "from-file");
		const fd = openSync(config, "r");
		try {
			expect(help(fd)).toContain("from-file");
		} finally {
			closeSync(fd);
		}
	}, 60_000);

	it.for([{ codeCache: true }, { codeCache: false }])(
		"keeps the check of a Node package with sideEffects false (codeCache $codeCache)",
		{ timeout: 60_000 },
		async ({ codeCache }) => {
			expect(
				await buildProject(entry('"anon"'), { codeCache }, { pkg: { sideEffects: false } }),
			).toEqual(["Precomputed: 3 output(s) of --help and --version for pre"]);
			const outputs = JSON.parse(readFileSync(sidecar, "utf8"));
			writeFileSync(sidecar, JSON.stringify({ ...outputs, "--version": "sidecar\n" }));
			expect(run(["--version"])).toEqual({ stdout: "sidecar\n", stderr: "", status: 0 });
			expect(run(["greet"]).stdout).toBe("anon\n");
		},
	);

	it("finds the check's terminal module past a bunfig.toml preload that prints", async () => {
		await buildProject(entry('"anon"'));
		const runner = resolveBunBuildRunner();
		const cli = join(tmpDir, "src", "cli.ts");
		const terminal = await resolveTerminalModule(cli, runner);
		expect(terminal).toMatch(/terminal/);
		writeFileSync(join(tmpDir, "bunfig.toml"), 'preload = ["./init.ts"]\n');
		writeFileSync(
			join(tmpDir, "init.ts"),
			'console.log("init");\nprocess.on("exit", () => console.log("exit"));\n',
		);
		// Bun reads bunfig.toml from its working directory: the project's, under `crust build`.
		const cwd = process.cwd();
		process.chdir(tmpDir);
		try {
			expect(await resolveTerminalModule(cli, runner)).toBe(terminal);
		} finally {
			process.chdir(cwd);
		}
	}, 60_000);

	it("prints precomputed output only when the bundle is the program, not imported by one", async () => {
		expect(await buildProject(entry('"anon"'))).toEqual([
			"Precomputed: 3 output(s) of --help and --version for pre",
		]);
		const outputs = JSON.parse(readFileSync(sidecar, "utf8"));
		writeFileSync(sidecar, JSON.stringify({ ...outputs, "--version": "sidecar\n" }));
		// A package manager's bin link reaches the bundle through a symlink.
		const link = join(tmpDir, "node_modules", ".bin", "pre");
		mkdirSync(dirname(link), { recursive: true });
		symlinkSync(join(bin, "pre.js"), link);
		expect(spawn(node!, [link, "--version"]).stdout).toBe("sidecar\n");
		const parent = join(tmpDir, "parent.mjs");
		writeFileSync(
			parent,
			`await import(${JSON.stringify(join(bin, "pre.js"))});\nconsole.log("parent continued");\n`,
		);
		expect(spawn(node!, [parent, "--version"])).toEqual({
			stdout: "pre v1.2.3\nparent continued\n",
			stderr: "",
			status: 0,
		});
	}, 60_000);

	const nodeHost = hostTarget(NODE_TARGETS);
	const binaries = [
		{
			form: "a Bun binary",
			crust: { runtime: "bun", artifact: "binary" },
			path: executable,
			preload: (marker: string) => ({ BUN_OPTIONS: `--preload ${marker}` }),
		},
		{
			form: "a Node single executable",
			crust: { runtime: "node", artifact: "binary" },
			path:
				nodeHost &&
				join(
					tmpDir,
					".crust",
					NODE_TARGETS.info[nodeHost].alias,
					"bin",
					`pre-${NODE_TARGETS.info[nodeHost].alias}`,
				),
			// A single executable ignores --import.
			preload: (marker: string) => ({ NODE_OPTIONS: `--require ${marker}` }),
		},
	];
	it.for(binaries)(
		"embeds help and version in $form, printed without running the app",
		{ timeout: 120_000 },
		async ({ crust, path, preload }, context) => {
			context.skip(path === null, "no host target");
			// `"sideEffects": false` must not let Bun drop the check, which is imported for its effects.
			expect(await buildProject(entry('"anon"'), crust, { pkg: { sideEffects: false } })).toEqual([
				"Precomputed: 3 output(s) of --help and --version for pre",
			]);
			const marker = join(tmpDir, "marker.cjs");
			const ranFile = join(tmpDir, "ran");
			writeFileSync(
				marker,
				`process.on("exit", () => require("node:fs").writeFileSync(${JSON.stringify(ranFile)}, String(globalThis.appRan === true)));\n`,
			);
			const ran = (args: Array<string>, env: NodeJS.ProcessEnv = {}) => {
				const result = spawn(path!, args, { ...preload(marker), ...env });
				return { ...result, ran: readFileSync(ranFile, "utf8") };
			};
			for (const argv of ARGVS) {
				const fast = ran(argv);
				const app = ran(argv, { FORCE_COLOR: "0" });
				expect(fast.ran).toBe("false");
				expect(app.ran).toBe("true");
				expect({ ...fast, ran: "" }).toEqual({ ...app, ran: "" });
			}
			expect(ran(["-h"]).ran).toBe("true");
			expect(ran(["greet"])).toMatchObject({ stdout: "anon\n", ran: "true" });
		},
	);

	// With Bun's code splitting, shared.ts, which the entry and an import()ed module both use, ran in
	// a chunk before the check, so its line printed before the precomputed text, which repeats it.
	it.skipIf(executable === null)(
		"prints a module the entry shares with an import()ed one once for a piped --version of a Bun binary",
		async () => {
			const source =
				'import { value } from "./shared.ts";\n' +
				'if (process.argv[2] === "later") console.log((await import("./lazy.ts")).value);\n' +
				entry("value");
			expect(
				await buildProject(
					source,
					{ runtime: "bun", artifact: "binary" },
					{
						files: {
							"src/shared.ts": 'console.log("BANNER");\nexport const value = "ready";\n',
							"src/lazy.ts": 'export { value } from "./shared.ts";\n',
						},
					},
				),
			).toEqual(["Precomputed: 3 output(s) of --help and --version for pre"]);
			const app = spawn(executable!, ["--version"], { FORCE_COLOR: "0" });
			expect(app).toEqual({ stdout: "BANNER\npre v1.2.3\n", stderr: "", status: 0 });
			expect(spawn(executable!, ["--version"])).toEqual(app);
		},
		120_000,
	);

	it.each([
		{
			reason: "crust.precompute is false",
			source: entry('"anon"'),
			crust: { precompute: false },
		},
		{
			reason: "--no-validate skips the Command Snapshot",
			source: entry('"anon"'),
			validate: false,
		},
		{
			reason: "it reads PRE_NAME from the environment",
			source: entry('process.env.PRE_NAME ?? "anon"'),
		},
		// Crust's colour detection reads these only on a terminal or with FORCE_COLOR; the app's own reads count.
		...["TERM", "NO_COLOR", "COLORTERM"].map((name) => ({
			reason: `it reads ${name} from the environment`,
			source: entry(`process.env.${name} === "dumb" ? "plain" : "rich"`),
		})),
		// Read in an exit listener the app adds after the recorder's, then in beforeExit, which comes first.
		...["exit", "beforeExit"].map((event) => ({
			reason: "it reads CUSTOM_FOOTER from the environment",
			source: `process.on("${event}", () => process.getBuiltinModule("node:fs").writeSync(1, process.env.CUSTOM_FOOTER ?? "default"));\n${entry('"anon"')}`,
		})),
		{
			reason: "`greet --help` prints differently in another directory, environment or platform",
			source: entry('process.platform === "darwin" ? "mac" : "other"'),
		},
		{
			reason: "`greet --help` prints differently in another directory, environment or platform",
			source: entry("process.cwd()"),
		},
		// A pass that ends before its exit event, as one killed by a signal, says so.
		{
			reason: "`--help` did not finish: it ended (SIGKILL) before its exit event",
			source: `if (process.argv.includes("--help")) process.kill(process.pid, "SIGKILL");\n${entry('"anon"')}`,
		},
		{
			reason: "no --help or --version exits 0 with only standard output",
			source: entry('"anon"', ""),
		},
		{
			reason: "a crust.bunPlugins onLoad hook replaced the entry",
			source: entry('"anon"'),
			// The plain bundle: a code cache launcher imports the check itself, past project plugins.
			crust: { bunPlugins: ["./entry-plugin.ts"], codeCache: false },
			files: {
				"entry-plugin.ts":
					'export default { name: "entry", setup(build) { build.onLoad({ filter: /cli\\.ts$/ }, async ({ path }) => ({ contents: await Bun.file(path).text(), loader: "ts" })); } };\n',
			},
		},
	])(
		"stages no check and no outputs when off: $reason",
		async ({ reason, source, crust, validate, files }) => {
			expect(await buildProject(source, crust, { validate, files })).toEqual([
				`Precomputed: off for pre: ${reason}`,
			]);
			expect(existsSync(sidecar)).toBe(false);
			expect(readFileSync(join(bin, "pre.js"), "utf8")).not.toContain("precomputed");
		},
		60_000,
	);

	it("stays on for a read that never runs: a finally after process.exit() in a listener", async () => {
		// Neither Node nor Bun returns from process.exit(), so neither the passes nor a run read it.
		expect(
			await buildProject(
				`process.on("beforeExit", () => { try { process.exit(); } finally { process.getBuiltinModule("node:fs").writeSync(1, process.env.CUSTOM_FOOTER ?? "default"); } });\n${entry('"anon"')}`,
			),
		).toEqual(["Precomputed: 3 output(s) of --help and --version for pre"]);
		for (const argv of ARGVS) {
			expect(run(argv, { CUSTOM_FOOTER: "custom" })).toEqual(
				run(argv, { CUSTOM_FOOTER: "custom", FORCE_COLOR: "0" }),
			);
		}
	}, 60_000);

	it("stays off with crust.external", async () => {
		// Its imports, here a package that prints a banner, run before the check would print.
		expect(
			await buildProject(
				`import "banner";\n${entry('"anon"')}`,
				{ external: ["banner"] },
				{
					pkg: { dependencies: { banner: "1.0.0" } },
					files: {
						"node_modules/banner/package.json": '{ "name": "banner", "version": "1.0.0" }',
						"node_modules/banner/index.js": 'process.stdout.write("BANNER\\n");\n',
					},
				},
			),
		).toEqual([
			"Precomputed: off for pre: with crust.external, the bundle's imports of external packages run before the check",
		]);
		expect(existsSync(sidecar)).toBe(false);
		expect(run(["--version"]).stdout).toBe("BANNER\npre v1.2.3\n");
	}, 60_000);

	it("starts an app that cannot be precomputed only for root --help and --version", async () => {
		const starts = join(tmpdir(), `crust-precompute-starts-${process.pid}`);
		rmSync(starts, { force: true });
		// The bundle defines the build marker, so only starts of the built CLI append a line.
		const source =
			`import { appendFileSync } from "node:fs";\n` +
			`if (process.env.CRUST_INTERNAL_BUILD === "1") appendFileSync(${JSON.stringify(starts)}, process.argv.slice(2).join(" ") + "\\n");\n` +
			// Read at the top level, so root --help reads it too, not only greet's (deferred) definition.
			`const preName = process.env.PRE_NAME ?? "anon";\n` +
			entry("preName");
		try {
			expect(await buildProject(source)).toEqual([
				"Precomputed: off for pre: it reads PRE_NAME from the environment",
			]);
			expect(readFileSync(starts, "utf8").trim().split("\n").toSorted()).toEqual([
				"--help",
				"--help",
				"--version",
				"--version",
			]);
		} finally {
			rmSync(starts, { force: true });
		}
	}, 60_000);

	it.skipIf(executable === null)(
		"embeds output only in the Bun binary for the build machine's own target",
		async () => {
			const foreign = process.platform === "darwin" ? "bun-linux-x64" : "bun-darwin-arm64";
			// The same platform and architecture with the other C library, on Linux.
			const otherLibc = BUN_TARGETS.targets.find(
				(target) =>
					target !== host &&
					BUN_TARGETS.info[target].os === "linux" &&
					BUN_TARGETS.info[target].os === process.platform &&
					BUN_TARGETS.info[target].cpu === process.arch,
			);
			const others: Array<BunTarget> = otherLibc === undefined ? [foreign] : [foreign, otherLibc];
			// Bun builds the target's `process.platform` into the executable, out of the passes' reach,
			// and a binary for the other C library can tell it runs there.
			const source = entry(
				'process.platform === "darwin" ? "mac" : process.report?.getReport().header.glibcVersionRuntime ? "glibc" : "other"',
			);
			expect(
				await buildProject(source, {
					runtime: "bun",
					artifact: "binary",
					targets: [host, ...others],
				}),
			).toEqual([
				"Precomputed: 3 output(s) of --help and --version for pre",
				...others.map(
					(target) =>
						`Precomputed: off for pre: the text is rendered by a binary for the build machine's own target, not a ${BUN_TARGETS.info[target].alias} one`,
				),
			]);
			expect(readFileSync(executable!).includes("pre.outputs")).toBe(true);
			for (const target of others) {
				const { alias } = BUN_TARGETS.info[target];
				expect(
					readFileSync(join(tmpDir, ".crust", alias, "bin", `pre-${target}`)).includes(
						"pre.outputs",
					),
				).toBe(false);
			}
		},
		180_000,
	);

	it.for([
		{ form: "a Node package", crust: {}, name: "process.argv[1]", skip: false },
		...["process.argv[1]", "process.execPath"].map((name) => ({
			form: "a Bun binary",
			crust: { runtime: "bun", artifact: "binary" },
			name,
			skip: executable === null,
		})),
		{
			form: "a Node single executable",
			crust: { runtime: "node", artifact: "binary" },
			name: "process.execPath",
			skip: nodeHost === null,
		},
	])(
		"keeps help that names the running file ($name) off in $form",
		{ timeout: 120_000 },
		async ({ crust, name, skip }, context) => {
			context.skip(skip, "no host target");
			// The shipped file is named differently from the passes' (`pre-<target>`, a bin link `pre`).
			const source = `import { basename } from "node:path";\n${entry(`basename(${name})`)}`;
			expect(await buildProject(source, crust)).toEqual([
				"Precomputed: off for pre: `greet --help` prints differently in another directory, environment or platform",
			]);
		},
	);

	it.skipIf(nodeHost === null)(
		"keeps help that reads process.platform off in a Node single executable",
		async () => {
			// Its bundle is not compiled for a target, so the pass's reported platform reaches the read.
			expect(
				await buildProject(entry('process.platform === "darwin" ? "mac" : "other"'), {
					runtime: "node",
					artifact: "binary",
				}),
			).toEqual([
				"Precomputed: off for pre: `greet --help` prints differently in another directory, environment or platform",
			]);
		},
		120_000,
	);

	it.skipIf(executable === null || process.arch === "arm64")(
		"keeps the compiler's BUN_BE_BUN out of a Bun binary's passes",
		async () => {
			// A packaged Crust compiles as bun with BUN_BE_BUN=1 (x64 hosts only: it compiles the
			// host target through its -baseline alias); the app must not run as bun in the passes.
			process.env.BUN_BE_BUN = "1";
			try {
				expect(await buildProject(entry('"anon"'), { runtime: "bun", artifact: "binary" })).toEqual(
					["Precomputed: 3 output(s) of --help and --version for pre"],
				);
			} finally {
				delete process.env.BUN_BE_BUN;
			}
			expect(spawn(executable!, ["--version"]).stdout).toBe("pre v1.2.3\n");
		},
		120_000,
	);

	it.skipIf(executable === null)(
		"embeds no check in a Bun binary when off",
		async () => {
			expect(
				await buildProject(entry('process.env.PRE_NAME ?? "anon"'), {
					runtime: "bun",
					artifact: "binary",
				}),
			).toEqual(["Precomputed: off for pre: it reads PRE_NAME from the environment"]);
			expect(readFileSync(executable!).includes("pre.outputs")).toBe(false);
		},
		120_000,
	);
});
