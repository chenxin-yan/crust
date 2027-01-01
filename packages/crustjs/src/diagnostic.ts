import { isErrorCode, isJsonObject, stringifyJsonValue } from "@crustjs/utils/json";
import type { JsonValue } from "@crustjs/utils/json";

import type { DetailsOf, MessageCode, PublicDetails } from "./api/message.ts";
import type { UnknownKeysBrand } from "./validation/shared.ts";

type Level = "notice" | "warning";
// Only erased records must accommodate optional keys inferred for union branches.
type FrozenObject = { readonly [key: string]: FrozenJson | undefined };
type FrozenJson = Exclude<JsonValue, object> | ReadonlyArray<FrozenJson> | FrozenObject;

// Recurse through ReadonlyArray for ordinary arrays: mapping their keys makes
// recursive unions like string | Value[] infinitely circular in TypeScript.
// Keep the mapped form for tuples so their positions survive.
type FrozenFields<T> = { readonly [K in keyof T]: Frozen<Exclude<T[K], undefined>> };
type Frozen<T> = T extends string | number | boolean | null | undefined
	? T
	: T extends ReadonlyArray<infer Item>
		? Array<Item> extends T
			? ReadonlyArray<Frozen<Item>>
			: FrozenFields<T>
		: FrozenFields<T>;

/** A caller-facing advisory made by a single definition. Use that definition's `.is()` to narrow it. */
export class Diagnostic<
	Code extends string = string,
	Severity extends Level = Level,
	Details = FrozenObject | undefined,
> {
	readonly #identity: object;
	readonly code: Code;
	readonly level: Severity;
	readonly message: string;
	readonly details: Details;

	constructor(identity: object, code: Code, level: Severity, message: string, details: Details) {
		this.#identity = identity;
		this.code = code;
		this.level = level;
		this.message = message;
		this.details = details;
		Object.freeze(this);
	}

	static matches(value: unknown, identity?: object): boolean {
		return (
			typeof value === "object" &&
			value !== null &&
			#identity in value &&
			(identity === undefined || value.#identity === identity)
		);
	}
}

interface Payload {
	readonly level: Level;
	readonly message: string;
	readonly details?: object | undefined;
}

function freeze(value: JsonValue): void {
	if (value !== null && typeof value === "object" && !Object.isFrozen(value)) {
		Object.freeze(value);
		for (const item of Object.values(value)) {
			freeze(item);
		}
	}
}

/** The factory and identity guard returned by defineDiagnostic. */
export interface DiagnosticFactory<
	Code extends string,
	Args extends Array<unknown>,
	Severity extends Level,
	Details,
> {
	(...args: Args): Diagnostic<Code, Severity, Frozen<Details>>;
	readonly is: (value: unknown) => value is Diagnostic<Code, Severity, Frozen<Details>>;
}

/**
 * Define an advisory with a stable literal code. Only `level`, `message` and explicit JSON
 * `details` are published alongside the code. The returned factory's `.is()` checks identity,
 * not the code: another definition, a spread copy or parsed JSON never matches.
 */
export function defineDiagnostic<
	const Code extends string,
	Make extends (...args: Array<never>) => Payload,
	const P extends Payload,
>(
	code: MessageCode<Code>,
	make: ((...args: Array<never>) => P &
		UnknownKeysBrand<P, Payload> & {
			readonly details?: PublicDetails<DetailsOf<P>> | undefined;
		}) &
		Make,
): DiagnosticFactory<Code, Parameters<Make>, P["level"], DetailsOf<P>> {
	if (!isErrorCode(code)) {
		throw new TypeError("Invalid diagnostic code");
	}
	const identity = {};
	type Advice = Diagnostic<Code, P["level"], Frozen<DetailsOf<P>>>;
	const create = (...args: Parameters<Make>): Advice => {
		const { level, message, details } = make(...args);
		if ((level !== "notice" && level !== "warning") || typeof message !== "string") {
			throw new TypeError("Expected a diagnostic level and message");
		}
		const copy = details === undefined ? undefined : stringifyJsonValue(details).value;
		if (copy !== undefined) {
			if (!isJsonObject(copy)) {
				throw new TypeError("Diagnostic details must be a JSON object");
			}
			freeze(copy);
		}
		// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- JSON validation copied only the maker's details, preserving their shape, and freeze made the copy deeply read-only.
		return new Diagnostic(identity, code, level, message, copy as Frozen<DetailsOf<P>>);
	};
	return Object.assign(create, {
		is: (value: unknown): value is Advice => Diagnostic.matches(value, identity),
	});
}
