import { describe, expect, it } from "vite-plus/test";

import { executeCrust } from "../../tests/helpers.ts";
import { defineExtension } from "../api/extension.ts";
import { defineCommand } from "./crust.ts";
import { snapshot } from "./invocation.ts";
import { at } from "./run-invocation.ts";

describe("Extension placement", () => {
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
		await expect(
			snapshot(
				root.add(defineCommand("child").extend(defineExtension("shell", { scope: "root" }))),
			),
		).rejects.toThrow(/application root/);
		await expect(
			snapshot(
				root
					.extend(defineExtension("fallback").noAction(() => {}))
					.add(defineCommand("child").extend(defineExtension("another").noAction(() => {}))),
			),
		).rejects.toThrow(/noAction/);
	});
});
