import { PassThrough } from "node:stream";

import { createPlainStyle } from "./index.ts";

// Compile-time regression check; intentionally never invoked.
// A stream that declares no `isTTY`, as a pipe or a file stream does, is an `output`
function _typecheckOutputStream() {
	createPlainStyle({ output: new PassThrough() });
}
