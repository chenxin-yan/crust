import { describe, expect, it } from "vite-plus/test";

import { defineCommand, defineExtension } from "../index.ts";
import { captureExecute } from "../testing/index.ts";
import { help } from "./help.ts";
import { version } from "./version.ts";

describe("built-in extensions", () => {
	it("lets official help coexist with a user Extension named help", async () => {
		let userHelpRan = false;
		const app = defineCommand("app")
			.extend(defineExtension("help").setup(() => void (userHelpRan = true)))
			.extend(help());

		const { stdout } = await captureExecute(app, []);

		expect(userHelpRan).toBe(true);
		expect(stdout).toContain("Usage:");
	});

	it.each([
		["help first", () => [help(), version()] as const],
		["version first", () => [version(), help()] as const],
	])("lets --version run on a root without an action (%s)", async (_, extensions) => {
		const app = defineCommand("app", { version: "1.2.3" })
			.extend(...extensions())
			.add(defineCommand("build").action(() => {}));

		expect((await captureExecute(app, ["--version"])).stdout).toBe("app v1.2.3\n");
		expect((await captureExecute(app, ["--help"])).stdout).toContain("Usage:");
		expect((await captureExecute(app, [])).stdout).toContain("Usage:");
	});
});
