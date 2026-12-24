import type { StandardSchema } from "@crustjs/utils/schema";

import { defineArg, defineFlag } from "../../src/api/flags.ts";
import { defineCommand } from "../../src/command/crust.ts";
import { run } from "../../src/command/run-invocation.ts";
import type { ArgsDef, FlagsDef } from "../../src/types.ts";

// Compile-time regression checks; intentionally never invoked.
// rejects invalid choice defaults at the builder call
function _typecheckRejectsInvalidChoiceDefaultsAtTheBuilderCall() {
	// @ts-expect-error -- default falls outside the literal choices
	defineCommand("cli").flags({ mode: { type: "string", choices: ["a", "b"], default: "z" } });
}

function _optionalParserDefinitions(maybeAsync: ((raw: string) => Promise<number>) | undefined) {
	type OptionalAsyncDefinition = {
		readonly type: "string";
		readonly parse?: (raw: string) => Promise<number>;
	};
	const asyncDefinition: OptionalAsyncDefinition = {
		type: "string",
		parse: async (raw) => Number(raw),
	};
	// @ts-expect-error -- optional declared parsers must still be synchronous when present
	defineFlag(asyncDefinition);
	// @ts-expect-error -- a parser that may be unset must be synchronous when it is set
	defineFlag({ type: "string", parse: maybeAsync });
	// @ts-expect-error -- the same for an argument
	defineArg("value", { type: "string", parse: maybeAsync });

	type OptionalSyncDefinition = {
		readonly type: "string";
		readonly parse?: (raw: string) => number;
	};
	const syncDefinition: OptionalSyncDefinition = {
		type: "string",
		parse: Number,
	};
	defineFlag(syncDefinition);
}

function _localDefinitions(
	name: string,
	aliases: Array<string>,
	choices: Array<string>,
	value: string,
) {
	defineCommand("cli").flags({ [name]: { type: "boolean" } });
	defineFlag({ type: "boolean", aliases });
	defineArg("bad", { type: "string", parse: (_raw): unknown => 1 });
	defineFlag({ type: "string", parse: (_raw): object => ({}) });
	defineFlag({ type: "string", choices, default: value });
	// @ts-expect-error -- literal membership is owned by the helper
	defineArg("mode", { type: "string", choices: ["a"], default: "b" });
	defineArg(name, { type: "string", choices, default: value });
}

// `env` is a variable name or a non-empty list of names on every variant except `count`;
// `delimiter`, which also splits the variable's text, requires `multiple: true`.
function _envAndDelimiter(schema: StandardSchema, names: Array<string>) {
	defineFlag({ type: "string", env: "APP_TOKEN", required: true });
	defineFlag({ type: "number", env: ["APP_PORT", "PORT"], default: 3000 });
	defineFlag({ type: "boolean", env: "APP_COLOR", negatable: true });
	defineFlag({ type: "string", schema, env: "APP_PORT" });
	defineFlag({ type: "string", multiple: true, env: "APP_TAGS", delimiter: "," });
	defineFlag({ type: "number", multiple: true, delimiter: ":" });
	defineFlag({ type: "string", schema, multiple: true, env: "APP_TAGS", delimiter: "," });
	defineFlag({ type: "boolean", schema, multiple: true, env: "APP_ENABLED", delimiter: "," });
	// @ts-expect-error -- an empty list names no variable
	defineFlag({ type: "string", env: [] });
	// @ts-expect-error -- a list that may be empty names no variable either
	defineFlag({ type: "string", env: names });
	// @ts-expect-error -- a count reads no variable
	defineFlag({ type: "count", env: "VERBOSE" });
	// @ts-expect-error -- delimiter requires multiple: true
	defineFlag({ type: "string", env: "APP_TAGS", delimiter: "," });
	// @ts-expect-error -- schema-backed flags use the same occurrence restriction
	defineFlag({ type: "string", schema, env: "APP_TAGS", delimiter: "," });
	// @ts-expect-error -- delimiter requires multiple: true
	defineFlag({ type: "string", delimiter: "," });
	// @ts-expect-error -- delimiter requires multiple: true on schema-backed flags too
	defineFlag({ type: "string", schema, delimiter: "," });
	// @ts-expect-error -- delimiter requires multiple: true
	defineCommand("cli").flags({ tag: { type: "string", delimiter: "," } });
}

