import { inspect, isDeepStrictEqual } from "node:util";

import { describe, expect, it } from "vite-plus/test";

import { resolveTypedPath } from "../../src/command/dispatch.ts";
import type { CommandNode } from "../../src/command/node.ts";
import { resolveCommand } from "../../src/command/router.ts";
import type { CommandRoute } from "../../src/command/router.ts";
import { CrustError } from "../../src/errors.ts";
import { parseArgs, validateParsed } from "../../src/parsing/parser.ts";
import type { ArgvParseResult } from "../../src/parsing/parser.ts";
import { applySchemas } from "../../src/parsing/schema.ts";
import { isFlagNegatable } from "../../src/parsing/spellings.ts";
import { parseStructured } from "../../src/parsing/structured.ts";
import type {
	ArgDef,
	FlagDef,
	RunInputPayload,
	RunInputValue,
	ValidatedInput,
} from "../../src/types.ts";
import { defined, makeNode } from "../support/helpers.ts";

// Structured `run()` input and its argv spelling must bind to the same action values.
const SEED = 0x5e_ed;
/** Draws per case before a definition is reported as not encodable on argv. */
const MAX_ENCODE_ATTEMPTS = 100;

/** What a Command Action would receive, without running it. */
interface Bound extends ValidatedInput {
	readonly commandPath: ReadonlyArray<string>;
}

type Attempt =
	| { readonly ok: true; readonly bound: Bound }
	| { readonly ok: false; readonly error: CrustError };

/** Production parse/validation failures are outcomes to compare; anything else is a bug. */
async function bind(
	resolve: () => { route: CommandRoute; parsed: ArgvParseResult },
): Promise<Attempt> {
	try {
		const { route, parsed } = resolve();
		validateParsed(route.command, parsed);
		const { args, flags } = await applySchemas(route.command, parsed);
		return {
			ok: true,
			bound: { commandPath: route.commandPath, args, flags },
		};
	} catch (error) {
		if (error instanceof CrustError) {
			return { ok: false, error };
		}
		throw error;
	}
}

/** Argv binds against an empty environment so `env` flags fall back to `default` like structured input. */
function bindArgv(root: CommandNode, argv: ReadonlyArray<string>): Promise<Attempt> {
	return bind(() => {
		const route = resolveCommand(root, argv);
		return { route, parsed: parseArgs(route.command, route.argv, {}) };
	});
}

function bindStructured(
	root: CommandNode,
	path: ReadonlyArray<string>,
	input: RunInputPayload,
): Promise<Attempt> {
	return bind(() => {
		const route = resolveTypedPath(root, path);
		return { route, parsed: parseStructured(route.command, input) };
	});
}

function describeAttempt(attempted: Attempt): string {
	return attempted.ok
		? inspect(attempted.bound, { depth: null })
		: `${attempted.error.code}: ${attempted.error.message}`;
}

/** One structured input and the argv spelling expected to bind identically. */
interface RoundTripCase {
	readonly input: RunInputPayload;
	readonly argv: ReadonlyArray<string>;
}

/** Bind one case both ways and require the same result. */
async function checkCase(
	root: CommandNode,
	path: ReadonlyArray<string>,
	{ input, argv }: RoundTripCase,
	context: string,
): Promise<void> {
	const fromStructured = await bindStructured(root, path, input);
	const fromArgv = await bindArgv(root, argv);
	const fail = (reason: string): never => {
		throw new Error(
			[
				reason,
				context,
				`path:       ${inspect(path)}`,
				`input:      ${inspect(input, { depth: null })}`,
				`argv:       ${inspect(argv)}`,
				`structured: ${describeAttempt(fromStructured)}`,
				`argv path:  ${describeAttempt(fromArgv)}`,
			].join("\n"),
		);
	};

	if (fromStructured.ok && fromArgv.ok) {
		// Native deep equality compares URLs by value and tolerates cyclic schema output.
		if (!isDeepStrictEqual(fromStructured.bound, fromArgv.bound)) {
			fail("structured and argv binding diverged");
		}
		return;
	}
	if (fromStructured.ok || fromArgv.ok) {
		fail("one path rejected input the other accepted");
	}
	fail("both paths rejected a generated case for built-in definitions");
}

type Random = () => number;

/** mulberry32: small, fast, and deterministic for a 32-bit seed. */
function mulberry32(seed: number): Random {
	let state = seed >>> 0;
	return () => {
		state = (state + 0x6d_2b_79_f5) >>> 0;
		let t = state;
		t = Math.imul(t ^ (t >>> 15), t | 1);
		t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
		return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
	};
}

function int(random: Random, max: number): number {
	return Math.floor(random() * max);
}

function pick<T>(random: Random, pool: ReadonlyArray<T>): T {
	// SAFETY: pools are non-empty literals or choices checked by the argument/flag generators.
	return defined(pool[int(random, pool.length)], "an item in the pool");
}

