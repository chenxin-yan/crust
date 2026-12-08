// The public surface: the types `.each()` and the overrides name.
import type { Operation, OperationOverride } from "./index.ts";

// Compile-time regression checks; intentionally never invoked.
function _typecheckPublicTypes(op: Operation, override: OperationOverride) {
	const _method: "get" | "put" | "post" | "delete" | "options" | "head" | "patch" | "trace" =
		op.method;
}
