/**
 * @module-tag macos
 */
import {
	appendFileSync,
	mkdtempSync,
	readFileSync,
	rmSync,
	statSync,
	symlinkSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { parseJsonText } from "@crustjs/utils/json";
import { afterAll, afterEach, describe, expect, it } from "vite-plus/test";

import {
	reapBoundedProcesses,
	runBoundedProcess,
} from "../../packages/crust/test/support/bounded-process.ts";

describe.skipIf(!process.getuid)("manual evaluations", () => {
	const root = mkdtempSync(join(tmpdir(), "evals-test-"));
	afterEach(reapBoundedProcesses);
	afterAll(() => rmSync(root, { recursive: true, force: true }));

	function run(cwd: string, ...args: Array<string>) {
		return runBoundedProcess(process.execPath, args, {
			cwd,
			env: { ...process.env, TMPDIR: root, CRUST_TELEMETRY: "0" },
			timeout: args[1] === "prepare" ? 50_000 : 20_000,
		});
	}

	async function harness(exitCode: number, ...args: Array<string>) {
		const result = await run(join(import.meta.dirname, "../evals"), "index.ts", ...args);
		expect(result.exitCode, result.stderr).toBe(exitCode);
		return result.stdout;
	}

	async function prepare(task: string, guidance = "text") {
		const output = await harness(0, "prepare", task, guidance);
		const { id, cwd }: { id: string; cwd: string } = JSON.parse(output);
		const dir = join(root, id);
		expect(statSync(dir).mode & 0o077).toBe(0);
		expect(output.replaceAll(cwd, "")).not.toMatch(/d-\d+/);
		return {
			id,
			dir,
			answer: join(cwd, "answer.json"),
			cli: (...args: Array<string>) => run(cwd, "../launch.mts", ...args),
			score: async (status: number) => parseJsonText(await harness(status, "score", id)),
		};
	}

	it("compares the same two pages with text and structured guidance, not a first-page success", async () => {
		const text = await prepare("partial-results");
		const structured = await prepare("partial-results", "structured");
		for (const session of [text, structured]) {
			const args = ["list", "--project", "Cedar", "--json"];
			const first = await session.cli(...args);
			expect(first.exitCode).toBe(0);
			expect(parseJsonText(first.stdout)).toMatchObject({
				items: [{ id: "d-18" }, { id: "d-42" }],
			});
			expect(first.stderr.trim()).toBe(
				session === text ? "Partial results. Continue with --cursor more." : "",
			);
			expect(first.stdout.includes('"nextCursor":"more"')).toBe(session === structured);
			writeFileSync(session.answer, '["d-18"]');
			expect(await session.score(1)).toMatchObject({ correct: false, metrics: { failed: 0 } });
			const last = await session.cli(...args, "--cursor", "more");
			expect(last.stderr).toBe("");
			expect(parseJsonText(last.stdout)).toEqual({
				items: [{ id: "d-73", project: "Cedar", state: "inactive" }],
			});
			writeFileSync(session.answer, '["d-73","d-18"]');
			expect(await session.score(0)).toMatchObject({
				correct: true,
				metrics: {
					attempts: 2,
					failed: 0,
					stdoutBytes: Buffer.byteLength(first.stdout + last.stdout),
					stderrBytes: Buffer.byteLength(first.stderr),
					durationMs: expect.any(Number),
				},
			});
		}
		expect(parseJsonText(await harness(0, "compare", text.id, structured.id))).toMatchObject([
			{ guidance: "text", correct: true, attempts: 2 },
			{ guidance: "structured", correct: true, attempts: 2 },
		]);

		for (const session of [text, structured]) {
			const plain = await session.cli("list", "--project", "Cedar");
			expect(plain.stdout).toBe("d-18 Cedar inactive\nd-42 Cedar active\n");
			expect(plain.stderr).toBe("Partial results. Continue with --cursor more.\n");
		}
	}, 60_000);

	it("finishes a failed launch exactly once", async () => {
		const session = await prepare("no-results");
		const result = await run(
			session.dir,
			"--input-type=module",
			"-e",
			'process.execPath = "./missing-node"; await import("./launch.mts");',
		);
		expect(result.exitCode).toBe(127);
		expect(result.stderr).toBe("Could not start the evaluation CLI.\n");
		expect(await session.score(1)).toMatchObject({
			capture: "observed",
			metrics: { attempts: 1, failed: 1 },
			calls: [{ exitCode: 127, signal: null, stdoutBytes: 0, stderrBytes: 0 }],
		});
	}, 60_000);

	it("counts routing and flag failures without storing input, error text or results", async () => {
		const recovery = await prepare("error-recovery");
		const typo = await recovery.cli("list", "--projet", "Birch");
		expect(typo.exitCode).toBe(2);
		expect(typo.stderr).toContain("--project");
		const found = await recovery.cli("list", "--project", "Birch", "--json");
		expect(found.stdout).toContain("d-29");
		writeFileSync(recovery.answer, '["d-29"]');
		expect(await recovery.score(0)).toMatchObject({
			correct: true,
			metrics: { attempts: 2, failed: 1 },
		});
		const unknown = await recovery.cli("unrecognized-secret");
		expect(unknown.exitCode).toBe(2);
		expect(await recovery.score(0)).toMatchObject({
			metrics: { attempts: 3, failed: 2 },
			calls: [
				{ command: "list", exitCode: 2 },
				{ command: "list", exitCode: 0 },
				{ command: null, exitCode: 2, stderrBytes: Buffer.byteLength(unknown.stderr) },
			],
		});
		expect(readFileSync(join(recovery.dir, "calls.jsonl"), "utf8")).not.toMatch(
			/unrecognized|projet|Birch|Unknown|d-29/,
		);
	}, 60_000);

	it("distinguishes no matches from no capture, and rejects mismatched or interrupted comparisons", async () => {
		const empty = await prepare("no-results");
		writeFileSync(empty.answer, "[]");
		expect(await empty.score(1)).toMatchObject({
			correct: true,
			capture: "incomplete",
			metrics: null,
		});
		const page = await empty.cli("list", "--project", "Ash", "--json");
		expect(parseJsonText(page.stdout)).toEqual({ items: [] });
		expect(page.stderr).toBe("");
		expect(await empty.score(0)).toMatchObject({
			correct: true,
			metrics: { attempts: 1, failed: 0 },
		});
		appendFileSync(
			join(empty.dir, "calls.jsonl"),
			'{"id":"cancel","command":null}\n{"id":"cancel","exitCode":null,"signal":"SIGTERM","stdoutBytes":0,"stderrBytes":0,"durationMs":10}\n',
		);
		expect(await empty.score(0)).toMatchObject({ metrics: { attempts: 2, failed: 1 } });
		const other = await prepare("partial-results");
		await other.cli("--help");
		await harness(2, "compare", empty.id, other.id);
		writeFileSync(join(other.dir, "incomplete"), "");
		expect(await other.score(1)).toMatchObject({ capture: "incomplete", metrics: null });
		appendFileSync(join(empty.dir, "calls.jsonl"), '{"id":"unfinished","command":null}\n');
		expect(await empty.score(1)).toMatchObject({ capture: "incomplete", metrics: null });
	}, 60_000);

	it("bounds the answer, rejects duplicates and never follows an answer symlink", async () => {
		const session = await prepare("partial-results");
		await session.cli("--help");
		for (const answer of ['["d-18","d-18"]', "not JSON", `${" ".repeat(1024)}["d-18","d-73"]`]) {
			writeFileSync(session.answer, answer);
			expect(await session.score(1)).toMatchObject({ correct: false });
		}
		const target = join(session.dir, "target");
		writeFileSync(target, '["d-18","d-73"]');
		rmSync(session.answer);
		symlinkSync(target, session.answer);
		expect(await session.score(1)).toMatchObject({ correct: false });
		await harness(2, "score", `../${session.id}`);
	}, 60_000);

	it("rejects a complete invocation replayed with the same call ID", async () => {
		const session = await prepare("no-results");
		await session.cli("list", "--project", "Ash");
		writeFileSync(session.answer, "[]");
		const journal = join(session.dir, "calls.jsonl");
		appendFileSync(journal, readFileSync(journal));
		expect(await session.score(1)).toMatchObject({
			correct: true,
			capture: "incomplete",
			metrics: null,
		});
	}, 60_000);

	it("does not count an unknown command field as a completion", async () => {
		const session = await prepare("no-results");
		writeFileSync(session.answer, "[]");
		writeFileSync(
			join(session.dir, "calls.jsonl"),
			'{"id":"a","command":"list"}\n{"id":"a","command":"other","exitCode":0,"signal":null,"stdoutBytes":0,"stderrBytes":0,"durationMs":1}\n',
		);
		expect(await session.score(1)).toMatchObject({
			correct: true,
			capture: "incomplete",
			metrics: null,
		});
	}, 60_000);
});
