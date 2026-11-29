import type { JsonObject } from "@crustjs/utils/json";
import type { StandardJSONSchema } from "@crustjs/utils/schema";

/**
 * `.output()` of a command whose product is what it prints, which it also returns: under
 * `--json` the result prints once, as JSON, and nothing reaches stderr. A declaration, not a
 * validator: TypeScript checks what the action returns.
 */
export function printedOutput<T>(jsonSchema: JsonObject): StandardJSONSchema<T> {
	return {
		"~standard": {
			version: 1,
			vendor: "crust",
			jsonSchema: { input: () => jsonSchema, output: () => jsonSchema },
		},
	};
}

/** {@link printedOutput} of a command that prints text. */
export const textOutput: StandardJSONSchema<string | undefined> = /* @__PURE__ */ printedOutput({
	type: "string",
});
