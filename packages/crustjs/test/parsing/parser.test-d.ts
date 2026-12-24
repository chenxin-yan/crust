import type { StandardSchema } from "@crustjs/utils/schema";

import { createCommandNode } from "../../src/command/node.ts";
import { parseArgs, parseValue } from "../../src/parsing/parser.ts";
import type { FlagDef, InferArgValue, RawArgValue } from "../../src/types.ts";
import type { Equal, Expect } from "../support/helpers.ts";

function _rawRequiredVariadic() {
	const command = {
		...createCommandNode("raw"),
		args: [{ name: "files", type: "string", required: true, variadic: true }] as const,
	};
	type Def = (typeof command.args)[0];
	type _raw = Expect<Equal<RawArgValue<Def>, Array<string> | undefined>>;
	type _validated = Expect<Equal<InferArgValue<Def>, [string, ...Array<string>]>>;
	const parsed = parseArgs(command, []);
	if (parsed.args.files) {
		// @ts-expect-error -- syntax parsing has not established requiredness
		const _first: string = parsed.args.files[0];
	}
}

type Tail = {
	name: "tail";
	variadic: "afterDoubleDash";
	schema: StandardSchema<Array<string> | undefined, number>;
};
type _rawTail = Expect<Equal<RawArgValue<Tail>, Array<string> | undefined>>;
type _validatedTail = Expect<Equal<InferArgValue<Tail>, number>>;

async function _parseValueInfersAsTheFlagWould(numbers: StandardSchema<number, number>) {
	const level = await parseValue({ type: "string", choices: ["debug", "info"] }, "info", "LEVEL");
	type _literal = Expect<Equal<typeof level, { value: "debug" | "info" | undefined }>>;
	const port = await parseValue({ type: "number", default: 1 }, undefined, "PORT");
	type _defaulted = Expect<Equal<typeof port, { value: number }>>;
	const tags = await parseValue({ type: "string", multiple: true, required: true }, "a", "TAGS");
	type _required = Expect<Equal<typeof tags, { value: [string, ...Array<string>] }>>;
	// A definition whose literals are not known is checked at run time only.
	const widened: Extract<FlagDef, { type: "string" }> = { type: "string", choices: ["a"] };
	await parseValue(widened, "a", "KEY");

	// @ts-expect-error -- a count has no text
	await parseValue({ type: "count" }, "1", "V");
	// @ts-expect-error -- an exclusive group is not one value
	await parseValue({ type: "exclusive", flags: { a: { type: "boolean" } } }, "1", "G");
	// @ts-expect-error -- the default is none of the choices, so the value's type would be wrong
	await parseValue({ type: "string", choices: ["a"], default: "b" }, undefined, "KEY");
	// @ts-expect-error -- parse is synchronous
	await parseValue({ type: "string", parse: async (raw: string) => raw }, "x", "KEY");
	// @ts-expect-error -- a definition has no such property
	await parseValue({ type: "string", requried: true }, "x", "KEY");
	// @ts-expect-error -- the schema receives the text, which its input does not accept
	await parseValue({ type: "string", schema: numbers }, "1", "KEY");
}
