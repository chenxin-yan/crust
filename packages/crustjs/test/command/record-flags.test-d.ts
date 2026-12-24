import { defineContext } from "../../src/api/context.ts";
import { defineExtension } from "../../src/api/extension.ts";
import { defineFlag } from "../../src/api/flags.ts";
import { defineCommand } from "../../src/command/crust.ts";
import { run } from "../../src/command/run-invocation.ts";
import type { FlagDef } from "../../src/types.ts";
import type { IsUnion } from "../../src/validation/shared.ts";
import type { Equal, Expect } from "../support/helpers.ts";

function _inference() {
	const format = defineFlag({ type: "string", choices: ["json", "yaml"], default: "json" });
	const deploy = defineCommand("deploy")
		.flags({
			out: { type: "string", short: "o", description: "Output path" },
			"dry-run": { type: "boolean", short: "n" },
			level: { type: "number", default: 1 },
		})
		.flags({ format, output: format })
		.args({ name: "source", type: "string", required: true })
		.action(({ args, flags }) => {
			type _out = Expect<Equal<typeof flags.out, string | undefined>>;
			type _dryRun = Expect<Equal<(typeof flags)["dry-run"], boolean | undefined>>;
			type _level = Expect<Equal<typeof flags.level, number>>;
			type _format = Expect<Equal<typeof flags.format, "json" | "yaml">>;
			type _output = Expect<Equal<typeof flags.output, "json" | "yaml">>;
			type _source = Expect<Equal<typeof args.source, string>>;
		});
	void run(defineCommand("cli").add(deploy), ["deploy"], {
		args: { source: "x" },
		flags: { out: "o", format: "yaml" },
	});
	void run(defineCommand("cli").add(deploy), ["deploy"], {
		args: { source: "x" },
		// @ts-expect-error -- typed run() input is checked against the record's choices
		flags: { format: "xml" },
	});

	// Action flags are mutable, though the inferred record is readonly.
	defineCommand("cli")
		.flags({ out: { type: "string" }, force: { type: "boolean" } })
		.action(({ flags }) => {
			type _flags = Expect<
				Equal<typeof flags, { out: string | undefined; force: boolean | undefined }>
			>;
		});
}

function _namedFormIsRejected() {
	defineCommand("cli").flags({
		// @ts-expect-error -- a string is not a flag definition
		name: "out",
		// @ts-expect-error -- a string is not a flag definition
		type: "string",
	});
	// @ts-expect-error -- one record per call
	defineCommand("cli").flags({ out: { type: "string" } }, { force: { type: "boolean" } });
	// @ts-expect-error -- definitions take their name from the key
	defineFlag("out", { type: "string" });
}

function _spreads(dynamic: Record<string, FlagDef>) {
	// Literal keys beside a dynamic spread are still checked.
	defineCommand("cli").flags({
		...dynamic,
		// @ts-expect-error -- default outside choices
		out: { type: "string", choices: ["a"], default: "b" },
	});
	// A dynamic record is checked at runtime and stays an open view.
	defineCommand("cli")
		.flags(dynamic)
		.action(({ flags }) => {
			type _dynamic = Expect<Equal<(typeof flags)["anything"], unknown>>;
		});
}

function _symbolKeysAreRejected(dynamic: symbol) {
	const hidden: unique symbol = Symbol("hidden");
	defineCommand("cli").flags({
		// @ts-expect-error -- `.flags()` reads only string keys, so a symbol key would never become a flag
		[hidden]: { type: "string" },
		out: { type: "string" },
	});
	const definitions = {
		[hidden]: { type: "string", default: "hidden" },
		out: { type: "string" },
	} as const;
	// @ts-expect-error -- a prebuilt record is checked the same way
	defineCommand("cli").flags(definitions);
	// @ts-expect-error -- as would a key typed as any symbol
	defineCommand("cli").flags({ [dynamic]: { type: "string" } });
}

// `keyof` keeps a number key as a number, so the flag would have no string key.
function _numberKeysMustBeQuoted() {
	defineCommand("cli").flags({
		// @ts-expect-error -- quote the numeric name
		1.5: { type: "boolean" },
		a: { type: "boolean" },
	});
	defineContext("ctx").flags({
		// @ts-expect-error -- Contexts reject number keys
		1.5: { type: "boolean" },
	});
	defineExtension("test:number").flags({
		// @ts-expect-error -- as do Extensions
		1.5: { type: "boolean" },
	});
	// A quoted numeric name is a string key; an integer-like one is left to the definition checks.
	defineCommand("cli").flags({ "1": { type: "boolean" } });
	const app = defineCommand("cli")
		.flags({ "1.5": { type: "boolean" } })
		.action(({ flags }) => {
			type _numeric = Expect<Equal<(typeof flags)["1.5"], boolean | undefined>>;
		});
	void run(app, [], { flags: { "1.5": true } });
}

function _unionDefinitionsCheckEveryBranch(
	asyncParse: { type: "boolean" } | { type: "string"; parse: (raw: string) => Promise<string> },
	syncParse: { type: "boolean" } | { type: "string"; parse: (raw: string) => string },
) {
	// @ts-expect-error -- the string branch's parser is async
	defineCommand("cli").flags({ value: asyncParse });
	// @ts-expect-error -- Contexts check every branch too
	defineContext("ctx").flags({ value: asyncParse });
	// @ts-expect-error -- as do Extensions
	defineExtension("test:union").flags({ value: asyncParse });
	defineCommand("cli").flags({ value: syncParse });
}

