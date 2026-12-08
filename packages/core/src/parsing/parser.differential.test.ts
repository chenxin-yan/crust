import { parseArgs as nodeParseArgs } from "node:util";
import type { ParseArgsOptionDescriptor } from "node:util";

import { describe, expect, it } from "vite-plus/test";

import { defined, makeNode } from "../../tests/helpers.ts";
import { CrustError } from "../errors.ts";
import type { CommandValues, FlagDef, FlagsDef } from "../types.ts";
import { parseArgs } from "./parser.ts";

// ────────────────────────────────────────────────────────────────────────────
// Differential test — Crust's argv tokenizer against `node:util.parseArgs`
// (strict, `allowNegative`), the reference it replaced. Random flag specs and
// argv from a fixed seed, plus hand-picked edge cases, must produce the same
// canonical values, positionals, and errors in Crust's wording.
//
// The oracle adds what parseArgs cannot express: opt-in negation (`--no-x`
// for a boolean that is not negatable is an error at its argv position), the
// hint after "does not take a value", `-v=1` naming the boolean short `-v`
// where parseArgs reads `=` as another short, and canonical names for aliases.
// Intentional differences, kept out of the generated inputs:
// - Shorts are one code point (`-😀`); parseArgs splits clusters by UTF-16 unit.
// - Bun's parseArgs names an unknown short `z` instead of `-z`; Crust always
//   uses Node's form, which is what this oracle (run on Node) reports.
// - `--=a=b` names the flag `=a`, where parseArgs names it the empty string.
// - `-` inside a cluster is an unknown short. parseArgs expands `-v-x` to
//   `-v --` and `-x`, silently turning the rest of argv into operands.
// ────────────────────────────────────────────────────────────────────────────

type Outcome =
	| {
			flags: CommandValues;
			positionals: ReadonlyArray<string>;
	  }
	| { error: string; details: unknown };

/** What the oracle holds for one flag: unset, a value, or each occurrence of a `multiple` flag. */
type OracleValue = boolean | string | undefined | Array<boolean | string | undefined>;

interface Spelling {
	canonical: string;
	def: FlagDef;
	short: boolean;
}

function spellingTable(flags: FlagsDef): Map<string, Spelling> {
	const table = new Map<string, Spelling>();
	for (const [canonical, def] of Object.entries(flags)) {
		for (const spelling of [canonical, ...(def.aliases ?? [])]) {
			table.set(spelling, { canonical, def, short: false });
		}
		if (def.short) {
			table.set(def.short, { canonical, def, short: true });
		}
	}
	return table;
}

function crustOutcome(flags: FlagsDef, argv: Array<string>): Outcome {
	let failure: unknown;
	try {
		const parsed = parseArgs(makeNode({ meta: "t", flags }), argv, {});
		return { flags: parsed.flags, positionals: parsed.excessArgs };
	} catch (error) {
		failure = error;
	}
	if (!(failure instanceof CrustError)) {
		throw failure;
	}
	expect(failure.code).toBe("PARSE");
	return { error: failure.message, details: failure.details };
}

function negatable(def: FlagDef): boolean {
	return def.type === "boolean" && (def.default === true || def.negatable === true);
}

