import { describe, expect, it } from "vite-plus/test";

import { defineContext } from "../../src/api/context.ts";
import { defineExtension } from "../../src/api/extension.ts";
import { defineCommand } from "../../src/command/crust.ts";
import type { AnyCommandDefinition } from "../../src/command/crust.ts";
import { bindDefaults } from "../../src/command/input-binding.ts";
import { snapshot } from "../../src/command/invocation.ts";
import { at } from "../../src/command/run-invocation.ts";
import { captureExecute } from "../../src/testing/index.ts";
import { executeCrust } from "../support/helpers.ts";

function profile(region: string, color?: string) {
	return defineExtension(region).defaults((ctx) => {
		bindDefaults(ctx, { flags: color ? { region, color } : { region } });
	});
}

describe("Extension placement", () => {
	it("identifies the nearest contributor and inherits it on ordinary children", async () => {
		const seen: Array<string | undefined> = [];
		const info = defineCommand("info").add(defineCommand("detail").action(() => 1));
		const feature = defineCommand("feature").extend(defineExtension("inner").add(info));
		const outer = defineExtension("outer")
			.add(feature)
			.preRun(({ command }) => {
				seen.push(command.extension);
			});
		const app = defineCommand("cli").extend(outer);
		await executeCrust(app, ["feature", "info", "detail"]);
		const tree = await snapshot(app);
		expect(tree.subCommands.feature?.extension).toBe("outer");
		expect(tree.subCommands.feature?.subCommands.info?.extension).toBe("inner");
		expect(seen).toEqual(["inner"]);
	});

	it("finds the attached definition itself without mistaking a renamed copy for it", async () => {
		const seen: Array<ReadonlyArray<string> | undefined> = [];
		const observer = defineExtension("observer").preRun(({ commandPathOf }) => {
			seen.push(commandPathOf(billing));
		});
		const billing = defineCommand("billing")
			.extend(observer)
			.add(defineCommand("read").action(() => 1));
		const app = defineCommand("cli").add(billing, billing.as("copy"));
		await executeCrust(app, ["billing", "read"]);
		await executeCrust(app, ["copy", "read"]);
		expect(seen).toEqual([["cli", "billing"], undefined]);
	});

	it("keeps identity lookup, local flags, hooks and cleanup on the selected path", async () => {
		const events: Array<string> = [];
		const observe = (id: string) =>
			defineExtension(id)
				.setup(({ defer, scope, rootCommand, commandPath }) => {
					events.push(
						[
							id,
							scope.path.join("/"),
							scope.command.meta.name,
							rootCommand.meta.name,
							commandPath.join("/"),
						].join(":"),
					);
					defer(() => {
						events.push(`${id}:dispose`);
					});
				})
				.preRun(() => {
					events.push(`${id}:pre`);
				})
				.postRun((_, result) => {
					events.push(`${id}:${result.status}`);
				});
		const list = defineCommand("list", { aliases: ["ls"] }).action(() => 42);
		const policy = observe("policy")
			.flags({ summary: { type: "boolean" } })
			.globalFlags({ approved: { type: "boolean" } })
			.preRun(({ flags, commandPathOf }) => {
				if (!flags.approved) {
					throw new Error("approval required");
				}
				events.push(`target:${commandPathOf(list)?.join("/")}`);
			});
		const billing = defineCommand("billing").extend(policy).add(list);
		const app = defineCommand("cli")
			.extend(observe("root"))
			.add(
				defineCommand("status").action(() => "ready"),
				billing,
				defineCommand("remote").add(billing.as("replica")),
			);
		const result = await at(app, ["remote", "replica", "ls"]).run({ flags: { approved: true } });
		expect(result).toMatchObject({ status: "completed", result: 42 });
		expect(events).toEqual([
			"root:cli:cli:cli:cli/remote/replica/list",
			"policy:cli/remote/replica:replica:cli:cli/remote/replica/list",
			"root:pre",
			"target:cli/remote/replica/list",
			"policy:completed",
			"root:completed",
			"policy:dispose",
			"root:dispose",
		]);
		events.length = 0;
		expect((await executeCrust(app, ["status", "--approved"])).stderr).toContain("Unknown flag");
		expect((await executeCrust(app, ["billing", "list", "--summary"])).stderr).toContain(
			"Unknown flag",
		);
		expect(events).toEqual([]);
		expect((await executeCrust(app, ["billing", "list"])).stderr).toContain("approval required");
		expect(events.slice(-4)).toEqual([
			"policy:failed",
			"root:failed",
			"policy:dispose",
			"root:dispose",
		]);
	});

	it("uses the matched prefix on errors without entering setup or repeating routing", async () => {
		const seen: Array<string> = [];
		const hook = (id: string) =>
			defineExtension(id)
				.setup(() => {
					seen.push("setup");
				})
				.onError((_, ctx) => {
					seen.push(`${id}:${ctx.scope.command.meta.name}:${ctx.commandPath.join("/")}`);
				});
		const app = defineCommand("cli")
			.extend(hook("a"))
			.add(
				defineCommand("group", { aliases: ["g"] })
					.extend(hook("b"))
					.add(defineCommand("leaf")),
			);
		await executeCrust(app, ["g", "unknown"]);
		await executeCrust(app, ["unknown"]);
		expect(seen).toEqual(["a:cli:cli/group", "b:group:cli/group", "a:cli:cli"]);
	});

	it("keeps the matched path when an invocation override fails before setup", async () => {
		const events: Array<string> = [];
		const watch = (id: string) =>
			defineExtension(id)
				.setup(() => {
					events.push("unexpected setup");
				})
				.onError((_, ctx) => {
					events.push(`${id}:${ctx.commandPath.join("/")}`);
				});
		const db = defineContext("db")
			.flags({ region: { type: "string" } })
			.setup(() => 1);
		const incompatible = defineContext("db").setup(() => 1);
		const group = defineCommand("group")
			.extend(watch("nested"))
			.add(
				defineCommand("leaf")
					.use(db)
					.action(() => 42),
			);
		const app = defineCommand("cli").extend(watch("root")).provide(db()).add(group);
		const outcome = await captureExecute(app, ["group", "leaf"], { provide: [incompatible()] });
		expect(outcome.stderr).toContain("does not own the same flags");
		expect(events).toEqual(["root:cli/group/leaf", "nested:cli/group/leaf"]);
	});

	it("scopes contributed children, local handlers and section targets to their placement", async () => {
		const info = defineExtension("info")
			.flags({ summary: { type: "boolean" } })
			.handle("summary", ({ stdout }) => stdout("policy"))
			.add(defineCommand("about").action(() => 1))
			.sections(({ meta }) => [{ command: ["about"], title: "Source", body: meta.name }]);
		const host = defineExtension("host").sections(() => [
			{ command: ["copy", "about"], title: "Parent", body: "cli" },
		]);
		const group = defineCommand("g")
			.extend(info)
			.add(
				defineCommand("leaf")
					.flags({ summary: { type: "boolean" } })
					.action(({ flags, stdout }) => stdout(String(flags.summary))),
			);
		const app = defineCommand("cli").extend(host).add(group.as("copy"));
		expect((await executeCrust(app, ["copy", "--summary"])).stdout).toBe("policy");
		expect((await executeCrust(app, ["copy", "leaf", "--summary"])).stdout).toBe("true");
		const tree = await snapshot(app);
		expect(tree.subCommands.copy?.subCommands.about).toMatchObject({
			extension: "info",
			meta: {
				sections: [
					{ title: "Parent", body: "cli" },
					{ title: "Source", body: "copy" },
				],
			},
		});
		expect(tree.subCommands.about).toBeUndefined();
	});

	it("tries local result decisions in registration order before falling back to the host", async () => {
		const changes = defineExtension("changes").onResult((result) =>
			result === "changed" ? { exitCode: 1 } : undefined,
		);
		const local = defineExtension("local").onResult((result) =>
			result === "clean" ? undefined : { print: () => "local" },
		);
		const check = defineCommand("check")
			.extend(changes, local)
			.add(
				defineCommand("format").action(() => "changed"),
				defineCommand("lint").action(() => "clean"),
			);
		const app = defineCommand("cli")
			.extend(defineExtension("host").onResult(() => ({ print: () => "host" })))
			.add(check);
		// A host printer must not replace or supplement the local exit-code decision.
		expect(await captureExecute(app, ["check", "format"])).toEqual({
			exitCode: 1,
			stdout: "",
			stderr: "",
		});
		expect(await captureExecute(app, ["check", "lint"])).toEqual({
			exitCode: 0,
			stdout: "host\n",
			stderr: "",
		});
	});

	it("fills each missing value from the nearest scope in registration order", async () => {
		const show = defineCommand("show")
			.flags({ region: { type: "string" }, color: { type: "string" } })
			.action(({ flags }) => flags);
		const app = defineCommand("cli")
			.extend(profile("host", "blue"))
			.add(defineCommand("billing").extend(profile("first"), profile("second")).add(show));
		const command = at(app, ["billing", "show"]);
		expect(await command.run()).toMatchObject({ result: { region: "first", color: "blue" } });
		expect(await command.run({ flags: { region: "explicit" } })).toMatchObject({
			result: { region: "explicit", color: "blue" },
		});
	});

	it("does not unwind a child whose parent setup failed", async () => {
		const events: Array<string> = [];
		const observer = (id: string) =>
			defineExtension(id)
				.setup(({ defer }) => {
					events.push(id);
					defer(() => {
						events.push(`dispose:${id}`);
					});
					if (id === "outer") {
						throw new Error("no connection");
					}
				})
				.onError(() => {
					events.push(`error:${id}`);
				})
				.postRun(() => {
					events.push(`post:${id}`);
				});
		const app = defineCommand("cli")
			.extend(observer("outer"))
			.add(
				defineCommand("leaf")
					.extend(observer("inner"))
					.action(() => 1),
			);
		expect((await executeCrust(app, ["leaf"])).stderr).toContain("no connection");
		expect(events).toEqual(["outer", "error:outer", "post:outer", "dispose:outer"]);
	});

	it("rejects duplicate owners on a path and never strips root-only behavior", async () => {
		const first = defineExtension("audit");
		const root = defineCommand("cli").extend(first);
		await expect(
			snapshot(root.add(defineCommand("child").extend(defineExtension("audit")))),
		).rejects.toThrow(/already registered/);
		const child: AnyCommandDefinition = defineCommand("child").extend(
			defineExtension("shell", { scope: "root" }),
		);
		await expect(snapshot(root.add(child))).rejects.toThrow(/application root/);
		await expect(
			snapshot(
				root
					.extend(defineExtension("fallback").noAction(() => {}))
					.add(defineCommand("child").extend(defineExtension("another").noAction(() => {}))),
			),
		).rejects.toThrow(/noAction/);
	});
});
