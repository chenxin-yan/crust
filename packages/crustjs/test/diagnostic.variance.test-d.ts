import type { JsonValue } from "@crustjs/utils/json";

import { defineCommand, defineDiagnostic, defineExtension, run } from "../src/index.ts";
import type { Diagnostic, InvocationIO, Renderer } from "../src/index.ts";
import type { Equal, Expect } from "./support/helpers.ts";

const truncated = defineDiagnostic("TRUNCATED", (limit: number, paths: Array<string>) => ({
	level: "warning",
	message: `Showing ${limit} items.`,
	details: { limit, paths },
}));

async function _capture() {
	const app = defineCommand("app").action(({ report }) => report(truncated(20, [])));
	const { diagnostics } = await run(app, []);
	type _captured = Expect<Equal<typeof diagnostics, ReadonlyArray<Diagnostic>>>;
	for (const record of diagnostics) {
		if (truncated.is(record)) {
			type _code = Expect<Equal<typeof record.code, "TRUNCATED">>;
			type _level = Expect<Equal<typeof record.level, "warning">>;
			type _limit = Expect<Equal<typeof record.details.limit, number>>;
			type _fields = Expect<Equal<keyof typeof record.details, "limit" | "paths">>;
			// @ts-expect-error Even details from mutable arguments are read-only.
			record.details.paths.push("new");
		}
	}
}

type Value = string | Array<Value>;

function _recursiveArray({ report }: InvocationIO) {
	const note = defineDiagnostic("NOTE", (value: Value) => ({
		level: "notice",
		message: "Nested",
		details: { value, pair: ["first", value] as const },
	}));
	const record = note(["abc"]);
	type _first = Expect<Equal<(typeof record.details.pair)[0], "first">>;
	report(record);
	const { value } = note([["abc"]]).details;
	if (typeof value !== "string") {
		// @ts-expect-error -- the outer array is readonly
		value.push("changed");
		const nested = value[0];
		if (nested !== undefined && typeof nested !== "string") {
			type _recursive = Expect<Equal<typeof nested, typeof value>>;
			// @ts-expect-error -- the nested array is also readonly
			nested.push("changed");
		}
	}
}

type Reason = { message: string; cause?: Reason };

function _recursiveDetails(records: ReadonlyArray<Diagnostic>) {
	const explain = defineDiagnostic("REASON", (details: Reason) => ({
		level: "notice",
		message: details.message,
		details,
	}));
	for (const { details } of records.filter(explain.is)) {
		const _message: string | undefined = details.cause?.cause?.message;
		if (details.cause) {
			// @ts-expect-error -- the nested copy remains readonly
			details.cause.message = "changed";
		}
	}
}

type Id = string & { readonly __brand: "Id" };
type Json = string | number | boolean | null | Array<Json> | { [key: string]: Json };

function _publicData({ report }: InvocationIO, id: Id, data: Json) {
	const invalid = defineDiagnostic("INVALID", (key: Id, value: Json) => ({
		level: "warning",
		message: "Invalid data",
		details: { id: key, data: value },
	}));
	const advice = invalid(id, data);
	type _branded = Expect<Equal<typeof advice.details.id, Id>>;
	const _json: JsonValue = advice.details.data;
	report(advice);
}

function _report({ report }: InvocationIO, code: string, choice: "A" | "B", pattern: `A${string}`) {
	const info = () => ({ level: "notice", message: "Ready" }) as const;
	const defaulted = defineDiagnostic("DEFAULTED", (limit = 1) => ({
		...info(),
		details: { limit },
	}));
	report(defaulted());
	const paged = defineDiagnostic("PAGED", ({ limit = 1 }: { limit?: number } = {}) => ({
		...info(),
		details: { limit },
	}));
	report(paged());
	// @ts-expect-error -- destructuring must retain the declared field type
	paged({ limit: "invalid" });
	// @ts-expect-error -- the default parameter is numeric
	defaulted("invalid");
	// @ts-expect-error A widened code is not a literal.
	defineDiagnostic(code, info);
	// @ts-expect-error Each definition has a single code.
	defineDiagnostic(choice, info);
	// @ts-expect-error An open template isn't a literal either.
	defineDiagnostic(pattern, info);
	// @ts-expect-error Misspelled fields must not silently disappear.
	defineDiagnostic("TYPO", () => ({ ...info(), detials: {} }));
	// @ts-expect-error An array is not an object payload.
	defineDiagnostic("ARRAY", () => ({ ...info(), details: [1] }));
	interface Page {
		limit: number;
		cursor?: string | undefined;
	}
	const page = defineDiagnostic("PAGE", (data: Page) => ({ ...info(), details: data }));
	report(page({ limit: 10, cursor: undefined }));
	const config = defineDiagnostic("CONFIG", (value: JsonValue) => ({
		...info(),
		details: { value },
	}));
	const record = config(null);
	report(record);
	const _value: JsonValue = record.details.value;
	// @ts-expect-error Failures are not advisories.
	defineDiagnostic("ERROR", () => ({ level: "error", message: "Failed" }));
	// @ts-expect-error Details must be JSON data.
	defineDiagnostic("BAD", () => ({ ...info(), details: { id: 1n } }));
	// @ts-expect-error The maker expects a number and paths.
	report(truncated("20"));
	const raw = { code: "READY", ...info(), details: undefined };
	type _raw = Expect<Equal<typeof raw extends Parameters<typeof report>[0] ? true : false, false>>;
	const legacy: Renderer = { text() {}, diag() {} };
	defineExtension("test", { scope: "root" })
		.renderer(() => legacy)
		.onResult((_, context) => {
			// @ts-expect-error Result selection has no invocation I/O.
			context.report(truncated(10, []));
			return undefined;
		});
}