function oracleOutcome(flags: FlagsDef, argv: Array<string>): Outcome {
	const spellings = spellingTable(flags);
	const options: Record<string, ParseArgsOptionDescriptor> = {};
	for (const [spelling, { canonical, def, short }] of spellings) {
		if (short) {
			continue;
		}
		const option: ParseArgsOptionDescriptor = {
			type: def.type === "boolean" ? "boolean" : "string",
			multiple: def.multiple === true,
		};
		if (spelling === canonical && def.short) {
			option.short = def.short;
		}
		options[spelling] = option;
	}
	const config = { options, allowPositionals: true, allowNegative: true, tokens: true } as const;

	try {
		// Tokenizing does not depend on `strict`; the strict run checks every token before the negation.
		const loose = nodeParseArgs({ ...config, args: argv, strict: false }).tokens;
		for (const [position, token] of loose.entries()) {
			if (token.kind !== "option") {
				continue;
			}
			if (token.rawName === "-=") {
				// Crust names the boolean short before `=` (`-v=1`); parseArgs reads `=` as another short.
				const cluster = loose
					.slice(0, position)
					.filter((prior) => prior.kind === "option" && prior.index === token.index);
				const previous = cluster.at(-1);
				if (
					previous?.kind !== "option" ||
					cluster.some((prior) => prior.kind !== "option" || !spellings.has(prior.name))
				) {
					continue;
				}
				nodeParseArgs({ ...config, args: argv.slice(0, token.index), strict: true });
				return {
					error: `Flag "${previous.rawName}" does not take a value.`,
					details: {
						flag: defined(spellings.get(previous.name), `the spelling ${previous.name}`).canonical,
						reason: "unexpected-value",
					},
				};
			}
			if (!token.rawName.startsWith("--no-")) {
				continue;
			}
			const base = spellings.get(token.rawName.slice("--no-".length));
			if (!base || base.short || base.def.type !== "boolean" || negatable(base.def)) {
				continue;
			}
			nodeParseArgs({ ...config, args: argv.slice(0, token.index), strict: true });
			return {
				error: `Flag "--${base.canonical}" does not support negation ("${token.rawName}")`,
				details: undefined,
			};
		}

		const { tokens } = nodeParseArgs({ ...config, args: argv, strict: true });
		const values: Record<string, OracleValue> = Object.fromEntries(
			Object.keys(flags).map((name) => [name, undefined]),
		);
		const positionals: Array<string> = [];
		for (const token of tokens) {
			if (token.kind === "option-terminator") {
				continue;
			}
			if (token.kind === "positional") {
				positionals.push(token.value);
			} else {
				const { canonical, def } = defined(spellings.get(token.name), `the spelling ${token.name}`);
				const value = def.type === "boolean" ? !token.rawName.startsWith("--no-") : token.value;
				const existing = values[canonical];
				values[canonical] = def.multiple
					? [...(Array.isArray(existing) ? existing : []), value]
					: value;
			}
		}
		return { flags: values, positionals };
	} catch (error) {
		if (!(error instanceof Error)) {
			throw error;
		}
		const unknown = /^Unknown option '(.*?)'\./.exec(error.message)?.[1];
		if (unknown !== undefined) {
			return {
				error: `Unknown flag "${unknown}"`,
				details: { flag: unknown.replace(/^--?/, ""), reason: "unknown-flag" },
			};
		}
		const invalid =
			/^Option '(?:-., )?-{1,2}(.+?)(?: <value>)?' (argument missing|argument is ambiguous|does not take an argument)/.exec(
				error.message,
			);
		if (!invalid) {
			throw error;
		}
		const [, spelling = "", problem] = invalid;
		const { canonical: flag, def } = defined(spellings.get(spelling), `the spelling ${spelling}`);
		if (problem === "does not take an argument") {
			const hint = negatable(def)
				? `write --${flag} or --no-${flag}`
				: `write --${flag}, or leave it out`;
			return {
				error: `Flag "--${flag}" does not take a value; ${hint}`,
				details: { flag, reason: "unexpected-value" },
			};
		}
		const hint =
			problem === "argument is ambiguous"
				? `; to pass a value starting with "-", write --${flag}=<value>`
				: "";
		return {
			error: `Missing value for flag "--${flag}"${hint}`,
			details: { flag, reason: "missing-value" },
		};
	}
}

// ────────────────────────────────────────────────────────────────────────────
// Generators
// ────────────────────────────────────────────────────────────────────────────

/** mulberry32: a small seeded PRNG, so failures reproduce. */
function seeded(seed: number): () => number {
	return () => {
		seed = (seed + 0x6d_2b_79_f5) | 0;
		let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
		t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
		return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
	};
}

// Disjoint pools keep spellings unique; single-character names and aliases are reachable as `-q`/`-r`.
const NAMES = ["alpha", "beta", "q", "gamma"];
const SHORTS = ["a", "b", "c", "d"];
const ALIASES = ["al", "be", "r"];
const VALUES = ["v", "", "-", "-x", "--y", "--", "=", "a=b", "-a"];

interface SharedFields {
	short?: string;
	aliases?: Array<string>;
}