const STRINGS = [
	"",
	"origin",
	"main",
	"with space",
	"a=b",
	"ünïcödé",
	"42",
	"true",
	"null",
	"-x",
	"--",
];
const PATHS = ["src/index.ts", "./dist", "../shared", "~/projects", "/tmp/out", "a b/c.txt"];
const URLS = ["https://example.com/", "http://localhost:3000/api?x=1", "file:///tmp/a.txt"];
const NUMBERS = [0, 1, 42, 3.5, 0.1, 1e21, -3, -0.5];

function jsonScalar(random: Random): string | number | boolean | null {
	switch (int(random, 4)) {
		case 0:
			return pick(random, STRINGS);
		case 1:
			return pick(random, NUMBERS);
		case 2:
			return random() < 0.5;
		default:
			return null;
	}
}

/** Arrays are frequent on purpose: a JSON array must stay one value, never occurrences. */
function json(random: Random): RunInputValue {
	const shape = int(random, 3);
	if (shape === 0) {
		return jsonScalar(random);
	}
	if (shape === 1) {
		return Array.from({ length: int(random, 4) }, () => jsonScalar(random));
	}
	return { id: jsonScalar(random), tags: [jsonScalar(random)] };
}

/** One generated scalar with the argv token that the production parser binds to the same value. */
interface Encoded {
	readonly value: RunInputValue;
	readonly token: string;
}

function scalar(random: Random, def: ArgDef | FlagDef): Encoded {
	if (def.choices) {
		const value = pick(random, def.choices);
		return { value, token: value };
	}
	switch (def.type ?? "string") {
		case "number":
		case "integer": {
			// The fixture's integers allow -10 to 10.
			const value = pick(random, def.type === "integer" ? [0, 1, -3, 10] : NUMBERS);
			return { value, token: String(value) };
		}
		case "boolean": {
			const value = random() < 0.5;
			return { value, token: String(value) };
		}
		case "path": {
			const value = pick(random, PATHS);
			return { value, token: value };
		}
		case "url": {
			const token = pick(random, URLS);
			return { value: new URL(token), token };
		}
		case "json": {
			const value = json(random);
			return { value, token: JSON.stringify(value) };
		}
		default: {
			const value = pick(random, STRINGS);
			return { value, token: value };
		}
	}
}

function mustSupply(def: ArgDef | FlagDef): boolean {
	return def.required === true && def.default === undefined;
}

function generateArgs(random: Random, defs: ReadonlyArray<ArgDef>) {
	// Null prototype: core accepts a positional named `__proto__`, which plain
	// assignment would turn into a prototype swap instead of an own property.
	const args: Record<string, RunInputValue> = Object.create(null);
	const tokens: Array<string> = [];
	// Structured input rejects positional gaps, so supply a prefix that covers every required arg.
	const lastRequired = defs.findLastIndex(mustSupply);
	const empty = defs.find((def) => def.choices?.length === 0);
	const available = empty ? defs.indexOf(empty) : defs.length;
	if (empty && lastRequired >= available) {
		throw new Error(
			`cannot generate required positional prefix: "${empty.name}" has empty choices`,
		);
	}
	// An empty choice domain can only be omitted, along with all following positionals.
	const supplied = lastRequired + 1 + int(random, available - lastRequired);
	for (const def of defs.slice(0, supplied)) {
		const count = def.variadic ? (mustSupply(def) ? 1 : 0) + int(random, 3) : 1;
		const items = Array.from({ length: count }, () => scalar(random, def));
		// Argv has no word for an empty list, so zero occurrences is omission on both sides.
		if (count === 0) {
			continue;
		}
		args[def.name] = def.variadic
			? items.map((item) => item.value)
			: defined(items[0], "a first item").value;
		tokens.push(...items.map((item) => item.token));
	}
	return { args, tokens };
}

function generateFlags(random: Random, defs: Readonly<Record<string, FlagDef>>) {
	const flags: Record<string, RunInputValue> = Object.create(null);
	const tokens: Array<string> = [];
	const encode = (name: string, def: FlagDef): Encoded => {
		if (def.type === "boolean") {
			// `--no-<name>` is the only argv spelling of false; a flag that is not negatable only says true.
			const value = isFlagNegatable(def) ? random() < 0.5 : true;
			return { value, token: value ? `--${name}` : `--no-${name}` };
		}
		// A `delimiter` splits argv occurrences and drops empty segments, but never touches
		// structured values, so a token containing it (or an empty token) is not equivalent.
		for (let draw = 0; draw < MAX_ENCODE_ATTEMPTS; draw++) {
			const item = scalar(random, def);
			if (
				def.delimiter !== undefined &&
				(item.token === "" || item.token.includes(def.delimiter))
			) {
				continue;
			}
			return { value: item.value, token: `--${name}=${item.token}` };
		}
		throw new Error(
			`could not draw a value for "--${name}" without its delimiter ${inspect(def.delimiter)} after ${MAX_ENCODE_ATTEMPTS} attempts`,
		);
	};
	for (const [name, def] of Object.entries(defs)) {
		if (def.choices?.length === 0) {
			if (mustSupply(def)) {
				throw new Error(`cannot generate required flag "--${name}": choices is empty`);
			}
			continue;
		}
		if (!mustSupply(def) && random() < 0.5) {
			continue;
		}
		const count = def.multiple ? (mustSupply(def) ? 1 : 0) + int(random, 3) : 1;
		const items = Array.from({ length: count }, () => encode(name, def));
		// Zero occurrences is omission on both sides: `[]` would be an empty list.
		if (count === 0) {
			continue;
		}
		flags[name] = def.multiple
			? items.map((item) => item.value)
			: defined(items[0], "a first item").value;
		tokens.push(...items.map((item) => item.token));
	}
	return { flags, tokens };
}

