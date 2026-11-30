import { declareOutput } from "@crustjs/core";
import type { StandardJSONSchema } from "@crustjs/utils/schema";

/**
 * `.output()` of a command whose product is the text it prints, which it also returns: under
 * `--json` the result prints once, as JSON, and nothing reaches stderr. A declaration, not a
 * validator: TypeScript checks what the action returns.
 */
export const textOutput: StandardJSONSchema<string | undefined> = /* @__PURE__ */ declareOutput({
	type: "string",
});
