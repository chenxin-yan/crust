import assert from "node:assert/strict";
import { test } from "node:test";

import { run } from "crustjs";
import { captureExecute } from "crustjs/testing";

import { app } from "./app.ts";

test("returns the greeting as data", async () => {
	const outcome = await run(app, []);
	assert.equal(outcome.status, "completed");
	assert.deepEqual(outcome.result, { name: "world", greeting: "Hello" });
});

test("greets by name", async () => {
	const { stdout, exitCode } = await captureExecute(app, ["Ada", "--greet", "Hi"]);

	assert.equal(exitCode, 0);
	assert.equal(stdout, "Hi, Ada!\n");
});
