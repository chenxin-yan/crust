import type { JsonValue } from "@crustjs/utils/json";

import type { CrustErrorCode, CrustErrorDetails, ParseErrorDetails } from "../src/errors.ts";
import { CrustError, defineCommand, defineError, run } from "../src/index.ts";
import type { errorDetails } from "../src/index.ts";
import type { Equal, Expect } from "./support/helpers.ts";

async function _applicationError() {
	const Failed = defineError("FAILED", (cause: unknown) => ({ message: "Failed", cause }));
	type _cause = Expect<Equal<ConstructorParameters<typeof Failed>, [cause: unknown]>>;
	new Failed(new Error("offline"));
	const Options = defineError("OPTIONS", ({ name = "config" }: { name?: string } = {}) => ({
		message: name,
		details: { name },
	}));
	new Options();
	new Options({ name: "user" });
	// @ts-expect-error -- the options argument defaults to an object with a string name
	new Options({ name: 1 });
	const Config = defineError("CONFIG", (name = "config") => ({
		message: "Missing configuration",
		details: { name },
	}));
	type _name = Expect<Equal<InstanceType<typeof Config>["details"]["name"], string>>;
	new Config();
	new Config("user");
	// @ts-expect-error -- defaulted parameters retain their inferred types
	new Config(42);
	const MissingError = defineError("MISSING", (id: string, cause?: unknown) => ({
		message: "Missing",
		details: { id, retry: false },
		cause,
	}));
	const error = new MissingError("a");
	type _defaultExit = Expect<Equal<typeof error.exitCode, 1>>;
	const Denied = defineError("DENIED", () => ({ message: "Denied", exitCode: 4 }));
	type _exit = Expect<Equal<InstanceType<typeof Denied>["exitCode"], 4>>;
	interface Owner {
		id: number;
		name?: string;
	}
	const Unavailable = defineError("UNAVAILABLE", (owner: Owner) => ({
		message: "Unavailable",
		details: { owner },
	}));
	type _owner = Expect<Equal<InstanceType<typeof Unavailable>["details"]["owner"], Owner>>;
	// @ts-expect-error -- a thrown error cannot declare success
	defineError("INVALID", () => ({ message: "bad", exitCode: 0 }));
	const Forwarded = defineError("FORWARDED", (exitCode?: number, id?: string) => ({
		message: "Forwarded",
		details: id ? { id } : undefined,
		exitCode,
	}));
	const forwarded = new Forwarded();
	const forwardedId = forwarded.details?.id;
	type _forwardedId = Expect<Equal<typeof forwardedId, string | undefined>>;
	const dynamic: string = "DENIED";
	const choice = Math.random() > 0.5 ? "DENIED" : "OTHER";
	// @ts-expect-error -- a single definition needs a single code
	defineError(choice, () => ({ message: "Denied" }));
	// @ts-expect-error -- an open template isn't one stable code
	defineError(`ERR_${dynamic}`, () => ({ message: "Denied" }));
	// @ts-expect-error -- a definition needs a stable literal code
	defineError(dynamic, () => ({ message: "Denied" }));
	const outcome = await run(
		defineCommand("app").action(() => {
			throw error;
		}),
		[],
	);
	if (outcome.status === "failed") {
		type _unknown = Expect<Equal<typeof outcome.error, unknown>>;
		if (outcome.error instanceof MissingError) {
			type _code = Expect<Equal<typeof outcome.error.code, "MISSING">>;
			type _id = Expect<Equal<typeof outcome.error.details.id, string>>;
			type _retry = Expect<Equal<typeof outcome.error.details.retry, false>>;
			type _public = Expect<Equal<(typeof error)[typeof errorDetails], typeof error.details>>;
			// @ts-expect-error -- no undeclared detail keys
			const _path: string = outcome.error.details.path;
		}
	}
	const Empty = defineError("EMPTY", () => ({ message: "Empty" }));
	type _absent = Expect<Equal<InstanceType<typeof Empty>["details"], undefined>>;
	// @ts-expect-error -- errors require new
	MissingError("a");
	// @ts-expect-error -- missing required argument
	new MissingError();
	// @ts-expect-error -- id is a string
	new MissingError(1);
	// @ts-expect-error -- message is required
	defineError("BAD", () => ({ exitCode: 1 }));
	// @ts-expect-error -- message is text
	defineError("BAD", () => ({ message: 1 }));
	// @ts-expect-error -- details must be a JSON object
	defineError("BAD", () => ({ message: "bad", details: [1] }));
	// @ts-expect-error -- details cannot contain BigInt
	defineError("BAD", () => ({ message: "bad", details: { ids: [1n] } }));
	defineError("VALUE", (value: JsonValue) => ({ message: "Invalid", details: { value } }));
	type Id = string & { readonly __brand: "Id" };
	type Json = string | number | boolean | null | Array<Json> | { [key: string]: Json };
	const Invalid = defineError("INVALID", (id: Id, data: Json) => ({
		message: "Invalid",
		details: { id, data },
	}));
	type _brandedId = Expect<Equal<InstanceType<typeof Invalid>["details"]["id"], Id>>;
	type _data = Expect<Equal<InstanceType<typeof Invalid>["details"]["data"], Json>>;
	const internal = Symbol("internal");
	const entry = { id: 1, [internal]: true };
	// @ts-expect-error -- JSON objects cannot publish symbol keys
	defineError("BAD", () => ({ message: "bad", details: entry }));
	// @ts-expect-error -- the same restriction applies inside arrays
	defineError("BAD", () => ({ message: "bad", details: { rows: [entry] } }));
	// @ts-expect-error -- exitCode is numeric
	defineError("BAD", () => ({ message: "bad", exitCode: "1" }));
	// @ts-expect-error -- misspelled field
	defineError("BAD", () => ({ message: "bad", exitcode: 4 }));
	const fields = { message: "bad", code: "OTHER" };
	// @ts-expect-error -- the code belongs to the definition
	defineError("BAD", () => fields);
}