function generateCase(
	random: Random,
	command: CommandNode,
	path: ReadonlyArray<string>,
	reserved: ReadonlySet<string>,
): RoundTripCase {
	const positional = generateArgs(random, command.args);
	const named = generateFlags(random, command.effectiveFlags);
	// A dash-led positional would parse as a flag, and a reserved first positional would route
	// into a subcommand; after `--` both are operands.
	const [first] = positional.tokens;
	const separated =
		positional.tokens.some((token) => token.startsWith("-")) ||
		(first !== undefined && reserved.has(first));

	const input: RunInputPayload = { args: positional.args, flags: named.flags };
	const argv = separated
		? [...path, ...named.tokens, "--", ...positional.tokens]
		: [...path, ...positional.tokens, ...named.tokens];
	return { input, argv };
}

async function roundTrip(
	root: CommandNode,
	path: ReadonlyArray<string>,
	runs: number,
): Promise<void> {
	if (runs < 1) {
		throw new Error("A round trip needs at least one case");
	}
	const { command } = resolveTypedPath(root, path);
	const reserved = new Set(
		[...command.children.byName.values()].flatMap(({ name, meta }) => [
			name,
			...(meta.aliases ?? []),
		]),
	);

	const random = mulberry32(SEED);
	for (let index = 0; index < runs; index++) {
		await checkCase(
			root,
			path,
			generateCase(random, command, path, reserved),
			`seed ${SEED}, case ${index + 1} of ${runs}`,
		);
	}
}

/** Every built-in shape the generator derives from a definition, behind an aliased subcommand. */
function fixture(): CommandNode {
	const remoteAdd = makeNode({
		meta: "remote-add",
		args: [
			{ name: "name", type: "string", required: true },
			{ name: "count", type: "number", required: true },
			{ name: "payload", type: "json" },
			{ name: "mode", type: "string", choices: ["safe", "fast"], default: "safe" },
			{ name: "files", type: "path", variadic: true },
		],
		flags: {
			fetch: { type: "boolean", negatable: true },
			quiet: { type: "boolean", multiple: true },
			jobs: { type: "integer", min: -10, max: 10 },
			tag: { type: "string", multiple: true },
			config: { type: "json" },
			offset: { type: "number", default: 7 },
			level: { type: "string", choices: ["debug", "info"], required: true },
			upstream: { type: "url" },
			out: { type: "path", default: "./dist" },
			flag: { type: "boolean", required: true },
		},
		run: () => {},
	});
	remoteAdd.meta.aliases = ["ra"];
	return makeNode({ meta: "git", subCommands: { "remote-add": remoteAdd } });
}

describe("structured/argv round trip", () => {
	it("binds every generated built-in case identically, through the canonical name and an alias", async () => {
		const root = fixture();
		await roundTrip(root, ["remote-add"], 300);
		await roundTrip(root, ["ra"], 20);
		expect(await bindArgv(root, ["ra", "origin", "1", "--level=info", "--flag"])).toMatchObject({
			ok: true,
			bound: { commandPath: ["git", "remote-add"] },
		});
	});

	it("binds prototype-named positionals, aliases, and flags as own properties", async () => {
		const serve = makeNode({
			meta: "serve",
			args: [{ name: "__proto__", type: "string", required: true }],
			flags: { hasOwnProperty: { type: "number" } },
			run: () => {},
		});
		serve.meta.aliases = ["constructor"];
		const root = makeNode({ meta: "cli", subCommands: { serve } });
		await roundTrip(root, ["serve"], 25);
		await roundTrip(root, ["constructor"], 25);
		const result = await bindArgv(root, ["constructor", "origin", "--hasOwnProperty=3"]);
		if (!result.ok) {
			throw result.error;
		}
		expect(result.bound).toStrictEqual({
			commandPath: ["cli", "serve"],
			args: { ["__proto__"]: "origin" },
			flags: { hasOwnProperty: 3 },
		});
	});
});