// `negatable` is for booleans; `min` and `max` for numbers and integers; `count` takes neither.
function _negatableRangeCount(schema: StandardSchema) {
	defineFlag({ type: "boolean", negatable: true, multiple: true });
	defineFlag({ type: "integer", min: 1, max: 65_535, default: 80 });
	defineFlag({ type: "number", min: 0, max: 1, multiple: true });
	defineArg("port", { type: "integer", min: 1 });
	defineFlag({ type: "count", short: "v", aliases: ["verbose"] });
	// @ts-expect-error -- only a boolean can be negatable
	defineFlag({ type: "string", negatable: true });
	// @ts-expect-error -- only a boolean can be negatable
	defineFlag({ type: "string", schema, negatable: true });
	// @ts-expect-error -- only a boolean can be negatable
	defineFlag({ type: "count", negatable: true });
	// @ts-expect-error -- negatable is `true` or left out
	defineFlag({ type: "boolean", negatable: false });
	// @ts-expect-error -- min applies to numbers and integers
	defineFlag({ type: "string", min: 1 });
	// @ts-expect-error -- max applies to numbers and integers
	defineArg("name", { type: "string", max: 1 });
	// @ts-expect-error -- a count has no default: it is 0
	defineFlag({ type: "count", default: 1 });
	// @ts-expect-error -- a count is never required
	defineFlag({ type: "count", required: true });
	// @ts-expect-error -- a count does not repeat into an array
	defineFlag({ type: "count", multiple: true });
	// @ts-expect-error -- an integer default is a number
	defineFlag({ type: "integer", default: "1" });
}

function _ownedEnvList() {
	const env: [string, string] = ["APP_TAGS", "TAGS"];
	const flag = defineFlag({ type: "string", multiple: true, env });
	// @ts-expect-error -- an owned list of names is read-only
	flag.env[0] = "OTHER";
	env[0] = "OTHER";
}

function _attachments(flags: FlagsDef, args: ArgsDef, aliases: Array<string>, cond: boolean) {
	defineCommand("cli").flags(cond ? { a: { type: "boolean" } } : { b: { type: "boolean" } });
	defineCommand("cli").flags({ a: { type: "boolean", aliases } });
	defineCommand("cli").args({ name: "a", type: "string", parse: (_raw): unknown => 1 });
	const open = defineCommand("cli").flags(flags);
	open.flags({ known: { type: "boolean" } });
	const openArgs = defineCommand("cli").args(...args);
	openArgs.args({ name: "known", type: "string" });
	// @ts-expect-error -- appending known args must not erase prior unknown args for run
	void run(openArgs.args({ name: "known", type: "string" }), [], {});
	defineCommand("child")
		.flags(flags)
		.args(...args);
	const known = defineCommand("cli").flags({ mode: { type: "string", required: true } });
	void run(known, [], { flags: { mode: "a" } });
	// @ts-expect-error -- a narrow checked tuple retains known required fields
	void run(known, [], {});
}

