import { operations } from "./operations.ts";

// Compile-time regression checks; intentionally never invoked.
function _typecheckOperations() {
	const [op] = operations({ paths: {} }).operations;
	if (op === undefined) {
		return;
	}

	// @ts-expect-error the model is read-only plain data
	op.params.push({ name: "x", in: "query", required: false });
	const schema = op.params[0]?.schema;
	if (typeof schema === "object") {
		// @ts-expect-error a schema may be the document's own object, so its keywords are read-only
		schema.type = "string";
	}
}
void _typecheckOperations;
