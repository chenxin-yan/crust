import { defineCommand } from "@crustjs/core";

import { ARTIFACT_KINDS } from "../artifact-kinds.ts";

/**
 * The `crust build` command: `build` with its flags mapped onto
 * its `BuildOptions`, printing progress as it goes. Kept apart from
 * `build.ts` so the programmatic library never constructs this definition,
 * and loads `build.ts` on use so `crust --help` does not.
 *
 * @example
 * ```sh
 * crust build --artifact package               # Stage a root-only runtime package
 * crust build --artifact binary                # Stage binaries for crust.targets, or this machine
 * crust build --target bun-linux-x64           # Stage only Linux x64 (crust.artifact: binary)
 * crust build --no-minify                      # Disable minification
 * crust build --no-typecheck                   # Skip the project's tsc --noEmit
 * crust build -- --runExternalCode             # Pass arguments to that tsc
 * crust build --env-file .env.production       # Inline PUBLIC_* constants from a file
 * ```
 */
export const buildCommand = defineCommand(
	"build",
	{ description: "Build your CLI for Bun or Node" },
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
					description: "Explicit env file(s) used for build-time constants; repeatable",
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
				bytecode: {
					type: "boolean",
					// No default: other builds must distinguish an explicit --bytecode (error)
					// from the implicit bun-binary default (true, applied by `build`).
					negatable: true,
					description:
						"Precompile bun output to bytecode for faster startup (default for bun binaries; opt-in for bun packages; unsupported for node; --no-bytecode to skip)",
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
				await build({
					cwd: process.cwd(),
					artifact: flags.artifact,
					targets: flags.target,
					envFiles: flags["env-file"],
					minify: flags.minify,
					bytecode: flags.bytecode,
					validate: flags.validate,
					typecheck: flags.typecheck,
					tscArgs: args["tsc-args"],
					onLog: (line, stream) => (stream === "stderr" ? stderr : stdout)(line),
				});
			}),
);
