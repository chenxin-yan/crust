//#region run
// @types: bun
// ---cut---
import { expect, test } from "bun:test";

import { defineCommand, run } from "crustjs";

const app = defineCommand("app").action(({ stdout }) => {
	stdout("first\nsecond");
	return 3;
});

test("returns output and the action result", async () => {
	const outcome = await run(app, []);
	//    ^?

	expect(outcome.stdout).toBe("first\nsecond\n");
	expect(outcome.status).toBe("completed");
	// [!code highlight]
	if (outcome.status === "completed") {
		expect(outcome.result).toBe(3);
		//             ^?
	}
});
//#endregion

//#region env
import { captureExecute, withEnv } from "crustjs/testing";

const whoami = defineCommand("whoami")
	.flags({ token: { type: "string", env: "APP_TOKEN" } })
	.action(({ flags, stdout }) => {
		stdout(flags.token ?? "anonymous");
		return flags.token;
	});

test("reads its token from the environment the test sets", async () => {
	// An empty environment: nothing from the shell running the tests.
	expect(await captureExecute(whoami, [], { env: {} })).toEqual({
		stdout: "anonymous\n",
		stderr: "",
		exitCode: 0,
	});
	// A typed run() keeps its typed result inside withEnv().
	const outcome = await withEnv({ APP_TOKEN: "t0ken" }, () => run(whoami, []));
	expect(outcome).toMatchObject({ status: "completed", result: "t0ken" });
});
//#endregion

//#region capture-execute
test("captures terminal errors", async () => {
	const result = await captureExecute(app, ["--unknown"]);

	expect(result.stdout).toBe("");
	// [!code highlight:2]
	expect(result.stderr).toBe('Error: Unknown flag "--unknown"\n');
	expect(result.exitCode).toBe(2);
});
//#endregion

//#region interactive
import { input } from "@crustjs/prompts";
import { runInteractive } from "crustjs/testing/interactive";

const greeting = defineCommand("greet").action(async ({ stderr }) => {
	const name = await input({ message: "Name?" });
	stderr(`Hello, ${name}!`);
});

test("drives a prompt", async () => {
	const session = runInteractive(greeting, []);
	await session.waitFor(/Name\?/);
	session.type("Ada");
	session.keys("return");

	expect(await session.done).toEqual({ stdout: "", stderr: "Hello, Ada!\n", exitCode: 0 });
	expect(session.screen()).toContain("Name? Ada");
});
//#endregion
