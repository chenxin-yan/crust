import {
	chmod,
	link,
	mkdir,
	mkdtemp,
	readdir,
	readFile,
	rm,
	stat,
	symlink,
	writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import {
	completion,
	renderBashCompletion,
	renderFishCompletion,
	renderPowerShellCompletion,
	renderZshCompletion,
} from "../../src/completion/index.ts";
import type { CompletionOptions, CompletionRenderOptions } from "../../src/completion/index.ts";
import { help, json } from "../../src/extensions/index.ts";
import { snapshot as snapshotApp, execute, run, defineCommand } from "../../src/index.ts";
import { captureExecute } from "../../src/testing/index.ts";
import { runBuildHooks } from "../support/build-hooks.ts";
import { defined } from "../support/helpers.ts";

function buildCli(options?: CompletionOptions) {
	return defineCommand("mycli", { description: "Test CLI", version: "1.2.3" })
		.extend(completion(options))
		.add(
			defineCommand("build", { description: "Build artifact" })
				.flags({ target: { type: "string", choices: ["browser", "bun", "node"] } })
				.action(() => {}),
			defineCommand("deploy", { description: "Deploy", aliases: ["dep"] })
				.add(
					defineCommand("prod", { description: "Production deploy" })
						.flags({
							env: {
								type: "string",
								choices: ["dev", "staging", "prod"],
							},
						})
						.action(() => {}),
				)
				.action(() => {}),
		)
		.action(() => {});
}

describe("completion", () => {
	it("shows the line to add for each shell in its help, with the app's own names", async () => {
		const app = defineCommand("mycli", { version: "1.0.0" })
			.extend(help(), completion({ commandName: "shell-completion" }))
			.action(() => {});
		const { stdout } = await captureExecute(app, ["shell-completion", "--help"]);
		expect(stdout).toContain(
			[
				"Setup:",
				"  # bash, in ~/.bashrc",
				"  source <(mycli shell-completion bash)",
				"  # zsh, in ~/.zshrc after compinit",
				"  source <(mycli shell-completion zsh)",
				"  # fish, in ~/.config/fish/config.fish",
				"  status --is-interactive; and mycli shell-completion fish | source",
				"  # PowerShell, in $PROFILE",
				"  mycli shell-completion powershell | Out-String | Invoke-Expression",
			].join("\n"),
		);
		// Literal, so a man page and generated skills keep the lines apart instead of reflowing them.
		const command = defined(
			(await snapshotApp(app)).subCommands["shell-completion"],
			"the shell-completion command",
		);
		const [section] = command.meta.sections ?? [];
		expect(section).toMatchObject({ title: "Setup", literal: true });
		expect(section?.only).toBeUndefined();
	});

	it("`mycli completion bash` prints a bash script to stdout", async () => {
		const app = buildCli();
		const { stdout: out } = await captureExecute(app, ["completion", "bash"]);
		expect(out.startsWith("# completion script for mycli v1.2.3")).toBe(true);
		expect(out).toContain("complete -o default -F _mycli 'mycli'");
		// Choice values are validated to a safe character set and emitted
		// bare in the `compgen -W` wordlist.
		expect(out).toContain("browser bun node"); // build --target
		expect(out).toContain("dev staging prod"); // deploy prod --env
	});

	it("returns the script, so --json prints it as one JSON string", async () => {
		const app = buildCli().extend(json());
		const { stdout: script } = await captureExecute(app, ["completion", "bash"]);

		expect(await captureExecute(app, ["completion", "bash", "--json"])).toEqual({
			stdout: `${JSON.stringify(script.slice(0, -1))}\n`,
			stderr: "",
			exitCode: 0,
		});
	});

	describe("--output-dir", () => {
		let tmpDir: string;

		beforeEach(async () => {
			tmpDir = await mkdtemp(join(tmpdir(), "tp010-completion-"));
		});

		afterEach(async () => {
			await rm(tmpDir, { recursive: true, force: true });
		});

		// POSIX-only: a symbolic link needs a privilege on Windows.
		it.skipIf(process.platform === "win32")(
			"replaces a linked entry instead of writing through it",
			async () => {
				const outputDir = join(tmpDir, "completions");
				await mkdir(outputDir);
				const symlinked = join(tmpDir, "symlinked.txt");
				const hardLinked = join(tmpDir, "hard-linked.txt");
				await writeFile(symlinked, "keep");
				await writeFile(hardLinked, "keep");
				await symlink(symlinked, join(outputDir, "mycli.fish"));
				await link(hardLinked, join(outputDir, "mycli"));

				const app = buildCli();
				await execute(app, { argv: ["completion", "fish", "--output-dir", outputDir] });

				expect(await readFile(symlinked, "utf8")).toBe("keep");
				expect(await readFile(hardLinked, "utf8")).toBe("keep");
				const snapshot = await snapshotApp(app);
				expect(await readFile(join(outputDir, "mycli.fish"), "utf8")).toBe(
					await renderFishCompletion(snapshot),
				);
				expect(await readFile(join(outputDir, "mycli"), "utf8")).toBe(
					await renderBashCompletion(snapshot),
				);
				expect((await readdir(outputDir)).toSorted()).toEqual([
					"_mycli",
					"mycli",
					"mycli.fish",
					"mycli.ps1",
				]);
			},
		);

		// POSIX-only: Windows has no permission bits for a mode to keep.
		it.skipIf(process.platform === "win32")("keeps a replaced file's permissions", async () => {
			await writeFile(join(tmpDir, "_mycli"), "old");
			await chmod(join(tmpDir, "_mycli"), 0o640);
			// A mask that strips bits the old file has, so only the chmod after `open` restores them.
			const previous = process.umask(0o077);
			try {
				await execute(buildCli(), { argv: ["completion", "zsh", "--output-dir", tmpDir] });
			} finally {
				process.umask(previous);
			}

			expect((await stat(join(tmpDir, "_mycli"))).mode & 0o777).toBe(0o640);
		});

		// POSIX-only: Windows has no permission bits for a mode to keep.
		it.skipIf(process.platform === "win32")(
			"never opens the replacement with wider permissions than the file it replaces",
			async () => {
				const names = ["mycli", "_mycli", "mycli.fish", "mycli.ps1"];
				for (const name of names) {
					await writeFile(join(tmpDir, name), "old", { mode: 0o600 });
				}
				const fsPromises = process.getBuiltinModule("node:fs/promises");
				const open = fsPromises.open;
				const openedModes: Array<number> = [];
				const spy = vi.spyOn(fsPromises, "open").mockImplementation(async (...args) => {
					const handle = await open(...args);
					openedModes.push((await handle.stat()).mode & 0o777);
					return handle;
				});
				// A mask that keeps a default-mode open (0o644) wider than the old file.
				const previous = process.umask(0o022);
				try {
					await execute(buildCli(), { argv: ["completion", "zsh", "--output-dir", tmpDir] });
				} finally {
					process.umask(previous);
					spy.mockRestore();
				}

				expect(openedModes).toEqual(names.map(() => 0o600));
			},
		);

		it("names the generated file it cannot write, not its temporary file", async () => {
			await mkdir(join(tmpDir, "mycli"));

			const outcome = await run(buildCli(), ["completion"], {
				args: { shell: "bash" },
				flags: { "output-dir": tmpDir },
			});

			expect(outcome).toMatchObject({
				status: "failed",
				error: {
					message: expect.stringContaining(`Cannot write ${join(tmpDir, "mycli")}: `),
					cause: { code: expect.any(String) },
				},
			});
			expect(outcome).not.toHaveProperty("error.message", expect.stringContaining(".tmp"));
			expect(await readdir(tmpDir)).toEqual(["mycli"]);
		});

		// POSIX-only: the full path exceeds Windows' 260-character MAX_PATH.
		it.skipIf(process.platform === "win32")(
			"writes the files of a name as long as a filename allows",
			async () => {
				// The longest file, `<name>.fish`, is 225 bytes, under the usual 255-byte limit.
				const name = "a".repeat(220);
				const app = defineCommand(name, { version: "1.0.0" })
					.extend(completion())
					.action(() => {});

				await execute(app, { argv: ["completion", "bash", "--output-dir", tmpDir] });

				expect((await readdir(tmpDir)).toSorted()).toEqual(
					[name, `_${name}`, `${name}.fish`, `${name}.ps1`].toSorted(),
				);
			},
		);
	});
});

describe("completion build hook", () => {
	it("names the configured command in each regenerate hint", async () => {
		const { files } = await runBuildHooks(
			defineCommand("mycli", { version: "1.0.0" }).extend(
				completion({ commandName: "completions" }),
			),
		);

		const [bash, zsh, fish, powershell] = files.values();
		expect(bash).toContain("regenerate with: mycli completions bash\n");
		expect(zsh).toContain("regenerate with: mycli completions zsh\n");
		expect(fish).toContain("regenerate with: mycli completions fish\n");
		expect(powershell).toContain("regenerate with: mycli completions powershell\n");
	});

	it("pure renderers match build and runtime files byte-for-byte", async () => {
		const tmpDir = await mkdtemp(join(tmpdir(), "crust-completion-build-"));
		try {
			const options: CompletionRenderOptions = { version: "4.5.6" };
			const app = buildCli(options);
			const snapshot = await snapshotApp(app);
			// A shared options object can include an extension-only rename.
			const shared: CompletionOptions = { ...options, commandName: "shell" };
			const { files } = await runBuildHooks(app);
			expect(await captureExecute(app, ["completion", "zsh", "--output-dir", tmpDir])).toEqual({
				stdout: "",
				stderr: "",
				exitCode: 0,
			});

			for (const [filename, render] of [
				["mycli", renderBashCompletion],
				["_mycli", renderZshCompletion],
				["mycli.fish", renderFishCompletion],
				["mycli.ps1", renderPowerShellCompletion],
			] as const) {
				const script = await render(snapshot, shared);
				expect(script).toContain("mycli v4.5.6 — regenerate with: mycli completion ");
				expect(files.get(`completions/${filename}`)).toBe(script);
				expect(script).toBe(await readFile(join(tmpDir, filename), "utf8"));
			}
		} finally {
			await rm(tmpDir, { recursive: true, force: true });
		}
	});
});

describe("completion renderers", () => {
	it("uses snapshot metadata by default and honors a version override", async () => {
		const snapshot = await snapshotApp(buildCli());
		expect(await renderBashCompletion(snapshot)).toMatch(/^# completion script for mycli v1\.2\.3/);
		expect(await renderZshCompletion(snapshot)).toMatch(/^#compdef mycli\n/);
		expect(await renderFishCompletion(snapshot, { version: "9.9.9" })).toMatch(
			/^# completion script for mycli v9\.9\.9/,
		);
	});

	it("validates names, requires a version, and sanitizes header text", async () => {
		const snapshot = await snapshotApp(defineCommand("mycli"));
		const unsafe = await snapshotApp(defineCommand("../pwn"));
		for (const render of [
			renderBashCompletion,
			renderZshCompletion,
			renderFishCompletion,
			renderPowerShellCompletion,
		]) {
			await expect(render(unsafe, { version: "1" })).rejects.toThrow(/invalid root command name/);
			await expect(render(snapshot)).rejects.toThrow("completion extension requires a version");
			expect(await render(snapshot, { version: "1\ninjected" })).not.toContain("\ninjected");
		}
	});
});

/** A complete function that offers nothing. */
const complete = () => [];

describe("complete", () => {
	const regions = ["us-east", "us-west", "eu-central"];
	const app = defineCommand("mycli", { version: "1.0.0" })
		.extend(completion())
		.add(
			defineCommand("deploy")
				.args({
					name: "service",
					type: "string",
					choices: ["api server"],
					complete: async (typed) => [`${typed}-api`, `${typed}-web`],
				})
				.flags({
					region: {
						type: "string",
						choices: ["us east"],
						complete: (typed) => regions.filter((region) => region.startsWith(typed)),
					},
					scope: {
						type: "exclusive",
						flags: {
							team: { type: "string", complete: () => ["core", "line\nbreak", "tab\there"] },
						},
					},
				})
				.action(() => {}),
		);

	it("prints a flag's values for the word, one per line", async () => {
		expect(await captureExecute(app, ["__complete", "--", "mycli deploy --region", "us"])).toEqual({
			stdout: "us-east\nus-west\n",
			stderr: "",
			exitCode: 0,
		});
	});

	it("reads a missing word as empty, as a shell that drops an empty argument sends it", async () => {
		const { stdout } = await captureExecute(app, ["__complete", "--", "mycli deploy --region"]);
		expect(stdout).toBe("us-east\nus-west\neu-central\n");
	});

	it("awaits an argument's values and reaches an exclusive group's member", async () => {
		expect(
			(await captureExecute(app, ["__complete", "--", "mycli deploy service", "x"])).stdout,
		).toBe("x-api\nx-web\n");
		// A value with a line break or a tab cannot be read back as one value, so it is left out.
		expect((await captureExecute(app, ["__complete", "--", "mycli deploy --team"])).stdout).toBe(
			"core\n",
		);
	});

	it("prints the choices of a definition whose choices the scripts cannot hold", async () => {
		const plans = defineCommand("mycli", { version: "1.0.0" })
			.extend(completion())
			.flags({
				plan: { type: "string", choices: ["free tier", "pro"] },
				size: { type: "string", choices: ["s", "m"] },
				scope: { type: "exclusive", flags: { team: { type: "string", choices: ["a b"] } } },
			})
			.args({ name: "target", type: "string", choices: ["-1", "$(x)"] })
			.action(() => {});
		const values = async (address: string) =>
			(await captureExecute(plans, ["__complete", "--", address, "f"])).stdout;
		// Every choice: the shell keeps those that start with the word.
		expect(await values("mycli --plan")).toBe("free tier\npro\n");
		expect(await values("mycli --team")).toBe("a b\n");
		expect(await values("mycli target")).toBe("-1\n$(x)\n");
		// Choices the scripts hold are not asked for.
		expect(await values("mycli --size")).toBe("");
	});

	it("prints nothing for an address without a complete function", async () => {
		for (const address of [
			"mycli deploy --scope",
			"mycli nope --region",
			"mycli service",
			"mycli __proto__ service",
			"mycli constructor service",
		]) {
			expect(await captureExecute(app, ["__complete", "--", address, "x"])).toEqual({
				stdout: "",
				stderr: "",
				exitCode: 0,
			});
		}
	});

	it("keeps __complete out of listings", async () => {
		const root = await snapshotApp(app);
		expect(root.subCommands.__complete?.meta.hidden).toBe(true);
	});

	it("owns the key: without completion(), a complete function is an unowned key", async () => {
		const bare = defineCommand("mycli").flags({ region: { type: "string", complete: () => [] } });
		// @ts-expect-error -- also check the source diagnostic for callers without types.
		await expect(snapshotApp(bare)).rejects.toThrow(
			/sets "complete", which no installed Extension owns/,
		);
	});

	it("rejects complete on unsupported flag types and commands during definition checks", async () => {
		const onBoolean = defineCommand("mycli", { version: "1.0.0" })
			.extend(completion())
			// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- `complete` on a boolean flag, which the types reject, to reach the definition check
			.flags({ quiet: { type: "boolean", complete } as never });
		await expect(snapshotApp(onBoolean)).rejects.toMatchObject({
			code: "DEFINITION",
			details: { subject: "flag", name: "quiet", reason: "invalid-owned-key" },
		});

		const onCount = defineCommand("mycli", { version: "1.0.0" })
			.extend(completion())
			// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- `complete` on a count flag, which the types reject, to reach the definition check
			.flags({ verbose: { type: "count", complete } as never });
		await expect(snapshotApp(onCount)).rejects.toMatchObject({
			code: "DEFINITION",
			details: { subject: "flag", name: "verbose", reason: "invalid-owned-key" },
		});

		// The types reject `complete` on a command even from a variable, so it is added after the type is fixed, as a JavaScript caller would pass it.
		const meta = { version: "1.0.0" };
		Object.assign(meta, { complete });
		const onCommand = defineCommand("mycli", meta).extend(completion());
		await expect(snapshotApp(onCommand)).rejects.toMatchObject({
			code: "DEFINITION",
			details: { subject: "command", name: "mycli", reason: "unowned-key" },
		});
	});
});
