import type { StandardSchema } from "@crustjs/utils/schema";

import type { ValidateFn } from "./types.ts";

type ValidationResult<Output> = { ok: true; value: Output } | { ok: false; error: string };

/** @internal Validate a value through a Standard Schema, returning the schema's output. */
async function validateWithSchema<Output>(
	schema: StandardSchema<unknown, Output>,
	value: string,
): Promise<ValidationResult<Output>> {
	const result = await schema["~standard"].validate(value);
	const { issues } = result;
	// An empty `issues` list is a failure too, as Standard Schema defines it.
	if (issues) {
		return { ok: false, error: issues[0]?.message || "Validation failed" };
	}
	if ("value" in result) {
		return { ok: true, value: result.value };
	}
	return { ok: false, error: "Validation failed" };
}

export async function validateSubmitValue<Output>(
	value: string,
	schema: StandardSchema<unknown, Output> | undefined,
	validate: ValidateFn<string> | undefined,
): Promise<ValidationResult<Output | string>> {
	if (schema) {
		return validateWithSchema(schema, value);
	}
	if (validate) {
		try {
			await validate(value);
		} catch (error) {
			return { ok: false, error: error instanceof Error ? error.message : "Validation failed" };
		}
	}
	return { ok: true, value };
}
