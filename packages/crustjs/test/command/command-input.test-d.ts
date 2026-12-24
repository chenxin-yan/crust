import type { JsonValue } from "@crustjs/utils/json";

import type { CommandInputPropertySchema } from "../../src/command/command-input.ts";
import type { Equal, Expect } from "../support/helpers.ts";

type TypeName = "string" | "number" | "integer" | "boolean" | "array" | "object" | "null";
type _Type = Expect<
	Equal<CommandInputPropertySchema["type"], TypeName | ReadonlyArray<TypeName> | undefined>
>;
type _Enum = Expect<
	Equal<CommandInputPropertySchema["enum"], ReadonlyArray<JsonValue> | undefined>
>;
