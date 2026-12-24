// Compiled with `exactOptionalPropertyTypes` (on in the shared tsconfig), as a consumer would:
// every app `execute()` accepts is one `captureExecute()` accepts.
import { defineCommand } from "../../src/index.ts";
import { captureExecute } from "../../src/testing/index.ts";

declare const maybeEnv: Record<string, string | undefined> | undefined;
declare const maybeCwd: string | undefined;
declare const maybeRaw: boolean | undefined;

const app = defineCommand("tool").add(
	defineCommand("deploy").action(({ stdout }) => stdout("deployed")),
);

async function _capturesAnApp() {
	const result = await captureExecute(app, ["deploy"]);
	const code: number = result.exitCode;
	await captureExecute(app, ["deploy"], { env: {} });
	// Options filled from optional values accept an explicit `undefined`.
	await captureExecute(app, ["deploy"], { env: maybeEnv, cwd: maybeCwd, raw: maybeRaw });
	await captureExecute(app, ["deploy"], { stdin: "input", isTTY: true, columns: 120 });
	// @ts-expect-error -- only a terminal has a width
	await captureExecute(app, ["deploy"], { columns: 120 });
	return code;
}
