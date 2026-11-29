import type { StandardTyped } from "@crustjs/utils/schema";

/**
 * `.output()` of the `completion` command, whose product is the script it prints and may return:
 * under `--json` that text prints once, as a JSON string, and nothing reaches stderr.
 * It has no JSON Schema, so MCP does not require a string from `completion --output-dir`,
 * which returns nothing. A declaration, not a validator: TypeScript checks what the action returns.
 */
export const textOutput: StandardTyped<string | undefined> = {
	"~standard": { version: 1, vendor: "crust" },
};
