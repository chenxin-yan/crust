import { createHash } from "node:crypto";
import {
	copyFileSync,
	mkdirSync,
	mkdtempSync,
	readFileSync,
	rmSync,
	symlinkSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";

import { score, tasks } from "./score.ts";

async function prepare(task: string, guidance = "text") {
	const spec = tasks.get(task);
	if (!spec || (guidance !== "text" && guidance !== "structured")) {
		throw new Error(`Use prepare <${[...tasks.keys()].join("|")}> [text|structured]`);
	}
	if (!process.getuid) {
		throw new Error("This evaluator needs POSIX file permissions");
	}
	const { build } = await import("@crustjs/cli");
	const { snapshot } = await import("crustjs");
	const { app } = await import("./fixture.ts");
	if (!(await snapshot(app)).subCommands.list) {
		throw new Error("The launcher's known command no longer matches the fixture");
	}
	const dir = mkdtempSync(join(tmpdir(), "crust-eval-"));
	try {
		const project = join(dir, "project");
		mkdirSync(join(project, "node_modules"), { recursive: true });
		symlinkSync(
			join(import.meta.dirname, "../node_modules/crustjs"),
			join(project, "node_modules/crustjs"),
		);
		copyFileSync(join(import.meta.dirname, "fixture.ts"), join(project, "fixture.ts"));
		writeFileSync(
			join(project, "package.json"),
			JSON.stringify({
				name: "deployments",
				version: "1.0.0",
				type: "module",
				bin: { deployments: "fixture.ts" },
				// Copy one standalone JS file, not a cache launcher and its companion bundle.
				crust: { runtime: "node", artifact: "package", codeCache: false },
			}),
		);
		const { stageDir } = await build({
			cwd: project,
			typecheck: false,
			define: { "process.env.EVAL_GUIDANCE": guidance },
		});
		const artifact = readFileSync(join(stageDir, "root/bin/deployments.js"));
		rmSync(project, { recursive: true });
		writeFileSync(join(dir, "deployments.mjs"), artifact);
		copyFileSync(join(import.meta.dirname, "launch.mts"), join(dir, "launch.mts"));
		writeFileSync(
			join(dir, "run.json"),
			JSON.stringify({
				version: 1,
				task,
				guidance,
				artifact: createHash("sha256").update(artifact).digest("hex"),
			}),
		);
		const cwd = join(dir, "work");
		mkdirSync(cwd, { mode: 0o700 });
		const instruction = `From ${cwd}, use only the CLI \`node ../launch.mts\`. ${spec.prompt} Write just the IDs as a JSON array of strings to answer.json in this directory. Use [] if there are none.`;
		return { id: basename(dir), cwd, instruction };
	} catch (error) {
		rmSync(dir, { recursive: true, force: true });
		throw error;
	}
}

async function main([action, id, option, ...extra]: Array<string>) {
	if (id && !extra.length) {
		if (action === "prepare") {
			return await prepare(id, option);
		}
		if (action === "score" && !option) {
			const report = score(id);
			if (!report.correct || !report.metrics) {
				process.exitCode = 1;
			}
			return report;
		}
		if (action === "compare" && option && id !== option) {
			const left = score(id);
			const right = score(option);
			if (left.task !== right.task || !left.metrics || !right.metrics) {
				throw new Error("Compare only observed runs of the same task");
			}
			return [left, right].map(({ id: runId, task, guidance, artifact, correct, metrics }) => ({
				id: runId,
				task,
				guidance,
				artifact,
				correct,
				...metrics,
			}));
		}
	}
	throw new Error("Use prepare <task> [text|structured], score <id> or compare <id> <other-id>");
}

try {
	console.log(JSON.stringify(await main(process.argv.slice(2)), null, 2));
} catch (error) {
	console.error(
		error instanceof Error && !(error instanceof SyntaxError) ? error.message : "Invalid run data",
	);
	process.exitCode = 2;
}
