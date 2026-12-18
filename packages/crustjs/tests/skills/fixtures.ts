import { vi } from "vite-plus/test";

import type {
	AnyCommandDefinition,
	ArgDef,
	CommandSectionInput,
	CommandSnapshot,
	FlagDef,
} from "../../src/index.ts";
import { snapshot, Crust, defineCommand } from "../../src/index.ts";
import { AGENTS } from "../../src/skills/agents.generated.ts";

/** The value, or an error that names what was missing. */
export function defined<T>(value: T | null | undefined, what: string): T {
	if (value === null || value === undefined) {
		throw new Error(`Expected ${what}`);
	}
	return value;
}

/** Unsets every variable that relocates an agent's global directory, so the host's do not leak in. */
export function stubAgentOverridesUnset(): void {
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
	return defineCommand(name, meta, (command) => {
		const configured = command
			.args(...(fixture.args ?? []))
			.flags(fixture.flags ?? {})
			.add(...Object.values(fixture.subCommands ?? {}).map(fixtureDefinition));
		return fixture.run ? configured.action(fixture.run) : configured;
	});
}

export async function snapshotFixture(fixture: CommandFixture): Promise<CommandSnapshot> {
	const { name, hidden: _hidden, ...meta } = fixture.meta;
	const root = new Crust(name, meta)
		.args(...(fixture.args ?? []))
		.flags(fixture.flags ?? {})
		.add(...Object.values(fixture.subCommands ?? {}).map(fixtureDefinition));
	return await snapshot(fixture.run ? root.action(fixture.run) : root);
}
