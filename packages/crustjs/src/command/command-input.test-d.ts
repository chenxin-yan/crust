import type { JsonValue } from "@crustjs/utils/json";

import type { Equal, Expect } from "../../tests/helpers.ts";
import type { CommandInputPropertySchema } from "./command-input.ts";

type TypeName = "string" | "number" | "integer" | "boolean" | "array" | "object" | "null";
type _Type = Expect<
	Equal<CommandInputPropertySchema["type"], TypeName | ReadonlyArray<TypeName> | undefined>
>;
type _Enum = Expect<
	Equal<CommandInputPropertySchema["enum"], ReadonlyArray<JsonValue> | undefined>
>;
