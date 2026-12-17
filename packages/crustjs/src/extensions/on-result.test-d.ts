import type { Equal, Expect } from "../../tests/helpers.ts";
import { onResult } from "./index.ts";

function _resultHandler() {
	onResult((result, ctx) => {
		type _result = Expect<Equal<typeof result, unknown>>;
		// @ts-expect-error -- only the chosen printer gets output streams.
		ctx.stdout("early");
		ctx.exitCode(1);
		return (io) => {
			// @ts-expect-error -- printing cannot decide the invocation status.
			io.exitCode(2);
			io.stderr("diagnostic");
			return "text";
		};
	});
	// @ts-expect-error -- return a lazy printer, not eager text or a replacement result.
	onResult(() => "done");
}