function generateFlags(random: () => number): FlagsDef {
	const pick = <T>(items: Array<T>) =>
		defined(items.splice(Math.floor(random() * items.length), 1)[0], "an item to pick");
	const names = [...NAMES];
	const shorts = [...SHORTS];
	const aliases = [...ALIASES];
	const flags: FlagsDef = {};
	for (let count = 1 + Math.floor(random() * names.length); count > 0; count--) {
		// Every `random()` call keeps its place, so the seed generates the same specs.
		const shared: SharedFields = {};
		if (random() < 0.6) {
			shared.short = pick(shorts);
		}
		if (aliases.length > 0 && random() < 0.4) {
			shared.aliases = [pick(aliases)];
		}
		const multiple = random() < 0.3 ? { multiple: true as const } : {};
		const name = pick(names);
		if (random() < 0.5) {
			flags[name] =
				random() < 0.3
					? { type: "boolean", ...shared, ...multiple }
					: { type: "boolean", ...shared, ...multiple, negatable: true };
		} else {
			flags[name] = { type: "string", ...shared, ...multiple };
		}
	}
	return flags;
}

function generateArgv(random: () => number, flags: FlagsDef): Array<string> {
	const pick = <T>(items: ReadonlyArray<T>) =>
		defined(items[Math.floor(random() * items.length)], "an item to pick");
	const longs = [...Object.keys(flags), ...Object.values(flags).flatMap((d) => d.aliases ?? [])];
	// Shorts include long spellings of one character, unknown `z`, and a stray `=`.
	const shorts = [...longs.filter((s) => s.length === 1), ...SHORTS, "z", "="];
	const long = () => pick([...longs, "zz", ...SHORTS]);
	const cluster = () =>
		Array.from({ length: 1 + Math.floor(random() * 3) }, () => pick(shorts)).join("");
	const tokens = [
		() => `--${long()}`,
		() => `--${long()}=${pick(VALUES)}`,
		() => `--no-${long()}`,
		() => `--no-${long()}=${pick(VALUES)}`,
		() => `-${cluster()}`,
		// Inline values for value-taking shorts; a leading `-` would hit the cluster difference above.
		() => `-${cluster()}${pick(VALUES.filter((value) => !value.startsWith("-")))}`,
		() => "--",
		() => pick(VALUES),
		() => "p",
	];
	return Array.from({ length: Math.floor(random() * 6) }, () => pick(tokens)());
}

// ────────────────────────────────────────────────────────────────────────────
// Tests
// ────────────────────────────────────────────────────────────────────────────

describe("argv tokenizer vs node:util.parseArgs", () => {
	const flags: FlagsDef = {
		verbose: { type: "boolean", short: "v", aliases: ["loud"], negatable: true },
		name: { type: "string", short: "n", aliases: ["label"], multiple: true },
		count: { type: "string", short: "c" },
		quiet: { type: "boolean", aliases: ["silent"] },
		q: { type: "boolean", multiple: true, negatable: true },
	};

	it.each([
		[],
		["-"],
		["--"],
		["--", "--verbose", "-z"],
		["a", "--", "b", "--"],
		["-vn", "x"],
		["-nv"],
		["-vqc3", "p"],
		["-vqc", "3"],
		["-n", "-"],
		["-n", "--"],
		["-n", "-x"],
		["-n-x"],
		["--name=-x"],
		["--name", "a", "--label=b", "-nc", "--name", "d"],
		["--verbose", "--no-loud", "--verbose"],
		["--verbose=1"],
		["--no-verbose=1"],
		["--no-quiet"],
		["--no-silent=1"],
		["-q", "--no-q", "-q"],
		["--unknown", "--no-quiet"],
		["--no-quiet", "--unknown"],
		["--name", "--no-quiet"],
		["--no-v"],
		["--no-name"],
		["--no-"],
		["--v"],
		["-z=x"],
		["-zx"],
		["-vz"],
		["-v=1"],
		["--=x"],
		["---x"],
		["--zz=1"],
		["--count"],
		["-c"],
	])("matches on %j", (...argv) => {
		expect(crustOutcome(flags, argv)).toEqual(oracleOutcome(flags, argv));
	});

	it("rejects `-` inside a cluster instead of reading it as `--`", () => {
		expect(crustOutcome(flags, ["-v-", "x"])).toEqual({
			error: 'Unknown flag "-v-"',
			details: { flag: "-", reason: "unknown-flag" },
		});
		expect(oracleOutcome(flags, ["-v-", "x"])).toMatchObject({ positionals: ["x"] });
	});

	it("matches on seeded random flag specs and argv", () => {
		const random = seeded(0x5e_ed);
		for (let run = 0; run < 3000; run++) {
			const spec = generateFlags(random);
			const argv = generateArgv(random, spec);
			expect(crustOutcome(spec, argv), JSON.stringify({ spec, argv })).toEqual(
				oracleOutcome(spec, argv),
			);
		}
	});
});
