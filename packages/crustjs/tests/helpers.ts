import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join, resolve } from "node:path";

import { isJsonObject, parseJsonText } from "@crustjs/utils/json";
import type { JsonObject } from "@crustjs/utils/json";

import type { AnyCrust } from "../src/command/crust.ts";
import { execute } from "../src/command/execute-invocation.ts";
import type { CommandAction, CommandNode } from "../src/command/node.ts";
import { createCommandNode, registerFlag } from "../src/command/node.ts";
import type { RunOutcome } from "../src/command/typed-run.ts";
import type { ArgsDef, CommandMeta, CommandValues, FlagsDef, OutputSink } from "../src/types.ts";

/** The value, or an error that names what was missing. */
export function defined<T>(value: T | null | undefined, what: string): T {
	if (value === null || value === undefined) {
		throw new Error(`Expected ${what}`);
	}
	return value;
}

/** The message of a thrown `Error`; any other thrown value is thrown again. */
export function messageOf(error: unknown): string {
	if (!(error instanceof Error)) {
		throw error;
	}
	return error.message;
}

export type RuntimeBag = Readonly<Record<string, Promise<unknown>>>;

/** A Context bag as the runtime has it: the types hide the Contexts a callback has not declared or cannot read yet. */
export function bagOf(bag: RuntimeBag): RuntimeBag {
	return bag;
}

/** Runtime-only keys, without augmenting every other test's command definitions. */
export function extraValues(fields: CommandValues): object {
	return fields;
}

/** Keys for `.owns()` that only a package's augmentation would declare. */
export function extraKeys(...keys: Array<string>): Array<never> {
	// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the fixture supplies keys only a consumer would declare
	return keys as Array<never>;
}

/** Parse JSON text that holds an object. */
export function parseJsonObject(text: string): JsonObject {
	const parsed = parseJsonText(text);
	if (!isJsonObject(parsed)) {
		throw new Error(`Expected a JSON object, got ${text}`);
	}
	return parsed;
}

/** What survives JSON, which `structuredClone` does not model: `value` serialized and parsed back. */
export function throughJson(value: unknown): JsonObject {
	return parseJsonObject(JSON.stringify(value));
}

export type Expect<T extends true> = T;
export type Equal<A, B> =
	// oxlint-disable-next-line typescript/no-unnecessary-type-parameters -- the type-equality idiom compares two generic signatures, each with its own probe `T`
	(<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;

export type Repeat<
	Count extends number,
	Prefix extends string,
	Definition extends object,
	Definitions extends ReadonlyArray<object> = [],
> = Definitions["length"] extends Count
	? Definitions
	: Repeat<
			Count,
			Prefix,
			Definition,
			readonly [...Definitions, Definition & { readonly name: `${Prefix}${Definitions["length"]}` }]
		>;

export function makeNode<
	const A extends ArgsDef = ArgsDef,
	const F extends FlagsDef = FlagsDef,
>(config: {
	meta: string | CommandMeta;
	args?: A;
	flags?: F;
	subCommands?: Record<string, CommandNode>;
	run?: CommandAction;
}): CommandNode & { args: A; effectiveFlags: F } {
	const meta = typeof config.meta === "string" ? { name: config.meta } : config.meta;
	const node = createCommandNode(meta.name);
	if (meta.description) {
		node.meta.description = meta.description;
	}
	if (meta.usage) {
		node.meta.usage = meta.usage;
	}
	if (config.flags) {
		for (const [name, def] of Object.entries(config.flags)) {
			registerFlag(node, name, def, "local");
		}
	}
	if (config.args) {
		node.args = [...config.args];
	}
	if (config.subCommands) {
		node.subCommands = { ...config.subCommands };
	}
	if (config.run) {
		node.run = config.run;
	}
	// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the fixture copies config.args and config.flags into the returned node above, which its type does not record
	return node as CommandNode & { args: A; effectiveFlags: F };
}

/**
 * Build the utils and core dist that smoke tests consume, when missing. Never
 * rebuild an existing dist: sibling packages' tests import it in parallel, and a
 * rebuild races them. In `pnpm run test`, core's test:task depends on its
 * build:task; this fallback only serves a direct `vp test` on a fresh checkout.
 */
export function ensureDist(): void {
	const corePkg = resolve(import.meta.dirname, "..");
	// Core dist imports utils dist, so both must exist.
	for (const [pkg, marker] of [
		[resolve(corePkg, "../utils"), "dist/artifacts.js"],
		[corePkg, "dist/index.d.ts"],
	] as const) {
		if (existsSync(join(pkg, marker))) {
			continue;
		}
		const build = spawnSync("bun", ["run", "build"], { cwd: pkg, timeout: 120_000 });
		if (build.status !== 0) {
			throw new Error(
				`${pkg} build failed:\n${build.stdout.toString()}\n${build.stderr.toString()}`,
			);
		}
	}
}

/** An `execute()` output sink collecting each write without one final newline, as the line `stdout(text)` wrote. */
export function lineSink(lines: Array<string>): OutputSink {
	return {
		write: (chunk) =>
			void lines.push(
				(typeof chunk === "string" ? chunk : new TextDecoder().decode(chunk)).replace(/\n$/, ""),
			),
	};
}

export interface RunResult {
	stdout: string;
	stderr: string;
	exitCode: number;
}

export async function unwrap<Result>(
	pending: Promise<RunOutcome<Result>>,
): Promise<Exclude<RunOutcome<Result>, { status: "failed" }>> {
	const outcome = await pending;
	if (outcome.status === "failed") {
		throw outcome.error;
	}
	return outcome;
}

/**
 * Execute a Crust builder with the given argv and capture all output.
 *
 * Usage:
 *   const result = await executeCrust(myApp, ["--flag", "value"]);
 *   expect(result.stdout).toContain("expected output");
 *   expect(result.exitCode).toBe(0);
 */
export async function executeCrust(builder: AnyCrust, argv?: Array<string>): Promise<RunResult> {
	const stdoutChunks: Array<string> = [];
	const stderrChunks: Array<string> = [];
	let exitCode = 0;
	const originalExitCode = process.exitCode;

	try {
		exitCode = await execute(builder, {
			argv,
			io: { stdout: lineSink(stdoutChunks), stderr: lineSink(stderrChunks) },
		});
	} finally {
		process.exitCode = originalExitCode ?? 0;
	}

	return {
		stdout: stdoutChunks.join("\n"),
		stderr: stderrChunks.join("\n"),
		exitCode,
	};
}
