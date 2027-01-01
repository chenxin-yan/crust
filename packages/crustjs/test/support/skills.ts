import { vi } from "vite-plus/test";

import type {
	AnyCommandDefinition,
	AnyCrust,
	ArgDef,
	CommandSectionInput,
	CommandSnapshot,
	FlagDef,
} from "../../src/index.ts";
import { snapshot, defineCommand } from "../../src/index.ts";
import { AGENTS } from "../../src/skills/agents.generated.ts";
import { PROFILE_VARIABLES } from "../../src/skills/profiles.ts";
import { runBuildHooks } from "./build-hooks.ts";

export async function buildArtifacts(app: AnyCrust): Promise<Map<string, string>> {
	const { files, error } = await runBuildHooks(app);
	if (error !== undefined) {
		throw new Error(error);
	}
	return files;
}

/** Unsets every variable that relocates an agent's global directory, so the host's do not leak in. */
export function stubAgentOverridesUnset(): void {
	for (const variable of PROFILE_VARIABLES) {
		vi.stubEnv(variable, undefined);
	}
	for (const row of Object.values(AGENTS)) {
		if (row.length === 5) {
			vi.stubEnv(row[3], undefined);
		}
	}
}

export async function withCwd<T>(dir: string, run: () => Promise<T>): Promise<T> {
	const cwd = vi.spyOn(process, "cwd").mockReturnValue(dir);
	try {
		return await run();
	} finally {
		cwd.mockRestore();
	}
}

/** Runs with `dir` as the home directory (`HOME`, and `USERPROFILE` on Windows). */
export async function withHome<T>(dir: string, run: () => Promise<T>): Promise<T> {
	const saved = { HOME: process.env.HOME, USERPROFILE: process.env.USERPROFILE };
	process.env.HOME = dir;
	process.env.USERPROFILE = dir;
	try {
		return await run();
	} finally {
		for (const [name, value] of Object.entries(saved)) {
			if (value === undefined) {
				delete process.env[name];
			} else {
				process.env[name] = value;
			}
		}
	}
}

export interface CommandFixture {
	meta: {
		name: string;
		description?: string;
		usage?: string;
		examples?: ReadonlyArray<string>;
		hidden?: boolean;
		sections?: ReadonlyArray<CommandSectionInput>;
	};
	args?: ReadonlyArray<ArgDef>;
	flags?: Record<string, FlagDef>;
	run?: () => void;
	subCommands?: Record<string, CommandFixture>;
}

export function makeCommand(opts: CommandFixture): CommandFixture {
	return opts;
}

function fixtureDefinition(fixture: CommandFixture): AnyCommandDefinition {
	const { name, ...meta } = fixture.meta;
	const configured = defineCommand(name, meta)
		.args(...(fixture.args ?? []))
		.flags(fixture.flags ?? {})
		.add(...Object.values(fixture.subCommands ?? {}).map(fixtureDefinition));
	return fixture.run ? configured.action(fixture.run) : configured;
}

export async function snapshotFixture(fixture: CommandFixture): Promise<CommandSnapshot> {
	const { name, hidden: _hidden, ...meta } = fixture.meta;
	const root = defineCommand(name, meta)
		.args(...(fixture.args ?? []))
		.flags(fixture.flags ?? {})
		.add(...Object.values(fixture.subCommands ?? {}).map(fixtureDefinition));
	return await snapshot(fixture.run ? root.action(fixture.run) : root);
}
