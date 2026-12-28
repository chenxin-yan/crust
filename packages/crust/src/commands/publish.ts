import { defineCommand } from "crustjs";

import { measureCommand } from "../telemetry.ts";

export const publishCommand = defineCommand("publish", {
	description: "Publish the npm packages staged in .crust/ by crust build",
})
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
	.action(async ({ flags, stdout, stderr, signal }) => {
		const measurements = measureCommand(signal);
		measurements.dryRun = flags["dry-run"];
		measurements.stage = "publish";
		// Loaded on use, so `crust --help` does not load the publish code.
		const { lockProject } = await import("../build.ts");
		const { CRUST_DIR } = await import("../distribute.ts");
		const { assertStageMatchesProject, publishStagedPackages, readPublishManifest } =
			await import("../publish.ts");
		const { isErrnoException } = await import("@crustjs/utils/error");
		const { realpathSync, rmSync } = process.getBuiltinModule("node:fs");
		const cwd = process.cwd();
		const project = realpathSync(cwd);
		// Held through the last npm call, so no build replaces .crust/ between two uploads.
		// A dry run uploads nothing, so it needs neither the lock nor a writable project.
		let lockDir: string | undefined;
		try {
			lockDir = flags["dry-run"] ? undefined : lockProject(project);
		} catch (error) {
			if (!isErrnoException(error) || !["EACCES", "EPERM", "EROFS"].includes(error.code ?? "")) {
				throw error;
			}
			throw new Error(
				`crust publish needs to create ${CRUST_DIR}.lock in ${project} while it uploads, so no build replaces ${CRUST_DIR}/ in between, but cannot write there (${error.code}).`,
				{ cause: error },
			);
		}
		try {
			const stageDir = process.getBuiltinModule("node:path").resolve(cwd, CRUST_DIR);
			const manifest = readPublishManifest(stageDir);
			measurements.publish = { runtime: manifest.runtime, artifact: manifest.artifact };
			assertStageMatchesProject(cwd, manifest);

			await publishStagedPackages(
				manifest,
				{
					stageDir,
					tag: flags.tag,
					registry: flags.registry,
					dryRun: flags["dry-run"],
					onRegistry: () => {
						measurements.stage = "registry";
					},
				},
				{ stdout, stderr },
			);
			measurements.stage = "publish";
		} finally {
			if (lockDir !== undefined) {
				rmSync(lockDir, { recursive: true, force: true });
			}
		}
	});
