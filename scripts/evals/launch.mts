// Copied beside the built CLI. No repository imports or provider environment.
import { spawn } from "node:child_process";
import type { ChildProcess } from "node:child_process";
import { once } from "node:events";
import { appendFileSync } from "node:fs";
import { join } from "node:path";

const journal = join(import.meta.dirname, "calls.jsonl");
const id = crypto.randomUUID();
const args = process.argv.slice(2);
// Only the fixture's canonical first word, checked against its snapshot at prepare time.
const command = args[0] === "list" ? "list" : null;
appendFileSync(journal, `${JSON.stringify({ id, command })}\n`, { mode: 0o600 });

const started = performance.now();
let stdoutBytes = 0;
let stderrBytes = 0;
function record(exitCode: number | null, signal: NodeJS.Signals | null) {
	const durationMs = Math.round(performance.now() - started);
	const result = { id, exitCode, signal, stdoutBytes, stderrBytes, durationMs };
	appendFileSync(journal, `${JSON.stringify(result)}\n`);
}

function forwardSignals(child: ChildProcess) {
	const forward = (signal: NodeJS.Signals) => child.kill(signal);
	const signals = ["SIGINT", "SIGTERM", "SIGHUP"] as const;
	for (const signal of signals) {
		process.on(signal, forward);
	}
	return () => {
		for (const name of signals) {
			process.off(name, forward);
		}
	};
}

async function launch() {
	let child;
	let stopForwarding;
	try {
		child = spawn(process.execPath, [join(import.meta.dirname, "deployments.mjs"), ...args], {
			env: { NODE_DISABLE_COMPILE_CACHE: "1", NO_COLOR: "1" },
			stdio: ["inherit", "pipe", "pipe"],
			timeout: 15_000,
		});
		stopForwarding = forwardSignals(child);
		// Wait for a successful spawn before installing the close handler. A failed
		// spawn emits both error and close, but must produce only one finish row.
		await once(child, "spawn");
	} catch {
		stopForwarding?.();
		record(127, null);
		console.error("Could not start the evaluation CLI.");
		process.exitCode = 127;
		return;
	}
	child.stdout.on("data", (chunk: Buffer) => {
		stdoutBytes += chunk.length;
	});
	child.stderr.on("data", (chunk: Buffer) => {
		stderrBytes += chunk.length;
	});
	// If a consumer stops early, drain the child so we can still record its exit.
	for (const [stream, output] of [
		[child.stdout, process.stdout],
		[child.stderr, process.stderr],
	] as const) {
		output.on("error", (error: NodeJS.ErrnoException) => {
			if (error.code !== "EPIPE") {
				throw error;
			}
			stream.resume();
		});
		stream.pipe(output);
	}
	child.once("close", (exitCode, signal) => {
		record(exitCode, signal);
		stopForwarding();
		if (signal) {
			process.kill(process.pid, signal);
		} else {
			process.exitCode = exitCode;
		}
	});
}

await launch();
