import { defineCommand } from "crustjs";

import { ARTIFACT_KINDS } from "../artifact-kinds.ts";

/**
 * The `crust build` command: `build` with its flags mapped onto
 * its `BuildOptions`, printing progress as it goes. Kept apart from
 * `build.ts` so the programmatic library never constructs this definition,
 * and loads `build.ts` on use so `crust --help` does not.
 */
export const buildCommand = defineCommand(
	"build",
	{ description: "Build your CLI for Bun or Node (requires bun on PATH)" },
	(command) =>
		command
			.flags({
				artifact: {
					type: "string",
					choices: ARTIFACT_KINDS,
					description:
						"package: a JavaScript bundle for the installed runtime; binary: standalone executables. Overrides package.json crust.artifact",
				},
				target: {
					type: "string",
					multiple: true,
					description:
						"Canonical compiler target(s) for binaries; repeatable. Omit to stage package.json crust.targets, or this machine's target",
					short: "t",
				},
				"env-file": {
					type: "path",
					multiple: true,
					description:
						"Env file(s) for build preparation, whose PUBLIC_* values are inlined; repeatable",
				},
				define: {
					type: "string",
					multiple: true,
					valueName: "KEY=VALUE",
					description:
						"Build-time constant: the expression KEY becomes the string VALUE, such as process.env.APP_RELEASE=1.2.3; repeatable. Overrides package.json crust.define per key",
					// Split on the first `=`: the rest, `=` included, is the value.
					parse: (raw): [key: string, value: string] => {
						const separator = raw.indexOf("=");
						// An empty key is left to the key check: here core would append its own `=` hint.
						if (separator < 0) {
							throw new Error(
								`expected KEY=VALUE, such as process.env.APP_RELEASE=1.2.3, not ${JSON.stringify(raw)}`,
							);
						}
						return [raw.slice(0, separator), raw.slice(separator + 1)];
					},
				},
				validate: {
					type: "boolean",
					description:
						"Materialize command definitions before compiling; --no-validate also skips Extension build hooks",
					default: true,
				},
				typecheck: {
					type: "boolean",
					description: "Type-check the project with its own tsc --noEmit before building",
					default: true,
				},
				minify: {
					type: "boolean",
					description: "Minify the output",
					default: true,
				},
				aot: {
					type: "boolean",
					negatable: true,
					description:
						"Compile a host Bun binary to machine code instead of bytecode (experimental, Bun 1.5+)",
				},
				trim: {
					type: "boolean",
					negatable: true,
					description:
						"Remove Bun CLI tools and, with --aot, unused APIs (experimental; on by default for Bun 1.5+ binaries; --no-trim to skip)",
				},
				bytecode: {
					type: "boolean",
					// No default: other builds must distinguish an explicit --bytecode (error)
					// from the implicit bun-binary default (true, applied by `build`).
					negatable: true,
					description:
						"Precompile bun output to bytecode for faster startup (default for non-AOT bun binaries; opt-in for bun packages; unsupported for node; --no-bytecode to skip)",
				},
			})
			.args({
				name: "tsc-args",
				type: "string",
				variadic: "afterDoubleDash",
				description: "Arguments for the type check's tsc, such as --runExternalCode",
			})
			.action(async ({ args, flags, stdout, stderr }) => {
				const { build } = await import("../build.ts");
				// What `--json` prints: where the stage is and what it holds.
				return await build({
					cwd: process.cwd(),
					artifact: flags.artifact,
					targets: flags.target,
					envFiles: flags["env-file"],
					define: Object.fromEntries(flags.define ?? []),
					minify: flags.minify,
					aot: flags.aot,
					trim: flags.trim,
					bytecode: flags.bytecode,
					validate: flags.validate,
					typecheck: flags.typecheck,
					tscArgs: args["tsc-args"],
					onLog: (line, stream) => (stream === "stderr" ? stderr : stdout)(line),
				});
			}),
);
