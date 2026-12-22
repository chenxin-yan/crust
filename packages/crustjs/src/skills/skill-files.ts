import { resolvePathLike } from "@crustjs/utils/path";

import { defineExtension } from "../api/extension.ts";
import type { BuildArtifacts, ExtensionBuildContext, ExtensionFactory } from "../api/extension.ts";
import type { NoKeys } from "../types.ts";
import { renderSkills } from "./build.ts";
import { SKILLS } from "./id.ts";
import { SKILLS_ARTIFACT } from "./source.ts";
import type { SkillFilesOptions } from "./types.ts";

/**
 * `options` with its `extras` resolved against the working directory, for `skills()` and
 * `skillFiles()` to call as they are called. A built CLI never reads `extras`, so each calls it
 * behind the same `__CRUST_BUILT__` test as its build hook, and a bundle drops it.
 */
export function withResolvedExtras<O extends SkillFilesOptions>(options: O): O {
	return options.extras === undefined
		? options
		: { ...options, extras: options.extras.map((extra) => resolvePathLike(extra)) };
}

/** The build hook of `skills()` and `skillFiles()`: the generated skill and authored `extras` under `skills/`. */
export async function buildSkillFiles(
	options: SkillFilesOptions,
	context: ExtensionBuildContext,
): Promise<BuildArtifacts> {
	const files = await renderSkills(options.generated === false ? undefined : context.snapshot, {
		version: context.snapshot.meta.version,
		name: options.name,
		description: options.description,
		extras: options.extras,
	});
	const pathModule = process.getBuiltinModule("node:path");
	return files.map((file) => ({
		path: pathModule.join(SKILLS_ARTIFACT, file.path),
		content: file.content,
	}));
}

/**
 * Adds only the build hook of `skills()`: `crust build` writes the generated skill and authored
 * `extras` under `skills/`, without adding a command, link repair, or a help section. Use it
 * when another tool manages the links. It shares the id of `skills()`, so `only: [skillFiles]`
 * targets the skills renderer. Registering both on one app is a duplicate id error.
 */
export const skillFiles: ExtensionFactory<
	[options?: SkillFilesOptions],
	NoKeys,
	[],
	NoKeys,
	[],
	never,
	NoKeys,
	NoKeys,
	typeof SKILLS,
	"root"
> = /* @__PURE__ */ (() =>
	defineExtension(SKILLS, { scope: "root" }).factory((extension, options = {}) => {
		// `crust build` runs build hooks from source; the `typeof` test lets a Crust-built
		// bundle fold this and drop the skill renderer. A conditional, not an early return, which a
		// bundler does not follow.
		const authored = typeof __CRUST_BUILT__ !== "undefined" ? options : withResolvedExtras(options);
		return typeof __CRUST_BUILT__ !== "undefined"
			? extension
			: extension.build((context) => buildSkillFiles(authored, context));
	}))();
