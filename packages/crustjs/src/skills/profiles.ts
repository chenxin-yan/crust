// These profiles cannot be expressed as one environment variable and a fixed path.
// The registry generator checks these rules against the installed skills package.
export const PROFILE_VARIABLES = [
	"HERMES_HOME",
	"HERMES_DATA_DIR_SUFFIX",
	"OPENCLAW_STATE_DIR",
	"OPENCLAW_HOME",
] as const;

function profilePath(value: string, home: string): string {
	const path = process.getBuiltinModule("node:path");
	if (value === "~") {
		return home;
	}
	if (/^~[/\\]/.test(value)) {
		return path.join(home, ...value.slice(2).split(/[/\\]+/));
	}
	return path.resolve(value);
}

/** Resolve the POSIX profile layout on all platforms, like the generated registry. */
export function profileSkillsDir(
	agent: string,
	home: string,
	env: NodeJS.ProcessEnv,
): string | undefined {
	if (agent === "hermes-agent") {
		const path = process.getBuiltinModule("node:path");
		const override = env.HERMES_HOME?.trim();
		if (!override) {
			return path.join(home, `.hermes${env.HERMES_DATA_DIR_SUFFIX ?? ""}`, "skills");
		}
		// Hermes expands variables before the home prefix and leaves unknown names literal.
		const expanded = override.replaceAll(
			/\$(?:\{([^}]+)\}|(\w+))/g,
			(match, braced: string | undefined, bare: string) => {
				const key = braced ?? bare;
				return Object.hasOwn(env, key) ? (env[key] ?? match) : match;
			},
		);
		return path.join(profilePath(expanded, home), "skills");
	}
	if (agent === "openclaw") {
		const path = process.getBuiltinModule("node:path");
		const root = env.OPENCLAW_HOME?.trim();
		const base = root && root !== "undefined" && root !== "null" ? profilePath(root, home) : home;
		const state = env.OPENCLAW_STATE_DIR?.trim();
		if (state) {
			return path.join(profilePath(state, base), "skills");
		}
		const { existsSync } = process.getBuiltinModule("node:fs");
		const dir = [".openclaw", ".clawdbot", ".moltbot"].find((name) =>
			existsSync(path.join(base, name)),
		);
		return path.join(base, dir ?? ".openclaw", "skills");
	}
	return undefined;
}
