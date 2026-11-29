import { operations } from "./operations.ts";
import type { Diagnostic, Operation, Param } from "./operations.ts";

// Compile-time regression checks; intentionally never invoked.
function _typecheckOperations() {
	const result: { operations: Array<Operation>; diagnostics: Array<Diagnostic> } = operations({
		paths: {},
	});
	const [op] = result.operations;
	if (op === undefined) {
		return;
	}

	const method: "get" | "put" | "post" | "delete" | "options" | "head" | "patch" | "trace" =
		op.method;
	const location: "path" | "query" | "header" | "cookie" = (op.params[0] as Param).in;
	const found: Diagnostic["code"] = result.diagnostics[0]!.code;
	void [method, location, found];

	// @ts-expect-error the method is lowercase, as in the spec
	const upper: "GET" = op.method;
	// @ts-expect-error the model is read-only plain data
	op.params.push({ name: "x", in: "query", required: false });
	const schema = op.params[0]?.schema;
	if (typeof schema === "object") {
		const keyword: unknown = schema.type;
		// @ts-expect-error a schema may be the document's own object, so its keywords are read-only
		schema.type = keyword;
	}
	// @ts-expect-error an unknown diagnostic code
	const code: Diagnostic["code"] = "unknown-code";
	void [upper, code];
}
void _typecheckOperations;