function _remainingLocalProofs(
	cond: boolean,
	optional: { name: "maybe"; type: "string"; variadic?: true },
) {
	defineCommand("cli").args(optional, { name: "last", type: "string" });
	const prior = defineCommand("cli").args(optional);
	prior.args({ name: "last", type: "string" });
	const maybeParser = cond
		? { type: "string" as const, parse: (_s: string): unknown => 1 }
		: { type: "string" as const };
	defineArg("value", maybeParser);
	// @ts-expect-error -- any return is not synchronous proof
	defineFlag({ type: "string", parse: JSON.parse });
	const choices: Array<string> = ["a"];
	const defaults: Array<string> = ["a"];
	const owned = defineFlag({ type: "string", multiple: true, choices, default: defaults });
	// @ts-expect-error -- proof-bearing collections exposed from helpers are readonly
	owned.choices.push("b");
	// @ts-expect-error -- occurrence default arrays are readonly (contained JSON/URLs are not frozen)
	owned.default.push("b");
	const requires: Array<"json"> = ["json"];
	const needs = defineFlag({ type: "string", requires });
	// @ts-expect-error -- `requires` is frozen
	needs.requires.push("json");
	const aliases: Array<string> = ["a"];
	const group = defineFlag({ type: "exclusive", flags: { all: { type: "boolean", aliases } } });
	// @ts-expect-error -- each member is frozen as defineFlag() freezes it
	group.flags.all.aliases.push("b");
}

function _mixedCheckedNamespaces(
	aliases: Array<string>,
	maybe: { name: "maybe"; type: "string"; variadic?: true },
) {
	const app = defineCommand("cli").flags({
		static: { type: "boolean" },
		dynamic: { type: "boolean", aliases },
	});
	app.flags({ later: { type: "boolean" } });
	const args = defineCommand("cli").args({ name: "first", type: "string" }, maybe);
	args.args({ name: "last", type: "string" });
}

function _broadFlagHolders(flags: FlagsDef, names: Array<string>) {
	const app = defineCommand("app").flags(flags);
	const aliases = defineCommand("aliases").flags({ known: { type: "boolean", aliases: names } });
	app.flags({ new: { type: "boolean" } });
	aliases.flags({ new: { type: "boolean" } });
}

function _emptyAttachmentsPreserveKnownState() {
	const app = defineCommand("cli").flags({}).args();
	void run(app, []);
}

function _conditionalCanonicalIdentity(cond: boolean) {
	const arg = {
		name: cond ? ("a" as const) : ("b" as const),
		type: "string" as const,
		required: true as const,
	};
	const args = defineCommand("cli").args(arg);
	void run(args, [], { args: { a: "a", b: "b" } });
}

function _openInvalidDefinitions() {
	const args: Array<{ name: string; type: "string"; choices: readonly ["ok"]; default: "bad" }> =
		[];
	// @ts-expect-error -- an open collection must retain independently invalid default membership
	defineCommand("app").args(...args);
}

function _typecheckParseIsForStringFlags() {
	// @ts-expect-error -- FIX_PARSE: `parse` is for string flags
	defineCommand("cli").flags({ n: { type: "number", parse: Number } });
	defineCommand("cli").flags({ n: { type: "string", parse: Number } });
}

// A required `multiple` flag is a non-empty tuple, in the action and in typed input
function _typecheckRequiredMultipleIsNonEmpty() {
	const app = defineCommand("cli")
		.flags({
			id: { type: "string", multiple: true, required: true },
			tag: { type: "string", multiple: true },
		})
		.action(({ flags }) => {
			const first: string = flags.id[0];
			const tags: Array<string> | undefined = flags.tag;
			return [first, tags];
		});
	const ids: ReadonlyArray<string> = ["a"];
	void run(app, [], { flags: { id: ["a"], tag: ids } });
	// @ts-expect-error -- a required multiple flag needs at least one value
	void run(app, [], { flags: { id: [] } });
}

// One definition whose `default` is a union: every member must be among the choices.
function _unionDefaultWithinChoices(value: "ok" | "bad", fine: "ok" | "also") {
	// @ts-expect-error -- "bad" is not a choice
	defineFlag({ type: "string", choices: ["ok"], default: value });
	// @ts-expect-error -- arguments check the same
	defineArg("mode", { type: "string", choices: ["ok"], default: value });
	// @ts-expect-error -- as do flag records
	defineCommand("cli").flags({ mode: { type: "string", choices: ["ok"], default: value } });
	defineFlag({ type: "string", choices: ["ok", "also"], default: fine });
}
