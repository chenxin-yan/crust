import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import { runSteps } from "../src/steps.ts";

// ────────────────────────────────────────────────────────────────────────────
// Test Helpers
// ────────────────────────────────────────────────────────────────────────────

let tempDir: string;

beforeEach(() => {
	tempDir = mkdtempSync(join(tmpdir(), "crust-steps-test-"));
});

afterEach(() => {
	rmSync(tempDir, { recursive: true, force: true });
	vi.unstubAllEnvs();
});

// ────────────────────────────────────────────────────────────────────────────
// Tests: git-init step
// ────────────────────────────────────────────────────────────────────────────

describe("runSteps", () => {
	describe("git-init step", () => {
		it("creates an initial commit when commit message is provided", async () => {
			// Create a file so git has something to commit
			writeFileSync(join(tempDir, "README.md"), "# Test Project\n");

			await runSteps([{ type: "git-init", commit: "Initial commit" }], tempDir);

			expect(existsSync(join(tempDir, ".git"))).toBe(true);

			// Verify the commit exists with the correct message
			const result = spawnSync("git", ["log", "--oneline", "-1", "--format=%s"], {
				cwd: tempDir,
				timeout: 10_000,
			});
			expect(result.status).toBe(0);
			expect(result.stdout.toString().trim()).toBe("Initial commit");
		});

		describe("without a configured git identity", () => {
			let globalConfig: string;

			beforeEach(() => {
				const home = join(tempDir, "home");
				mkdirSync(home);
				globalConfig = join(home, ".gitconfig");
				writeFileSync(globalConfig, "");
				vi.stubEnv("HOME", home);
				vi.stubEnv("XDG_CONFIG_HOME", home);
				vi.stubEnv("GIT_CONFIG_GLOBAL", globalConfig);
				vi.stubEnv("GIT_CONFIG_NOSYSTEM", "1");
				for (const key of [
					"GIT_AUTHOR_NAME",
					"GIT_AUTHOR_EMAIL",
					"GIT_COMMITTER_NAME",
					"GIT_COMMITTER_EMAIL",
					"EMAIL",
				]) {
					vi.stubEnv(key, undefined);
				}
				writeFileSync(join(tempDir, "README.md"), "# Test Project\n");
			});

			function git(...args: Array<string>) {
				return spawnSync("git", args, { cwd: tempDir, timeout: 10_000, encoding: "utf8" });
			}

			it("commits with a fallback identity without persisting it", async () => {
				await runSteps([{ type: "git-init", commit: "Initial commit" }], tempDir);

				expect(git("log", "-1", "--format=%an <%ae>|%cn <%ce>").stdout.trim()).toBe(
					"Crust <crust@scaffolded.project>|Crust <crust@scaffolded.project>",
				);
				expect(git("config", "--local", "user.name").status).not.toBe(0);
				expect(git("config", "--local", "user.email").status).not.toBe(0);
			});

			it("only supplies the identity fields the user has not configured", async () => {
				writeFileSync(globalConfig, "[user]\n\tname = Ada\n");

				await runSteps([{ type: "git-init", commit: "Initial commit" }], tempDir);

				expect(git("log", "-1", "--format=%an <%ae>").stdout.trim()).toBe(
					"Ada <crust@scaffolded.project>",
				);
			});
		});

		it("runs git init without committing when no commit message is provided", async () => {
			writeFileSync(join(tempDir, "file.txt"), "hello");

			await runSteps([{ type: "git-init" }], tempDir);

			expect(existsSync(join(tempDir, ".git"))).toBe(true);

			// Verify there are no commits
			const result = spawnSync("git", ["log", "--oneline"], {
				cwd: tempDir,
				timeout: 10_000,
			});
			// git log should fail or show nothing when there are no commits
			expect(result.status).not.toBe(0);
		});
	});

	// ────────────────────────────────────────────────────────────────────────────
	// Tests: install step
	// ────────────────────────────────────────────────────────────────────────────

	describe("install step", () => {
		it.skipIf(process.platform === "win32")(
			"runs the detected package manager install command",
			async () => {
				writeFileSync(join(tempDir, "pnpm-lock.yaml"), "");
				const binDir = join(tempDir, "bin");
				mkdirSync(binDir);
				writeFileSync(join(binDir, "pnpm"), '#!/bin/sh\nprintf "%s\\n" "$@" > install-ran\n', {
					mode: 0o755,
				});
				vi.stubEnv("PATH", binDir);
				await runSteps([{ type: "install" }], tempDir);
				expect(readFileSync(join(tempDir, "install-ran"), "utf8")).toBe("install\n");
			},
		);

		it.skipIf(process.platform === "win32")(
			"runs the given package manager over a detected one",
			async () => {
				writeFileSync(join(tempDir, "bun.lock"), "");
				const binDir = join(tempDir, "bin");
				mkdirSync(binDir);
				writeFileSync(join(binDir, "pnpm"), '#!/bin/sh\nprintf "%s\\n" "$@" > install-ran\n', {
					mode: 0o755,
				});
				vi.stubEnv("PATH", binDir);
				await runSteps([{ type: "install", packageManager: "pnpm" }], tempDir);
				expect(readFileSync(join(tempDir, "install-ran"), "utf8")).toBe("install\n");
			},
		);

		it("reports when the detected package manager is unavailable", async () => {
			writeFileSync(join(tempDir, "pnpm-lock.yaml"), "");
			vi.stubEnv("PATH", tempDir);
			await expect(runSteps([{ type: "install" }], tempDir)).rejects.toThrow(
				'Package manager "pnpm" was not found on PATH. Install pnpm and try again.',
			);
		});
	});

	// ────────────────────────────────────────────────────────────────────────────
	// Tests: command step
	// ────────────────────────────────────────────────────────────────────────────

	describe("command step", () => {
		it("resolves a relative command cwd against the runSteps directory", async () => {
			const subDir = join(tempDir, "subdir");
			mkdirSync(subDir);

			await runSteps([{ type: "command", cmd: "echo test > file.txt", cwd: "subdir" }], tempDir);

			// File should be in subDir, not tempDir
			expect(existsSync(join(subDir, "file.txt"))).toBe(true);
			expect(existsSync(join(tempDir, "file.txt"))).toBe(false);
		});

		// Output on stdout would corrupt a CLI's own stdout, such as `--json` output.
		it("sends the child's stdout to this process's stderr", () => {
			const steps = pathToFileURL(join(import.meta.dirname, "..", "src", "steps.ts")).href;
			const script = `import { runSteps } from ${JSON.stringify(steps)};
await runSteps([{ type: "command", cmd: "echo child-output" }], ${JSON.stringify(tempDir)});`;

			const result = spawnSync(process.execPath, ["--input-type=module", "-e", script], {
				encoding: "utf8",
				timeout: 20_000,
			});

			expect(result.status, result.stderr).toBe(0);
			expect(result.stdout).toBe("");
			expect(result.stderr).toContain("child-output");
		});
	});

	// ────────────────────────────────────────────────────────────────────────────
	// Tests: step sequencing
	// ────────────────────────────────────────────────────────────────────────────

	describe("step sequencing", () => {
		it("stops on the first failure with the child's exit code on the error", async () => {
			await expect(
				runSteps(
					[
						{ type: "command", cmd: "exit 3" },
						{ type: "command", cmd: "echo should-not-run > fail.txt" },
					],
					tempDir,
				),
			).rejects.toThrow(
				expect.objectContaining({
					message: 'Command "exit 3" exited with code 3',
					exitCode: 3,
				}),
			);

			// The second command should not have run
			expect(existsSync(join(tempDir, "fail.txt"))).toBe(false);
		});
	});
});
