import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { vi } from "vite-plus/test";

import { execute } from "../../src/command/execute-invocation.ts";
import type { AnyCrust, BuildReport } from "../../src/index.ts";
import { BUILD_OUT_DIR_ENV, SNAPSHOT_PATH_ENV } from "../../src/tooling.ts";

/**
 * Run an application's Extension build hooks in-process through Core's build
 * boundary, as `crust build` does in its entry subprocess. Returns the written
 * files (text, in Build Report order) and diagnostics or the failure message Core prints.
 */
export async function runBuildHooks(app: AnyCrust): Promise<{
	readonly files: Map<string, string>;
	readonly stderr?: string;
	readonly error?: string;
}> {
	const dir = await mkdtemp(join(tmpdir(), "crust-build-hooks-"));
	const outDir = join(dir, "out");
	const originalEnv = [SNAPSHOT_PATH_ENV, BUILD_OUT_DIR_ENV].map(
		(key) => [key, process.env[key]] as const,
	);
	const exited = new Error("process.exit");
	let stderr = "";
	process.env[SNAPSHOT_PATH_ENV] = join(dir, "snapshot.json");
	process.env[BUILD_OUT_DIR_ENV] = outDir;
	// The build boundary ends the process; stop it at the exit call instead.
	const exit = vi.spyOn(process, "exit").mockImplementation(() => {
		throw exited;
	});
	try {
		try {
			await execute(app, {
				argv: [],
				io: {
					stderr: {
						write(chunk) {
							stderr += String(chunk);
						},
					},
				},
			});
		} catch (error_) {
			if (error_ !== exited) {
				throw error_;
			}
		}
		const files = new Map<string, string>();
		if (exit.mock.calls[0]?.[0] !== 0) {
			return { files, error: stderr.trimEnd() };
		}
		const report: BuildReport = JSON.parse(await readFile(join(dir, "build-report.json"), "utf8"));
		for (const path of report.extensions.flatMap((extension) => extension.files)) {
			files.set(path, await readFile(join(outDir, path), "utf8"));
		}
		return { files, ...(stderr && { stderr }) };
	} finally {
		exit.mockRestore();
		for (const [key, value] of originalEnv) {
			if (value === undefined) {
				delete process.env[key];
			} else {
				process.env[key] = value;
			}
		}
		await rm(dir, { recursive: true, force: true });
	}
}