function _conditionalRecords(definitions: {} | { port: { type: "number"; default: number } }) {
	const extension = defineExtension("conditional")
		.flags(definitions)
		.flags({ quiet: { type: "boolean" } });
	void run(defineCommand("cli").extend(extension), [], { flags: { port: 3 } });
	const context = defineContext("conditional")
		.flags(definitions)
		.flags({ quiet: { type: "boolean" } })
		.setup(() => undefined);
	const app = defineCommand("cli").provide(context()).use(context);
	type _conditional = Expect<Equal<IsUnion<typeof app._types.flags>, true>>;
	type _port = Expect<
		Equal<
			Extract<typeof app._types.flags, { port: unknown }>["port"],
			{ type: "number"; default: number }
		>
	>;
	// @ts-expect-error A conditional Context retains uncertainty rather than claiming quiet alone.
	void run(app, [], { flags: { quiet: true } });
}

// TypeScript adds `missing?: undefined` to each branch of a conditional; those keys must not
// make inference fall back to an open record.
function _inferredConditionalRecords(cond: boolean, maybe: { type: "boolean" } | undefined) {
	const inline = defineCommand("cli").flags(
		cond ? { ok: { type: "boolean" } } : { other: { type: "string" } },
	);
	type _inline = Expect<
		Equal<
			typeof inline._types.flags,
			| { readonly ok: { readonly type: "boolean" } }
			| { readonly other: { readonly type: "string" } }
		>
	>;
	const stored = cond ? { a: { type: "boolean" as const } } : { b: { type: "string" as const } };
	const held = defineCommand("cli").flags(stored);
	type _held = Expect<
		Equal<typeof held._types.flags, { a: { type: "boolean" } } | { b: { type: "string" } }>
	>;
	// each branch is checked on its own
	defineCommand("cli").flags(
		// @ts-expect-error -- default outside choices
		cond ? { ok: { type: "boolean" } } : { bad: { type: "string", choices: ["a"], default: "b" } },
	);
	defineContext("cfg").flags(
		// @ts-expect-error -- Contexts check each branch too
		cond ? { ok: { type: "boolean" } } : { bad: { type: "string", choices: ["a"], default: "b" } },
	);
	defineExtension("cfg").flags(
		// @ts-expect-error -- as do Extensions
		cond ? { ok: { type: "boolean" } } : { bad: { type: "string", choices: ["a"], default: "b" } },
	);
	// an undefined definition is no flag; only an optional key may be absent
	// @ts-expect-error -- FIX_UNDEFINED_FLAG
	defineCommand("cli").flags({ x: maybe });
}

function _conditionalNormalization(
	partial:
		| { a: { type: "boolean" }; missing?: undefined }
		| { b: { type: "string"; default: "yes" } },
	all:
		| { a: { type: "boolean" }; missing?: undefined }
		| { b: { type: "string" }; absent?: undefined },
) {
	const app = defineCommand("cli")
		.flags(partial)
		.action(({ flags }) => {
			// @ts-expect-error -- the a branch has no b flag
			flags.b.toUpperCase();
		});
	type _partial = Expect<
		Equal<
			typeof app._types.flags,
			{ a: { type: "boolean" } } | { b: { type: "string"; default: "yes" } }
		>
	>;
	defineContext("partial")
		.flags(partial)
		.setup(({ flags }) => {
			// @ts-expect-error -- setup must retain the a branch too
			flags.b.toUpperCase();
		});
	defineExtension("partial")
		.flags(partial)
		.preRun(({ flags }) => {
			// @ts-expect-error -- extension hooks must retain the a branch too
			flags.b.toUpperCase();
		});
	const both = defineCommand("cli").flags(all);
	type _all = Expect<
		Equal<typeof both._types.flags, { a: { type: "boolean" } } | { b: { type: "string" } }>
	>;
}

function _optionalDefinitionsStillChecked(required: { a: { type: "boolean" }; b: undefined }) {
	// @ts-expect-error -- required undefined-only keys are not absent placeholders
	defineCommand("cli").flags(required);
}

function _countAndInteger() {
	defineCommand("cli")
		.args({ name: "replicas", type: "integer", required: true })
		.flags({
			verbose: { type: "count", short: "v" },
			port: { type: "integer", min: 1, max: 65_535, default: 80 },
			trunc: { type: "boolean", default: true },
		})
		.action(({ args, flags }) => {
			type _replicas = Expect<Equal<typeof args.replicas, number>>;
			type _verbose = Expect<Equal<typeof flags.verbose, number>>;
			type _port = Expect<Equal<typeof flags.port, number>>;
			type _trunc = Expect<Equal<typeof flags.trunc, boolean>>;
		});
}

function _contexts() {
	const auth = defineContext("auth")
		.flags({ token: { type: "string", env: "API_TOKEN" } })
		.flags({ verbose: { type: "boolean", short: "v" } })
		.setup(({ flags }) => {
			type _token = Expect<Equal<typeof flags.token, string | undefined>>;
			type _verbose = Expect<Equal<typeof flags.verbose, boolean | undefined>>;
			return flags.token;
		});
	defineCommand("cli")
		.provide(auth())
		.use(auth)
		.action(({ flags }) => {
			type _token = Expect<Equal<typeof flags.token, string | undefined>>;
		});
}

function _extensions() {
	const trace = defineExtension("test:trace")
		.globalFlags({ trace: { type: "boolean" } })
		.flags({ root: { type: "string" } })
		.preRun(({ flags }) => {
			type _trace = Expect<Equal<typeof flags.trace, boolean | undefined>>;
			type _root = Expect<Equal<typeof flags.root, string | undefined>>;
		});
	const app = defineCommand("cli")
		.extend(trace)
		.add(defineCommand("child").action(() => {}));
	void run(app, ["child"], { flags: { trace: true } });
	// @ts-expect-error -- `.flags()` keeps "root" off the child
	void run(app, ["child"], { flags: { root: "x" } });
}
