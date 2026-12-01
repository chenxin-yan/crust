import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import { which } from "@crustjs/utils/process";
import { afterAll, afterEach, describe, expect, it } from "vite-plus/test";

import { build } from "../src/index.ts";
import { reapBoundedProcesses, runBoundedProcess } from "./bounded-process.ts";

afterEach(reapBoundedProcesses);

// `crust build` leaves out the Core features an entry never names. Built and run for real:
// the scan, the defines it passes, and what Core does with them only meet in a built CLI.
describe.skipIf(!which("bun"))("features left out of a Node runtime package", () => {
	const root = mkdtempSync(join(tmpdir(), "crust-prune-"));
	const coreDir = resolve(import.meta.dirname, "../../core");
	let projects = 0;

	afterAll(async () => {
		await reapBoundedProcesses();
		rmSync(root, { recursive: true, force: true });
	});

	/** Build `source` as the CLI `tool`, then run it with `argv`. */
	const buildAndRun = async (source: string, argv: Array<string>, crust: object = {}) => {
		const project = join(root, `project-${projects++}`);
		// Core by its package name, as an application imports it: the scan leaves it out by that name.
		mkdirSync(join(project, "node_modules", "@crustjs"), { recursive: true });
		symlinkSync(coreDir, join(project, "node_modules", "@crustjs", "core"), "dir");
		writeFileSync(
			join(project, "package.json"),
			JSON.stringify({
				name: "tool",
				version: "1.0.0",
				type: "module",
				bin: { tool: "cli.ts" },
				crust: { runtime: "node", artifact: "package", ...crust },
			}),
		);
		writeFileSync(join(project, "cli.ts"), source);
		const log: Array<string> = [];
		await build({
			cwd: project,
			typecheck: false,
			validate: false,
			onLog: (line) => log.push(line),
		});
		const ran = await runBoundedProcess(
			process.execPath,
			[join(project, ".crust", "root", "bin", "tool.js"), ...argv],
			{ cwd: project, timeout: 20_000 },
		);
		return {
			features: log.find((line) => line.includes("Features:"))?.replace(/^.*Features:\S*\s/, ""),
			stdout: ran.stdout,
			stderr: ran.stderr,
			exitCode: ran.exitCode,
		};
	};

	const app = `import { Crust, defineExtension } from "@crustjs/core";
const app = new Crust("tool")
	.flags({ color: { type: "string" } })
	.action(({ flags, stdout }) => stdout(\`color=\${flags.color}\`));
`;

	it("leaves all three out of a CLI that only executes argv, which still runs", async () => {
		expect(await buildAndRun(`${app}await app.execute();`, ["--color", "red"])).toEqual({
			features: "structured input, Contexts, stdin left out (no use found)",
			stdout: "color=red\n",
			stderr: "",
			exitCode: 0,
		});
	}, 60_000);

	it("keeps structured input for a defaults hook taken off its Extension by destructuring", async () => {
		const ran = await buildAndRun(
			`${app}const { defaults } = defineExtension("fallback");
await app.extend(defaults(() => ({ flags: { color: "blue" } }))).execute();`,
			[],
		);
		expect(ran.features).toContain('structured input kept (cli.ts uses "defaults")');
		expect(ran).toMatchObject({ stdout: "color=blue\n", stderr: "", exitCode: 0 });
	}, 60_000);

	it("fails with the way to rebuild when a call reaches a feature by a computed name", async () => {
		const source = `${app}const method = ["r", "un"].join("");
const outcome = await app[method]([], { flags: { color: "green" } });
console.log(outcome.status);`;
		const pruned = await buildAndRun(source, []);
		expect(pruned.features).toBe("structured input, Contexts, stdin left out (no use found)");
		expect(pruned.exitCode).not.toBe(0);
		expect(pruned.stderr).toContain(
			'crust build left structured input out of this CLI, but a call reached it: set "crust": { "prune": false } in package.json and rebuild.',
		);

		expect(await buildAndRun(source, [], { prune: false })).toEqual({
			features: "all kept (crust.prune is false)",
			stdout: "completed\n",
			stderr: "",
			exitCode: 0,
		});
	}, 90_000);
});
