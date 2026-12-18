import type { StandardJSONSchema } from "@crustjs/utils/schema";

import { declareResult } from "../parsing/schema.ts";

/** A text result that tooling can advertise without loading a validator. */
export const textOutput: StandardJSONSchema<string | undefined> = /* @__PURE__ */ declareResult({
	type: "string",
});
