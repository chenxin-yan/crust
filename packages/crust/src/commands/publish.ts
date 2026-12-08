import { defineCommand } from "@crustjs/core";

export const publishCommand = defineCommand(
	"publish",
	{ description: "Publish the npm packages staged in .crust/ by crust build" },
	(command) =>
		command
			.flags({
				tag: {
					type: "string",
					description: "Override the npm dist-tag passed to npm publish",
				},
				"dry-run": {
					type: "boolean",
					description: "Print publish order and commands without publishing",
					default: false,
				},
				registry: {
					type: "string",
					description: "Override the registry passed to npm publish",
				},
			})
			.action(async ({ flags, stdout, stderr }) => {
				// Loaded on use, so `crust --help` does not load the publish code.
				const { lockProject } = await import("../build.ts");
				const { CRUST_DIR } = await import("../distribute.ts");
				const { assertStageMatchesProject, publishStagedPackages, readPublishManifest } =
					await import("../publish.ts");
				const { realpathSync, rmSync } = process.getBuiltinModule("node:fs");
				const cwd = process.cwd();
				// Held through the last npm call, so no build replaces .crust/ between two uploads.
				const lockDir = lockProject(realpathSync(cwd));
				try {
					const stageDir = process.getBuiltinModule("node:path").resolve(cwd, CRUST_DIR);
					const manifest = readPublishManifest(stageDir);
					assertStageMatchesProject(cwd, manifest);

					await publishStagedPackages(
						manifest,
						{
							stageDir,
							tag: flags.tag,
							registry: flags.registry,
							dryRun: flags["dry-run"],
						},
						{ stdout, stderr },
					);
				} finally {
					rmSync(lockDir, { recursive: true, force: true });
				}
			}),
);
