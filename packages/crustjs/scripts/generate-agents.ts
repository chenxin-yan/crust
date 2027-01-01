// Writes src/skills/agents.generated.ts from the agent registry of the `skills` package
// (a devDependency, never shipped). `--check` exits 1 instead when the file differs.
//   node scripts/generate-agents.ts [--check]
//
// Each snapshot runs in a child process with an empty environment, so nothing from this machine
// leaks in. The child records every environment variable `skills` reads; each one is then set to
// a sentinel directory in another child, and an agent whose global directory moves under it gets
// that variable as its override. For multi-variable profiles, verify the runtime resolver instead.
import { execFile, execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import os from "node:os";
import { dirname, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

import { PROFILE_VARIABLES, profileSkillsDir } from "../src/skills/profiles.ts";

const REGENERATE_COMMAND = "pnpm --filter crustjs run generate:agents";
const OUTPUT = fileURLToPath(new URL("../src/skills/agents.generated.ts", import.meta.url));
const SENTINEL_HOME = resolve("/crust-generate-agents-home");
const SNAPSHOT_FLAG = "--snapshot";
const RESULT_PREFIX = "AGENTS_SNAPSHOT ";

interface AgentSnapshot {
	id: string;
	name: string;
	projectSkillsDir: string;
	globalSkillsDir: string | null;
}

interface Snapshot {
	version: string;
	agents: Array<AgentSnapshot>;
	reads: Array<string>;
}

/** Child mode: `--snapshot [NAME VALUE]` prints the registry and the variables read for it. */
async function snapshot(variable?: string, value?: string): Promise<void> {
	// Assigned here, not in the spawn environment, so Node's own startup never sees them.
	process.env.HOME = SENTINEL_HOME;
	process.env.USERPROFILE = SENTINEL_HOME;
	if (variable !== undefined) {
		process.env[variable] = value;
	}
	// The snapshot is the POSIX layout on every host; `skills` reads `os.platform()` for Reasonix.
	Object.defineProperty(process, "platform", { value: "linux" });
	os.platform = () => "linux";
	// Named `node:os` imports (`import { platform } from "os"`) see the replacement only after this.
	syncBuiltinESMExports();
	const reads = new Set<string>();
	const record = (name: string | symbol) => {
		if (typeof name === "string") {
			reads.add(name);
		}
	};
	process.env = new Proxy(process.env, {
		get: (target, name) => (typeof name === "string" ? (record(name), target[name]) : undefined),
		// Written on the target: a write through the proxy defines a descriptor `process.env` rejects.
		set: (target, name, written) => {
			if (typeof name === "string") {
				target[name] = String(written);
			}
			return true;
		},
		has: (target, name) => (record(name), name in target),
		getOwnPropertyDescriptor: (target, name) => (
			record(name),
			Object.getOwnPropertyDescriptor(target, name)
		),
	});
	const { getSupportedAgents, version } = await import("skills");
	const agents = getSupportedAgents()
		.filter((agent) => agent.id !== "universal")
		.map(({ id, name, projectSkillsDir, globalSkillsDir }) => ({
			id,
			name,
			projectSkillsDir,
			globalSkillsDir,
		}));
	const result: Snapshot = { version, agents, reads: [...reads].toSorted() };
	console.log(RESULT_PREFIX + JSON.stringify(result));
}

async function runSnapshot(variable?: string, value?: string): Promise<Snapshot> {
	const args = [...process.execArgv, import.meta.filename, SNAPSHOT_FLAG];
	if (variable !== undefined && value !== undefined) {
		args.push(variable, value);
	}
	// Empty but for what Windows needs to start Node at all.
	const env = process.env.SystemRoot ? { SystemRoot: process.env.SystemRoot } : {};
	const { stdout } = await promisify(execFile)(process.execPath, args, {
		env,
		timeout: 20_000,
		maxBuffer: 16 * 1024 * 1024,
	});
	const probe = variable ? ` with ${variable}` : "";
	const line = stdout.split("\n").find((text) => text.startsWith(RESULT_PREFIX));
	if (!line) {
		throw new Error(`No snapshot from the child process${probe}.`);
	}
	const parsed: unknown = JSON.parse(line.slice(RESULT_PREFIX.length));
	if (
		typeof parsed !== "object" ||
		parsed === null ||
		!("version" in parsed) ||
		typeof parsed.version !== "string" ||
		!("reads" in parsed) ||
		!Array.isArray(parsed.reads) ||
		!parsed.reads.every((name): name is string => typeof name === "string") ||
		!("agents" in parsed) ||
		!Array.isArray(parsed.agents) ||
		!parsed.agents.every(isAgentSnapshot)
	) {
		throw new Error(`Invalid snapshot from the child process${probe}.`);
	}
	return { version: parsed.version, agents: parsed.agents, reads: parsed.reads };
}

/** One row of the registry as `snapshot()` prints it. */
function isAgentSnapshot(value: unknown): value is AgentSnapshot {
	return (
		typeof value === "object" &&
		value !== null &&
		"id" in value &&
		typeof value.id === "string" &&
		"name" in value &&
		typeof value.name === "string" &&
		"projectSkillsDir" in value &&
		typeof value.projectSkillsDir === "string" &&
		"globalSkillsDir" in value &&
		(value.globalSkillsDir === null || typeof value.globalSkillsDir === "string")
	);
}

function posixRelative(dir: string, root: string): string | undefined {
	if (dir === root) {
		return "";
	}
	if (!dir.startsWith(root + sep)) {
		return undefined;
	}
	return dir
		.slice(root.length + 1)
		.split(sep)
		.join("/");
}

async function generate(): Promise<{ version: string; source: string }> {
	const baseline = await runSnapshot();
	const variables = [...new Set([...baseline.reads, ...PROFILE_VARIABLES])].filter(
		(name) => name !== "HOME" && name !== "USERPROFILE",
	);
	const probes = await Promise.all(
		variables.map(async (variable) => {
			const value =
				variable === "HERMES_DATA_DIR_SUFFIX"
					? "-work"
					: resolve(`/crust-generate-agents-env/${variable}`);
			return { variable, value, snapshot: await runSnapshot(variable, value) };
		}),
	);

	const overrides = new Map<string, { variable: string; rest: string }>();
	for (const { variable, value, snapshot: probe } of probes) {
		// Annotated so a call narrows like a throw.
		const fail: (agent: string, what: string) => never = (agent, what) => {
			throw new Error(
				`${variable} changes agent "${agent}" in a way the snapshot cannot record: ${what}.`,
			);
		};
		const baseIds = new Set(baseline.agents.map((agent) => agent.id));
		const probeIds = new Set(probe.agents.map((agent) => agent.id));
		for (const id of baseIds.symmetricDifference(probeIds)) {
			fail(id, baseIds.has(id) ? "it disappears" : "it appears");
		}
		// Each probe agent with the baseline agent at its index, which must be the same agent.
		const pairs = probe.agents.map((agent, index) => {
			const base = baseline.agents[index];
			if (base?.id !== agent.id) {
				fail("*", "the agent order changes");
			}
			return { agent, base };
		});
		for (const { agent, base } of pairs) {
			if (agent.name !== base.name) {
				fail(agent.id, "its name changes");
			}
			if (agent.projectSkillsDir !== base.projectSkillsDir) {
				fail(agent.id, `its project directory becomes "${agent.projectSkillsDir}"`);
			}
			const profile = profileSkillsDir(agent.id, SENTINEL_HOME, { [variable]: value });
			if (profile !== undefined) {
				if (agent.globalSkillsDir !== profile) {
					fail(agent.id, `expected "${profile}", got "${agent.globalSkillsDir}"`);
				}
				continue;
			}
			if (agent.globalSkillsDir === base.globalSkillsDir) {
				continue;
			}
			const rest =
				agent.globalSkillsDir === null ? undefined : posixRelative(agent.globalSkillsDir, value);
			if (rest === undefined || base.globalSkillsDir === null) {
				fail(agent.id, `its global directory becomes "${agent.globalSkillsDir}"`);
			}
			const existing = overrides.get(agent.id);
			if (existing) {
				fail(agent.id, `it already follows ${existing.variable}`);
			}
			overrides.set(agent.id, { variable, rest });
		}
	}

	const entries = baseline.agents
		.map((agent) => {
			const globalSkillsDir =
				agent.globalSkillsDir === null ? null : posixRelative(agent.globalSkillsDir, SENTINEL_HOME);
			if (globalSkillsDir === undefined) {
				throw new Error(
					`Agent "${agent.id}": global skills directory "${agent.globalSkillsDir}" is not under the home directory, so it cannot be recorded portably.`,
				);
			}
			const override = overrides.get(agent.id);
			const row = [agent.name, agent.projectSkillsDir, globalSkillsDir];
			return {
				id: agent.id,
				row: override ? [...row, override.variable, override.rest] : row,
			};
		})
		.toSorted((a, b) => (a.id < b.id ? -1 : 1));

	const license = readFileSync(
		join(dirname(fileURLToPath(import.meta.resolve("skills/package.json"))), "LICENSE"),
		"utf8",
	);
	const notice = readFileSync(new URL("../SKILLS-LICENSE.txt", import.meta.url), "utf8");
	if (notice.replaceAll("\r\n", "\n") !== license.replaceAll("\r\n", "\n")) {
		throw new Error("Review the new skills/LICENSE and update SKILLS-LICENSE.txt.");
	}
	const copyright = license.match(/^Copyright .+$/m)?.[0];
	if (!copyright) {
		throw new Error("skills/LICENSE has no copyright line.");
	}

	const source = `// Generated from the agent registry of skills@${baseline.version} (https://github.com/vercel-labs/skills).
// skills is MIT licensed: ${copyright}
// Do not edit; regenerate with \`${REGENERATE_COMMAND}\`.

/** Every agent id, in the order of {@link AGENTS}. */
export const AGENT_IDS = [
${entries.map(({ id }) => `\t${JSON.stringify(id)},`).join("\n")}
] as const;

/**
 * Agent id: [label, project skills dir, global skills dir under the home directory or \`null\`],
 * then, for simple overrides, [variable, path under it]. See profiles.ts for multi-variable profiles.
 */
export const AGENTS = ${JSON.stringify(Object.fromEntries(entries.map(({ id, row }) => [id, row])))} as const;
`;
	const formatted = execFileSync(
		process.execPath,
		[fileURLToPath(import.meta.resolve("vite-plus/bin")), "fmt", "--stdin-filepath", OUTPUT],
		{ cwd: import.meta.dirname, input: source, encoding: "utf8", timeout: 30_000 },
	);
	return { version: baseline.version, source: formatted };
}

if (process.argv[2] === SNAPSHOT_FLAG) {
	await snapshot(process.argv[3], process.argv[4]);
} else {
	const { version, source } = await generate();
	if (process.argv.includes("--check")) {
		// A Windows checkout may have CRLF line endings.
		if (readFileSync(OUTPUT, "utf8").replaceAll("\r\n", "\n") !== source) {
			console.error(
				`src/agents.generated.ts does not match skills@${version}. Run \`${REGENERATE_COMMAND}\`.`,
			);
			process.exit(1);
		}
	} else {
		writeFileSync(OUTPUT, source);
	}
}
