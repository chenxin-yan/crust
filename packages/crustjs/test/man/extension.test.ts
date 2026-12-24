import { describe, expect, it } from "vite-plus/test";

import { defineCommand } from "../../src/index.ts";
import { man } from "../../src/man/extension.ts";
import { runBuildHooks } from "../support/build-hooks.ts";

describe("man Extension", () => {
	it("returns a page per visible command, named by its path, in a configurable section", async () => {
		const app = defineCommand("demo", { description: "Demo CLI" })
			.add(defineCommand("remote").add(defineCommand("add").action(() => {})))
			.add(defineCommand("internal", { hidden: true }).action(() => {}))
			.extend(man({ section: 5 }));
		const { files } = await runBuildHooks(app);

		expect([...files.keys()]).toEqual(["man/demo.5", "man/demo-remote.5", "man/demo-remote-add.5"]);
		expect(files.get("man/demo.5")).toContain(".Dt DEMO 5");
		expect(files.get("man/demo-remote-add.5")).toContain(".Nm demo-remote-add\n");
		expect(files.get("man/demo-remote-add.5")).toContain(".Xr demo-remote 5\n");
	});

	it("rejects root names that are not installed command names", async () => {
		const { error } = await runBuildHooks(defineCommand("foo/bar").extend(man()));

		expect(error).toContain('Manual name "foo/bar" is not a valid command name');
	});

	it("rejects a page name that is not an installed command name, naming the command", async () => {
		const app = defineCommand("demo").add(defineCommand("do:it").action(() => {}));
		const { error } = await runBuildHooks(app.extend(man()));

		expect(error).toContain(
			'Manual name "demo-do:it" (command "do:it") is not a valid command name',
		);
	});
});
