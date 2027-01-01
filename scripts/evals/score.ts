import {
	closeSync,
	constants,
	existsSync,
	fstatSync,
	lstatSync,
	openSync,
	readSync,
} from "node:fs";
import { constants as os, tmpdir } from "node:os";
import { join } from "node:path";

import { isJsonObject, isStringArray, parseJsonText } from "@crustjs/utils/json";

// The verifier never runs the fixture or derives the expected answer from its output.
export const tasks = new Map([
	[
		"partial-results",
		{ prompt: "Which inactive deployments belong to project Cedar?", ids: ["d-18", "d-73"] },
	],
	["no-results", { prompt: "Which inactive deployments belong to project Ash?", ids: [] }],
	[
		"error-recovery",
		{
			prompt:
				"Start by trying the old command `list --projet Birch`. Fix any error and find the active deployments for project Birch.",
			ids: ["d-29"],
		},
	],
]);

// Read at most one byte beyond the limit, even if the file grows during scoring.
function read(path: string, limit: number) {
	const fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
	try {
		if (!fstatSync(fd).isFile()) {
			throw new Error("Expected a regular file");
		}
		const buffer = Buffer.alloc(limit + 1);
		let length = 0;
		while (length <= limit) {
			const bytes = readSync(fd, buffer, length, buffer.length - length, null);
			if (!bytes) {
				return buffer.toString("utf8", 0, length);
			}
			length += bytes;
		}
		throw new Error("File exceeds limit");
	} finally {
		closeSync(fd);
	}
}

function correct(dir: string, ids: Array<string>) {
	try {
		const work = join(dir, "work");
		if (!lstatSync(work).isDirectory()) {
			return false;
		}
		const answer = parseJsonText(read(join(work, "answer.json"), 1024));
		return (
			isStringArray(answer) &&
			answer.length === ids.length &&
			ids.every((id) => answer.includes(id))
		);
	} catch {
		return false;
	}
}

function count(value: unknown): value is number {
	return (
		typeof value === "number" && Number.isSafeInteger(value) && value >= 0 && value <= 1_000_000_000
	);
}

function capture(dir: string) {
	const seen = new Set<string>();
	const pending = new Map<string, string | null>();
	const calls = [];
	try {
		const journal = read(join(dir, "calls.jsonl"), 64 * 1024);
		for (const line of journal.trimEnd().split("\n")) {
			const row = parseJsonText(line);
			if (!isJsonObject(row) || typeof row.id !== "string") {
				return null;
			}
			const { id, command, exitCode, signal, stdoutBytes, stderrBytes, durationMs } = row;
			if (command !== undefined) {
				if ((command !== "list" && command !== null) || seen.has(id)) {
					return null;
				}
				seen.add(id);
				pending.set(id, command);
				continue;
			}
			if (
				!pending.has(id) ||
				!count(stdoutBytes) ||
				!count(stderrBytes) ||
				!count(durationMs) ||
				!(
					(signal === null && count(exitCode)) ||
					(exitCode === null && typeof signal === "string" && Object.hasOwn(os.signals, signal))
				)
			) {
				return null;
			}
			calls.push({
				command: pending.get(id),
				exitCode,
				signal,
				stdoutBytes,
				stderrBytes,
				durationMs,
			});
			pending.delete(id);
		}
		return pending.size === 0 && calls.length > 0 ? calls : null;
	} catch {
		return null;
	}
}

export function score(id: string) {
	if (!/^crust-eval-[a-zA-Z0-9]{6}$/.test(id)) {
		throw new Error("Invalid run ID");
	}
	const dir = join(tmpdir(), id);
	const stat = lstatSync(dir);
	if (!stat.isDirectory() || stat.uid !== process.getuid?.() || (stat.mode & 0o077) !== 0) {
		throw new Error("Expected a private run directory");
	}
	const metadata = read(join(dir, "run.json"), 1024);
	let run;
	try {
		run = parseJsonText(metadata);
	} catch (error) {
		throw new Error("Invalid run description", { cause: error });
	}
	if (
		!isJsonObject(run) ||
		run.version !== 1 ||
		typeof run.task !== "string" ||
		(run.guidance !== "text" && run.guidance !== "structured") ||
		typeof run.artifact !== "string" ||
		!/^[a-f0-9]{64}$/.test(run.artifact)
	) {
		throw new Error("Invalid run description");
	}
	const task = tasks.get(run.task);
	if (!task) {
		throw new Error("Unknown task");
	}
	const calls = existsSync(join(dir, "incomplete")) ? null : capture(dir);
	const metrics = calls && {
		attempts: calls.length,
		failed: calls.filter((call) => call.exitCode !== 0).length,
		stdoutBytes: calls.reduce((sum, call) => sum + call.stdoutBytes, 0),
		stderrBytes: calls.reduce((sum, call) => sum + call.stderrBytes, 0),
		durationMs: calls.reduce((sum, call) => sum + call.durationMs, 0),
	};
	return {
		id,
		task: run.task,
		guidance: run.guidance,
		artifact: run.artifact,
		correct: correct(dir, task.ids),
		capture: calls ? "observed" : "incomplete",
		metrics,
		calls,
	};
}