function _instanceofKeepsCodeUnion(error: unknown) {
	if (!(error instanceof CrustError)) {
		return;
	}
	type _code = Expect<Equal<typeof error.code, CrustErrorCode>>;
	type _details = Expect<Equal<typeof error.details, CrustErrorDetails<CrustErrorCode>>>;
	// @ts-expect-error -- code is a code union, not any
	const _number: number = error.code;
	// @ts-expect-error -- details is a details union, not any
	const _wrong: { totally: "wrong" } = error.details;
	if (error.is("COMMAND_NOT_FOUND")) {
		type _narrowed = Expect<Equal<typeof error.details, CrustErrorDetails<"COMMAND_NOT_FOUND">>>;
	}
}

function _instanceofFromError(error: Error) {
	if (error instanceof CrustError) {
		type _code = Expect<Equal<typeof error.code, CrustErrorCode>>;
	}
}

class AppError extends CrustError<"PARSE"> {
	readonly hint = "retry";
}

function _instanceofKeepsSubclass(error: unknown) {
	if (error instanceof AppError) {
		type _hint = Expect<Equal<typeof error.hint, "retry">>;
		type _code = Expect<Equal<typeof error.code, "PARSE">>;
	}
}

// Structurally CrustError-compatible subclasses must keep their own members.
class OptionalMemberError extends CrustError {
	hint?: string;
}

class PrivateConstructorError extends CrustError<"PARSE"> {
	private constructor() {
		super("PARSE", "private");
	}
}

class ProtectedConstructorError extends CrustError<"PARSE"> {
	protected constructor() {
		super("PARSE", "protected");
	}
}

function _instanceofSubclassShapes(error: unknown) {
	if (error instanceof OptionalMemberError) {
		type _hint = Expect<Equal<typeof error.hint, string | undefined>>;
	}
	if (error instanceof PrivateConstructorError) {
		type _private = Expect<Equal<typeof error, PrivateConstructorError>>;
	}
	if (error instanceof ProtectedConstructorError) {
		type _protected = Expect<Equal<typeof error, ProtectedConstructorError>>;
	}
}

function _reasonsStayOpen() {
	// Satellite packages add their own reasons.
	new CrustError("DEFINITION", "env", { name: "PORT", reason: "flag-only-key" });
}

function _codeNarrowsDetails(error: unknown) {
	if (error instanceof CrustError && error.code === "PARSE") {
		type _details = Expect<Equal<typeof error.details, ParseErrorDetails | undefined>>;
	}
}
