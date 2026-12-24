//#region quick
import { createLogger, text } from "@crustjs/log";

const log = createLogger({ sink: text() });
log.info("Server started", { host: "localhost", port: 3000 });
log.warn("Retrying request", { method: "POST", path: "/v1/deploys", attempt: 2 });
//#endregion

//#region machine
import { jsonLines } from "@crustjs/log";

const machine = createLogger({ sink: jsonLines(), level: "debug" });
const api = machine.child({ service: "api" });
api.info("Listening", { port: 3000 });
//#endregion

//#region custom
import type { LogEvent } from "@crustjs/log";

const events: Array<LogEvent> = [];
const captured = createLogger({ sink: (event) => events.push(event) });
captured.error("Upload failed", { error: new Error("Offline") });
//#endregion

//#region context
import { defineCommand, defineContext } from "crustjs";
import { json } from "crustjs/extensions";

const logging = defineContext("log")
	.flags({ verbose: { type: "boolean", short: "v" } })
	.setup(({ flags, stderr }) =>
		createLogger({
			level: flags.verbose ? "debug" : "info",
			sink: text({ output: stderr }),
		}),
	);

const app = defineCommand("deploy")
	.extend(json())
	.provide(logging())
	.use(logging)
	.action(async ({ ctx }) => {
		(await ctx.log).debug("Uploading", { files: 3 });
		return { deployed: true };
	});
//#endregion

//#region capture
import assert from "node:assert/strict";

import { captureExecute } from "crustjs/testing";

const result = await captureExecute(app, ["-v", "--json"]);
assert.equal(result.exitCode, 0);
assert.equal(result.stderr, "debug  Uploading  files: 3\n");
assert.equal(result.stdout, '{"deployed":true}\n');
//#endregion
