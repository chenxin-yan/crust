import type { JsonCompatible } from "@crustjs/utils/json";

import type { IsClosedName, IsUnion } from "../validation/shared.ts";

/** A single definition must name one code, not a changing value. */
export type MessageCode<C extends string> = C &
	(IsUnion<C> extends true ? never : IsClosedName<C> extends true ? C : never);

export type DetailsOf<Fields> = Fields extends unknown
	? "details" extends keyof Fields
		? Fields["details"]
		: undefined
	: never;

/** Check interfaces without requiring a string index signature. Only the outer value must be an object. */
export type PublicDetails<T> = T extends ReadonlyArray<unknown> ? never : JsonCompatible<T>;
