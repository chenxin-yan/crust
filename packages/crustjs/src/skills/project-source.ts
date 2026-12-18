import { artifactPath, BUILD_OUT_DIR_ENV, isCompiledExecutable } from "@crustjs/utils/artifacts";
import { isJsonObject, parseJsonText } from "@crustjs/utils/json";

import type { Scope } from "./agents.ts";
import { SKILLS_ARTIFACT } from "./source.ts";

/** Prefer a project dependency's stable spelling only for this exact shipped directory. */
export function skillLinkRoot(scope: Scope): string {
	const skills = artifactPath(SKILLS_ARTIFACT);
	if (scope !== "project" || isCompiledExecutable()) {
		return skills;
	}
	const pathModule = process.getBuiltinModule("node:path");
	const { existsSync, readFileSync, realpathSync } = process.getBuiltinModule("node:fs");
	let root = pathModule.dirname(skills);
	let location = SKILLS_ARTIFACT;
	if (typeof __CRUST_BUILT__ === "undefined") {
		root = pathModule.resolve(root, "../..");
		location = `.crust/root/${SKILLS_ARTIFACT}`;
		if (process.env[BUILD_OUT_DIR_ENV] || pathModule.join(root, location) !== skills) {
			return skills;
		}
	}
	try {
		const manifest = parseJsonText(readFileSync(pathModule.join(root, "package.json"), "utf8"));
		if (
			!isJsonObject(manifest) ||
			typeof manifest.name !== "string" ||
			!/^(?:@[\w~-][\w.~-]*\/)?[\w~-][\w.~-]*$/.test(manifest.name)
		) {
			return skills;
		}
		// A checkout's last build isn't a shipped artifact unless the package declares it.
		if (
			typeof __CRUST_BUILT__ === "undefined" &&
			!(Array.isArray(manifest.files) && manifest.files.includes(location))
		) {
			return skills;
		}
		for (let dir = process.cwd(); ; dir = pathModule.dirname(dir)) {
			const candidate = pathModule.join(dir, "node_modules", manifest.name);
			if (existsSync(candidate)) {
				const logical = pathModule.join(candidate, location);
				const physical = realpathSync.native(root);
				return realpathSync.native(candidate) === physical &&
					realpathSync.native(logical) === pathModule.join(physical, location)
					? logical
					: skills;
			}
			if (dir === pathModule.dirname(dir)) {
				return skills;
			}
		}
	} catch {
		// An unreadable manifest or unresolvable alias cannot establish package identity.
		return skills;
	}
}
