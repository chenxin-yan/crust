// Copied beside the built CLI. No repository imports or provider environment.
import { spawn } from "node:child_process";
import { appendFileSync } from "node:fs";
import { join } from "node:path";

const journal = join(import.meta.dirname, "calls.jsonl");
const id = crypto.randomUUID();
const args = process.argv.slice(2);
// Only the fixture's canonical first word, checked against its snapshot at prepare time.
const command = args[0] === "list" ? "list" : null;
appendFileSync(journal, `${JSON.stringify({ id, command })}\n`, { mode: 0o600 });

const started = performance.now();
const child = spawn(process.execPath, [join(import.meta.dirname, "deployments.mjs"), ...args], {
	env: { NODE_DISABLE_COMPILE_CACHE: "1", NO_COLOR: "1" },
	stdio: ["inherit", "pipe", "pipe"],
	timeout: 15_000,
});
const forward = (signal: NodeJS.Signals) => child.kill(signal);
const signals = ["SIGINT", "SIGTERM", "SIGHUP"] as const;
for (const signal of signals) {
	process.on(signal, forward);
}
let stdoutBytes = 0;
let stderrBytes = 0;
child.stdout.on("data", (chunk: Buffer) => {
	stdoutBytes += chunk.length;
});
child.stderr.on("data", (chunk: Buffer) => {
	stderrBytes += chunk.length;
});
child.stdout.pipe(process.stdout);
child.stderr.pipe(process.stderr);
child.on("close", (exitCode, signal) => {
	const durationMs = Math.round(performance.now() - started);
	const result = { id, exitCode, signal, stdoutBytes, stderrBytes, durationMs };
	appendFileSync(journal, `${JSON.stringify(result)}\n`);
	if (signal) {
		for (const name of signals) {
			process.off(name, forward);
		}
		process.kill(process.pid, signal);
	} else {
		process.exitCode = exitCode;
	}
});
