/**
 * @module-tag windows
 */
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it, vi } from "vite-plus/test";

import { isRunning, reapBoundedProcesses, runBoundedProcess } from "./bounded-process.ts";

const roots: Array<string> = [];

afterEach(async () => {
	await reapBoundedProcesses();
	for (const root of roots.splice(0)) {
		rmSync(root, { recursive: true, force: true });
	}
});

/** A hung child whose hung grandchild inherits its stdout; writes both PIDs to a file. */
function startHungTree(timeout: number) {
	const root = mkdtempSync(join(tmpdir(), "bounded-process-"));
	roots.push(root);
	const pidFile = join(root, "pids.json");
	const source = `
		const { spawn } = require("node:child_process");
		const grandchild = spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], { stdio: "inherit" });
		require("node:fs").writeFileSync(${JSON.stringify(pidFile)}, JSON.stringify([process.pid, grandchild.pid]));
		setInterval(() => {}, 1000);
	`;
	const result = runBoundedProcess(process.execPath, ["-e", source], { timeout });
	// Attached now so the expected rejection is never reported as unhandled.
	const settled = result.catch((error: unknown) => error as Error);
	return { pidFile, settled };
}

async function expectKilled(pidFile: string): Promise<void> {
	// SAFETY: the hung child wrote a [childPid, grandchildPid] JSON array.
	const pids = JSON.parse(readFileSync(pidFile, "utf8")) as Array<number>;
	expect(pids).toHaveLength(2);
	await vi.waitFor(() => expect(pids.filter(isRunning)).toEqual([]), { timeout: 5000 });
}

describe("runBoundedProcess", () => {
	it("kills the child and its descendants at the deadline", async () => {
		const { pidFile, settled } = startHungTree(1000);

		expect(await settled).toMatchObject({
			message: expect.stringContaining("timed out after 1000ms"),
		});
		await expectKilled(pidFile);
	}, 15_000);

	it("reapBoundedProcesses kills children still running at teardown", async () => {
		const { pidFile, settled } = startHungTree(60_000);
		await vi.waitFor(() => readFileSync(pidFile), { timeout: 5000 });
		// SAFETY: the fixture writes its child and grandchild PIDs.
		const pids = JSON.parse(readFileSync(pidFile, "utf8")) as Array<number>;
		expect(pids).toHaveLength(2);
		expect(pids.filter(isRunning)).toEqual(pids);

		await reapBoundedProcesses();

		expect(await settled).toMatchObject({
			message: expect.stringContaining("was killed during test teardown"),
		});
		await expectKilled(pidFile);
	}, 15_000);
});
