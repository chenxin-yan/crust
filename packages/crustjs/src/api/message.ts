import type { JsonCompatible } from "@crustjs/utils/json";

import type { IsClosedName, IsSeen, IsUnion } from "../validation/shared.ts";

/** A single definition must name one code, not a changing value. */
export type MessageCode<C extends string> = C &
	(IsUnion<C> extends true ? never : IsClosedName<C> extends true ? C : never);

export type DetailsOf<Fields> = Fields extends unknown
	? "details" extends keyof Fields
		? Fields["details"]
		: undefined
	: never;

// An object with symbol properties can satisfy JsonValue structurally, but the
// runtime rejects those keys, including in nested details.
type WithoutSymbolKeys<T, Seen = never> = T extends string | number | boolean | null
	? T
	: T extends object
		? IsSeen<T, Seen> extends true
			? T
			: { [K in keyof T]: K extends symbol ? never : WithoutSymbolKeys<T[K], Seen | T> }
		: T;

/** Check interfaces without requiring a string index signature. Only the outer value must be an object. */
export type PublicDetails<T> = T extends string | number | boolean | ReadonlyArray<unknown>
	? never
	: JsonCompatible<T> & WithoutSymbolKeys<T>;
