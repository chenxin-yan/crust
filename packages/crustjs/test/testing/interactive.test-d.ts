import { defineCommand } from "../../src/index.ts";
import type { CapturedExecute } from "../../src/testing/capture.ts";
import { runInteractive } from "../../src/testing/interactive.ts";

async function _typecheckKeysAndDone() {
	const app = defineCommand("cli").add(defineCommand("ask").action(() => {}));
	const run = runInteractive(app, ["ask", "--verbose"], { env: {}, cwd: "fixtures", raw: true });
	run.keys("return", "down", "space", "ctrl+c", "ctrl+d");
	// @ts-expect-error -- a misspelled key name is a compile error, not a runtime throw
	run.keys("entr");
	// @ts-expect-error -- text goes through type(), not keys()
	run.keys("y");
	// @ts-expect-error -- ctrl takes one letter
	run.keys("ctrl+enter");
	run.resize(40, 10);
	run.cancel();
	const result: CapturedExecute = await run.done;
	return result;
}
