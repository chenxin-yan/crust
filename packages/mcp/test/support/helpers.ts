import { isJsonObject } from "@crustjs/utils/json";
import type { JsonObject, JsonValue } from "@crustjs/utils/json";
import type { StandardJSONSchema, StandardSchema } from "@crustjs/utils/schema";

export const passthrough: StandardSchema = {
	"~standard": { version: 1, vendor: "test", validate: (value) => ({ value }) },
};

export function jsonSchemaOutput(jsonSchema: JsonObject): StandardSchema & StandardJSONSchema {
	return {
		"~standard": {
			...passthrough["~standard"],
			jsonSchema: { input: () => jsonSchema, output: () => jsonSchema },
		},
	};
}

export function jsonObject(value: JsonValue | undefined, what: string): JsonObject {
	if (!isJsonObject(value)) {
		throw new Error(`Expected ${what} to be a JSON object`);
	}
	return value;
}

export function defined<T>(value: T | null | undefined, what: string): T {
	if (value === null || value === undefined) {
		throw new Error(`Expected ${what}`);
	}
	return value;
}
