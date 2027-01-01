import { spawnSync } from "node:child_process";
import { getEventListeners } from "node:events";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { PassThrough, Readable } from "node:stream";
import { pathToFileURL } from "node:url";

import { BUILD_OUT_DIR_ENV } from "@crustjs/utils/artifacts";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import { defineContext } from "../../src/api/context.ts";
import { defineExtension } from "../../src/api/extension.ts";
import type { ExtensionContext } from "../../src/api/extension.ts";
import { defineCommand } from "../../src/command/crust.ts";
import type { AnyCommandDefinition, AnyCrust } from "../../src/command/crust.ts";
import { execute } from "../../src/command/execute-invocation.ts";
import { SNAPSHOT_PATH_ENV } from "../../src/command/invocation.ts";
import { run } from "../../src/command/run-invocation.ts";
import type { CommandSnapshot } from "../../src/command/snapshot.ts";
import {
	defined,
	executeCrust,
	extraKeys,
	extraValues,
	lineSink,
	messageOf,
} from "../support/helpers.ts";

describe("Invocation pipeline internal seam — snapshot protocol", () => {
	let exitCalls: Array<number | string | null | undefined>;
	let errorCalls: Array<string>;
	const io = {
		stderr: { write: (chunk: string | Uint8Array) => lineSink(errorCalls).write(chunk) },
	};
	let tempDirs: Array<string>;

	beforeEach(() => {
		exitCalls = [];
		errorCalls = [];
		tempDirs = [];
		vi.spyOn(process, "exit").mockImplementation((code) => {
			exitCalls.push(code);
			throw new Error(`process.exit(${code ?? "undefined"}) was called during snapshot`);
		});
	});

	afterEach(async () => {
		vi.restoreAllMocks();
		vi.unstubAllEnvs();
		await Promise.all(tempDirs.map((path) => rm(path, { recursive: true, force: true })));
	});

	async function stubBuildEnv() {
		const directory = await mkdtemp(join(tmpdir(), "crust-core-snapshot-test-"));
		tempDirs.push(directory);
		const path = join(directory, "command.json");
		const outDir = join(directory, "output");
		vi.stubEnv(SNAPSHOT_PATH_ENV, path);
		vi.stubEnv(BUILD_OUT_DIR_ENV, outDir);
		return { path, outDir };
	}

	// Vitest runs this under Node, whose stack is formatted when it is read, not when it is captured.
	it("writes which file defines each command beside the snapshot", async () => {
		const { path } = await stubBuildEnv();
		vi.stubEnv(BUILD_OUT_DIR_ENV, undefined);
		const here = defineCommand("here").action(() => {});
		const app = defineCommand("sources")
			.add(here, here.as("copy"))
			.add(defineCommand("inline").action(() => {}));

		await expect(execute(app, { argv: [], io })).rejects.toThrow("process.exit(0) was called");

		const sources: unknown = JSON.parse(
			await readFile(join(dirname(path), "command-sources.json"), "utf8"),
		);
		expect(sources).toEqual([
			{ path: ["here"], file: expect.stringMatching(/invocation\.test\.ts$/) },
			{ path: ["copy"], file: expect.stringMatching(/invocation\.test\.ts$/) },
			{ path: ["inline"], file: expect.stringMatching(/invocation\.test\.ts$/) },
		]);
	});

	it("writes a snapshot, exits zero, and skips dispatch", async () => {
		const { path } = await stubBuildEnv();
		// No build output directory: the protocol still writes the snapshot.
		vi.stubEnv(BUILD_OUT_DIR_ENV, undefined);
		let actionRan = false;
		let preRunRan = false;
		const spy = defineExtension("spy").preRun(() => {
			preRunRan = true;
		});
		const app = defineCommand("build-subprocess", { description: "Snapshot test" })
			.extend(spy)
			.action(() => {
				actionRan = true;
			});

		await expect(execute(app, { argv: [], io })).rejects.toThrow("process.exit(0) was called");

		expect(exitCalls).toEqual([0]);
		expect(actionRan).toBe(false);
		expect(preRunRan).toBe(false);
		expect(JSON.parse(await readFile(path, "utf8"))).toMatchObject({
			meta: { name: "build-subprocess", description: "Snapshot test" },
			hasAction: true,
		});
	});

	it("says why the snapshot cannot be written when an owned key holds a BigInt", async () => {
		await stubBuildEnv();
		const app = defineCommand("build-subprocess")
			.extend(defineExtension("owner").owns(...extraKeys("quota")))
			.flags({ limit: { type: "number", ...extraValues({ quota: 1n }) } })
			.action(() => {});

		await expect(execute(app, { argv: [], io })).rejects.toThrow("process.exit(1) was called");

		expect(errorCalls.join("\n")).toMatch(
			/^The Command Snapshot cannot be written as JSON: .*BigInt.*\nA default, or a definition key an Extension owns, holds a value JSON cannot carry/s,
		);
	});

	it("runs build hooks in registration order", async () => {
		const { path, outDir } = await stubBuildEnv();
		const calls: Array<string> = [];
		const app = defineCommand("build-subprocess")
			.extend(
				defineExtension("first").build((ctx) => {
					expect(Object.isFrozen(ctx.snapshot)).toBe(true);
					expect(ctx.snapshot.meta.name).toBe("build-subprocess");
					// The output directory is owned by core; a hook has no handle to write beside its returned files.
					expect(Object.keys(ctx)).toEqual(["snapshot", "scope", "stderr"]);
					ctx.stderr("First build note");
					expect(ctx.scope.command).toBe(ctx.snapshot);
					calls.push("first");
					return [
						{ path: String.raw`first\one.txt`, content: "one" },
						{ path: "nested/../first-two.txt", content: new TextEncoder().encode("two") },
					];
				}),
				defineExtension("runtime-only"),
				defineExtension("second").build(() => {
					calls.push("second");
					return [];
				}),
			)
			.action(() => {
				calls.push("action");
			});

		await expect(execute(app, { argv: [], io })).rejects.toThrow("process.exit(0) was called");

		expect(calls).toEqual(["first", "second"]);
		expect(errorCalls).toEqual(["First build note"]);
		// The report lists exactly the written paths; core wrote them, not the hook.
		expect(JSON.parse(await readFile(join(dirname(path), "build-report.json"), "utf8"))).toEqual({
			extensions: [
				{ id: "first", files: ["first/one.txt", "first-two.txt"] },
				{ id: "second", files: [] },
			],
		});
		expect(await readFile(join(outDir, "first", "one.txt"), "utf8")).toBe("one");
		expect(await readFile(join(outDir, "first-two.txt"), "utf8")).toBe("two");
	});

	it("runs a shared hook at both placements but writes identical output once", async () => {
		const { path, outDir } = await stubBuildEnv();
		const paths: Array<string> = [];
		const shared = defineExtension("service").build(({ snapshot, scope }) => {
			paths.push(scope.path.join("/"));
			expect(scope.command).toBe(snapshot.subCommands[scope.command.meta.name]);
			return [{ path: "data/index.json", content: new TextEncoder().encode("[]") }];
		});
		const one = defineCommand("east").extend(shared);
		await expect(
			execute(defineCommand("suite").add(one, one.as("mirror")), { argv: [], io }),
		).rejects.toThrow("process.exit(0)");
		expect(paths).toEqual(["suite/east", "suite/mirror"]);
		expect(await readFile(join(outDir, "data/index.json"), "utf8")).toBe("[]");
		expect(JSON.parse(await readFile(join(dirname(path), "build-report.json"), "utf8"))).toEqual({
			extensions: [
				{ id: "service", files: ["data/index.json"] },
				{ id: "service", files: [] },
			],
		});
	});

	it("rejects duplicate files within a later result even when an earlier placement owns the bytes", async () => {
		await stubBuildEnv();
		const file = { path: "data/index.json", content: "[]" };
		const service = defineCommand("east").extend(
			defineExtension("service").build(({ scope }) =>
				scope.command.meta.name === "mirror"
					? [file, { ...file, path: "data/./index.json" }]
					: [file],
			),
		);
		await expect(
			execute(defineCommand("suite").add(service, service.as("mirror")), { argv: [], io }),
		).rejects.toThrow("process.exit(1)");
		expect(errorCalls.join("")).toContain('Artifact path "data/index.json" collides');
	});

	it("rejects different bytes from repeated placements of one build hook", async () => {
		await stubBuildEnv();
		const one = defineCommand("east").extend(
			defineExtension("service").build(({ scope }) => [
				{ path: "data/index.json", content: scope.command.meta.name },
			]),
		);
		await expect(
			execute(defineCommand("suite").add(one, one.as("mirror")), { argv: [], io }),
		).rejects.toThrow("process.exit(1)");
		expect(errorCalls.join("")).toContain('Artifact path "data/index.json" collides');
	});

	it("rejects paths that differ only by case, naming both Extensions and both spellings", async () => {
		const { outDir } = await stubBuildEnv();
		const app = defineCommand("build-subprocess").extend(
			defineExtension("first").build(() => [{ path: "shared/Config.json", content: "first" }]),
			defineExtension("second").build(() => [{ path: "shared/config.json", content: "second" }]),
		);

		await expect(execute(app, { argv: [], io })).rejects.toThrow("process.exit(1) was called");

		expect(errorCalls).toHaveLength(1);
		expect(errorCalls[0]).toMatch(/^Extension "second" build failed:/);
		expect(errorCalls[0]).toContain('"shared/config.json"');
		expect(errorCalls[0]).toContain('"shared/Config.json"');
		expect(errorCalls[0]).toContain('Extension "first"');
		// On a case-insensitive filesystem both spellings name this file; the first hook's content survives.
		expect(await readFile(join(outDir, "shared", "Config.json"), "utf8")).toBe("first");
	});

	it("rejects a path nested under a file an earlier hook produced, before writing", async () => {
		const { outDir } = await stubBuildEnv();
		const app = defineCommand("build-subprocess").extend(
			defineExtension("first").build(() => [{ path: "Foo", content: "first" }]),
			defineExtension("second").build(() => [
				{ path: "second/own.txt", content: "own" },
				{ path: "foo/bar", content: "second" },
			]),
		);

		await expect(execute(app, { argv: [], io })).rejects.toThrow("process.exit(1) was called");

		expect(errorCalls).toHaveLength(1);
		expect(errorCalls[0]).toMatch(/^Extension "second" build failed:/);
		expect(errorCalls[0]).toContain('"foo/bar"');
		expect(errorCalls[0]).toContain('"Foo"');
		expect(errorCalls[0]).toContain('Extension "first"');
		expect(await readFile(join(outDir, "Foo"), "utf8")).toBe("first");
		expect(existsSync(join(outDir, "second"))).toBe(false);
	});

	it("rejects a hook whose own files nest under each other, before writing", async () => {
		const { outDir } = await stubBuildEnv();
		const app = defineCommand("build-subprocess").extend(
			defineExtension("only").build(() => [
				{ path: "foo/bar", content: "nested" },
				{ path: "foo", content: "file" },
			]),
		);

		await expect(execute(app, { argv: [], io })).rejects.toThrow("process.exit(1) was called");

		expect(errorCalls).toHaveLength(1);
		expect(errorCalls[0]).toMatch(/^Extension "only" build failed:/);
		expect(errorCalls[0]).toContain('"foo"');
		expect(errorCalls[0]).toContain('"foo/bar"');
		expect(existsSync(outDir)).toBe(false);
	});

	it("gives every build hook the one snapshot taken before the first", async () => {
		const { path } = await stubBuildEnv();
		const seen: Array<unknown> = [];
		const app = defineCommand("build-subprocess").extend(
			defineExtension("producer").build(({ snapshot }) => {
				seen.push(snapshot);
				return [{ path: "generated-source/marker.txt", content: "ready" }];
			}),
			defineExtension("consumer")
				.sections(() => [{ command: [], title: "Generated source", body: "listed" }])
				.build(({ snapshot }) => {
					seen.push(snapshot);
					return [];
				}),
		);

		await expect(execute(app, { argv: [], io })).rejects.toThrow("process.exit(0) was called");

		expect(seen).toHaveLength(2);
		expect(seen[1]).toBe(seen[0]);
		expect(JSON.parse(await readFile(path, "utf8"))).toMatchObject({
			meta: { sections: [{ title: "Generated source", body: "listed" }] },
		});
	});

	it("runs Extension command declarations once across build hooks", async () => {
		await stubBuildEnv();
		let declarationRuns = 0;
		const app = defineCommand("build-subprocess").extend(
			defineExtension("contributor")
				.add(
					defineCommand("generated").defer((command) => {
						declarationRuns += 1;
						return command;
					}),
				)
				.build(() => []),
			defineExtension("second-hook").build(() => []),
		);

		await expect(execute(app, { argv: [], io })).rejects.toThrow("process.exit(0) was called");

		expect(declarationRuns).toBe(1);
	});

	it("attributes build hook failures to the extension", async () => {
		await stubBuildEnv();
		const app = defineCommand("build-subprocess").extend(
			defineExtension("success").build(({ stderr }) => {
				stderr("Prepared first service");
				return [];
			}),
			defineExtension("broken").build(() => {
				throw new Error("disk full");
			}),
		);

		await expect(execute(app, { argv: [], io })).rejects.toThrow("process.exit(1) was called");

		expect(errorCalls).toEqual(['Extension "broken" build failed: disk full']);
	});

	it.each([
		["an absolute", (outDir: string) => join(outDir, "artifact.txt"), "must be relative"],
		["an escaping", () => "../artifact.txt", "escapes outDir"],
		["a drive-relative", () => "C:../outside.txt", "must be relative"],
		["a normalized drive-relative", () => "nested/../C:/outside.txt", "must be relative"],
		["an outDir-relative dot", () => "./", "must name a file"],
		["a collapsed dot", () => "nested/..", "must name a file"],
	])("rejects %s returned artifact path", async (_label, artifactPath, message) => {
		const { outDir } = await stubBuildEnv();
		const app = defineCommand("build-subprocess").extend(
			defineExtension("unsafe")
				// A valid sibling first: every path is checked before any file is written.
				.build(() => [
					{ path: "valid.txt", content: "valid" },
					{ path: artifactPath(outDir), content: "unsafe" },
				]),
		);

		await expect(execute(app, { argv: [], io })).rejects.toThrow("process.exit(1) was called");

		expect(errorCalls).toHaveLength(1);
		expect(errorCalls[0]).toMatch(/^Extension "unsafe" build failed:/);
		expect(errorCalls[0]).toContain(message);
		expect(existsSync(outDir)).toBe(false);
	});
});

function rootObserver() {
	const roots: Array<CommandSnapshot> = [];
	const observer = defineExtension("observer")
		.preRun((ctx) => void roots.push(ctx.rootCommand))
		.onError((_error, ctx) => {
			roots.push(ctx.rootCommand);
			return () => {};
		});
	return { observer, roots };
}

describe("Invocation pipeline — snapshot projection", () => {
	it("keeps one rootCommand per invocation, including fallback failure rendering", async () => {
		const { observer, roots } = rootObserver();
		const seen: Array<CommandSnapshot> = [];
		const app = defineCommand("app")
			.extend(observer)
			.add(
				defineCommand("sub").action(({ rootCommand, command }) => {
					seen.push(rootCommand, command);
				}),
			)
			.action(() => {});

		await run(app, ["sub"]);
		// An unknown flag fails before dispatch builds a context.
		expect((await executeCrust(app, ["--nope"])).exitCode).toBe(2);

		expect(roots).toHaveLength(2);
		// The action and the preRun hook see one projection, whose child is the routed command.
		expect(seen[0]).toBe(roots[0]);
		expect(defined(roots[0], "a first root snapshot").subCommands.sub).toBe(seen[1]);
		expect(defined(roots[1], "a second root snapshot").subCommands.sub?.meta.name).toBe("sub");
	});

	it("reads child metadata without building the child; reading its body builds it", async () => {
		const built: Array<string> = [];
		const command = (name: string) =>
			defineCommand(name, { description: `${name} command` }).defer((c) => {
				built.push(name);
				return c.flags({ [`${name}-flag`]: { type: "boolean" } }).action(() => {});
			});
		const app = defineCommand("app")
			.add(command("a"), command("b"))
			.action(({ rootCommand }) => {
				const b = defined(rootCommand.subCommands.b, "the b command");
				const before = [...built];
				const meta = { name: b.meta.name, description: b.meta.description };
				const afterMeta = [...built];
				const flags = Object.keys(b.flags);
				return {
					before,
					meta,
					afterMeta,
					flags,
					after: [...built],
					same: rootCommand.subCommands.b === b,
				};
			});

		expect(await run(app, [])).toMatchObject({
			status: "completed",
			result: {
				before: [],
				meta: { name: "b", description: "b command" },
				afterMeta: [],
				flags: ["b-flag"],
				after: ["b"],
				same: true,
			},
		});
	});

	it("reuses rootCommand across invocations once every command is built", async () => {
		const { observer, roots } = rootObserver();
		const built: Array<string> = [];
		const command = (name: string) =>
			defineCommand(name).defer((c) => {
				built.push(name);
				return c.action(() => {});
			});
		const app = defineCommand("app").extend(observer).add(command("a"), command("b"));

		await run(app, ["a"]);
		await run(app, ["a"]);
		// Deciding reuse must not build the pending sibling.
		expect(built).toEqual(["a"]);
		expect(roots[1]).not.toBe(roots[0]);

		await run(app, ["b"]);
		await run(app, ["b"]);
		expect(roots).toHaveLength(4);
		expect(roots[3]).toBe(roots[2]);
	});

	it("keeps routed snapshot identity when reading a pending child makes the root reusable", async () => {
		const app = defineCommand("app").add(
			defineCommand("group")
				.add(defineCommand("leaf").action(() => {}))
				.action((ctx) => {
					const command = ctx.command;
					expect(command.subCommands.leaf).toBeDefined();
					return ctx.rootCommand.subCommands.group === command && ctx.command === command;
				}),
		);

		for (let invocation = 0; invocation < 3; invocation++) {
			expect(await run(app, ["group"])).toMatchObject({ status: "completed", result: true });
		}
	});

	it("keeps exposed snapshots stable while an overlapping invocation populates shared snapshots", async () => {
		const started = Promise.withResolvers<void>();
		const resume = Promise.withResolvers<void>();
		let first = true;
		const app = defineCommand("app").add(
			defineCommand("group")
				.add(defineCommand("leaf").action(() => {}))
				.action(async (ctx) => {
					const root = ctx.rootCommand;
					const command = ctx.command;
					const nested = root.subCommands.group;
					expect(command.subCommands.leaf).toBeDefined();
					if (first) {
						first = false;
						started.resolve();
						await resume.promise;
					}
					return (
						ctx.rootCommand === root &&
						ctx.command === command &&
						nested === command &&
						root.subCommands.group === command
					);
				}),
		);

		const pending = run(app, ["group"]);
		try {
			await started.promise;
			expect(await run(app, ["group"])).toMatchObject({ status: "completed", result: true });
		} finally {
			resume.resolve();
		}
		expect(await pending).toMatchObject({ status: "completed", result: true });
	});

	it("keeps re-projecting when a URL default would make a reused snapshot stale", async () => {
		const endpoint = new URL("https://a.example/v1");
		const { observer, roots } = rootObserver();
		const app = defineCommand("app")
			.extend(observer)
			.flags({ endpoint: { type: "url", default: endpoint } })
			.action(({ flags }) => flags.endpoint.href);

		await run(app, []);
		endpoint.pathname = "/v2";
		const second = await run(app, []);

		// The action and the snapshot must agree on the shared URL default.
		expect(second).toMatchObject({ status: "completed", result: "https://a.example/v2" });
		expect(roots.map(({ flags }) => flags.endpoint?.default)).toEqual([
			"https://a.example/v1",
			"https://a.example/v2",
		]);
	});

	it("keeps re-projecting when a JSON default would make a reused snapshot stale", async () => {
		const json = ["a"];
		const { observer, roots } = rootObserver();
		const app = defineCommand("app")
			.extend(observer)
			.flags({ data: { type: "json", default: json } })
			.action(() => {});

		await run(app, []);
		json.push("b");
		await run(app, []);

		expect(roots.map(({ flags }) => flags.data?.default)).toEqual([["a"], ["a", "b"]]);
	});
});

function lookup(definitions: ReadonlyArray<AnyCommandDefinition>) {
	const found: Array<unknown> = [];
	const record = (ctx: ExtensionContext) => {
		for (const definition of definitions) {
			found.push(ctx.commandPathOf(definition));
		}
	};
	const observer = defineExtension("observer")
		.postRun(record)
		.onError((_error, ctx) => {
			record(ctx);
			return () => {};
		});
	return { found, observer };
}

describe("Invocation pipeline — commandPathOf", () => {
	const migrate = defineCommand("migrate").action(() => {});
	const db = defineCommand("db", { aliases: ["d"] })
		.add(migrate)
		.action(() => {});
	const status = defineCommand("status").action(() => {});
	const doctor = defineCommand("doctor").action(() => {});
	const unmounted = defineCommand("doctor").action(() => {});
	const tools = defineExtension("tools").add(doctor);

	it("finds the canonical path of an added, nested, or Extension-contributed definition", async () => {
		const renamed = status.as("state");
		const { found, observer } = lookup([migrate, db, doctor, renamed, status, unmounted]);
		const app = defineCommand("app").extend(observer, tools).add(db, renamed);

		expect(await run(app, ["doctor"])).toMatchObject({ status: "completed" });
		expect(found).toEqual([
			["app", "db", "migrate"],
			["app", "db"],
			["app", "doctor"],
			["app", "state"],
			// `.as()` returns a different definition.
			undefined,
			// A name match is not a definition match.
			undefined,
		]);
	});

	it("returns the shallowest path of a definition added more than once", async () => {
		const { found, observer } = lookup([migrate]);
		const app = defineCommand("app").extend(observer).add(db, migrate);

		await run(app, ["db"]);
		expect(found).toEqual([["app", "migrate"]]);
	});

	it("breaks a same-depth tie by the first added, even for integer-like names", async () => {
		const { found, observer } = lookup([migrate]);
		const app = defineCommand("app")
			.extend(observer)
			.add(defineCommand("2").add(migrate))
			.add(defineCommand("1").add(migrate))
			.action(() => {});

		await run(app, []);
		expect(found).toEqual([["app", "2", "migrate"]]);
	});

	it("stops at the first matching parent without expanding a later broken sibling", async () => {
		const { found, observer } = lookup([migrate]);
		const built: Array<string> = [];
		const archive = defineCommand("archive").defer((command) => {
			built.push("archive");
			return command.add(db);
		});
		const broken = defineCommand("broken").defer(() => {
			built.push("broken");
			throw new Error("unrelated declaration");
		});
		const app = defineCommand("app")
			.extend(observer)
			.add(archive, db, broken)
			.action(() => {});

		expect(await run(app, [])).toMatchObject({ status: "completed" });
		expect(found).toEqual([["app", "db", "migrate"]]);
		expect(built).toEqual(["archive"]);
	});

	it("propagates an earlier declaration failure and retries it on the next lookup", async () => {
		let attempts = 0;
		const failure = new Error("first attempt");
		const first = defineCommand("first").defer((command) => {
			if (++attempts === 1) {
				throw failure;
			}
			return command.add(migrate);
		});
		const found: Array<ReadonlyArray<string> | undefined> = [];
		const observer = defineExtension("observer").preRun(({ commandPathOf }) => {
			found.push(commandPathOf(migrate));
		});
		const app = defineCommand("app")
			.extend(observer)
			.add(first, db)
			.action(() => {});

		expect(await run(app, [])).toMatchObject({ status: "failed", error: failure });
		expect(await run(app, [])).toMatchObject({ status: "completed" });
		expect(found).toEqual([["app", "first", "migrate"]]);
	});

	it("finds paths from onError after a failure before dispatch", async () => {
		const { found, observer } = lookup([migrate]);
		const app = defineCommand("app").extend(observer).add(db);

		expect((await executeCrust(app, ["nope"])).exitCode).toBe(2);
		expect(found).toEqual([["app", "db", "migrate"]]);
	});
});

function setUp() {
	const ran: Array<string> = [];
	const trace = defineExtension("trace")
		.globalFlags({ trace: { type: "boolean" } })
		.setup(() => void ran.push("setup"))
		.preRun((ctx) => void ran.push(`preRun ${ctx.commandPath.join(" ")}`));
	const remove = defineCommand("delete")
		.args({ name: "id", type: "string", required: true })
		.flags({
			region: { type: "string", env: "REGION", default: "us" },
			tag: { type: "string", multiple: true, parse: (raw) => raw.toUpperCase() },
			force: { type: "boolean" },
		})
		.action(() => void ran.push("delete action"));
	const users = defineCommand("users", { aliases: ["u"] }).defer((c) => {
		ran.push("users declaration");
		return c.add(remove);
	});
	const teams = defineCommand("teams").defer((c) => {
		ran.push("teams declaration");
		return c.action(() => {});
	});
	const parsed: Array<unknown> = [];
	const preview = (path: ReadonlyArray<string>, argv: ReadonlyArray<string>) =>
		defineExtension("preview").preRun(async (ctx) => {
			parsed.push(await ctx.parseCommandArgv(path, argv));
		});
	const app = (path: ReadonlyArray<string>, argv: ReadonlyArray<string>) =>
		defineCommand("app")
			.extend(trace, preview(path, argv))
			.add(users, teams)
			.add(defineCommand("preview").action(() => void ran.push("preview action")));
	return { ran, parsed, app };
}

const failures = async (path: ReadonlyArray<string>, argv: ReadonlyArray<string>) => {
	const outcome = await run(setUp().app(path, argv), ["preview"]);
	return outcome.status === "failed" ? outcome.error : outcome;
};

describe("Invocation pipeline — parseCommandArgv", () => {
	afterEach(() => vi.unstubAllEnvs());

	it("parses, checks and transforms argv for the command at a path without running it", async () => {
		const { ran, parsed, app } = setUp();
		vi.stubEnv("REGION", "eu");
		const outcome = await run(
			app(["app", "u", "delete"], ["u_1", "--force", "--tag", "a", "--trace"]),
			["preview"],
			{},
		);

		expect(outcome).toMatchObject({ status: "completed" });
		expect(parsed).toEqual([
			{
				// The canonical path, also when routed through an alias.
				path: ["app", "users", "delete"],
				args: { id: "u_1" },
				flags: { force: true, region: "eu", tag: ["A"], trace: true },
				command: expect.objectContaining({
					meta: expect.objectContaining({ name: "delete" }),
					args: [expect.objectContaining({ name: "id", required: true })],
				}),
			},
		]);
		// Only the preview invocation's own hooks and action ran; no sibling declaration was built.
		expect(ran).toEqual(["setup", "preRun app preview", "users declaration", "preview action"]);
	});

	it("returns the snapshot an Extension already holds for a child it read before the parse", async () => {
		const ran: Array<string> = [];
		const teams = defineCommand("teams").defer((c) => {
			ran.push("teams declaration");
			return c.action(() => {});
		});
		const users = defineCommand("users").defer((c) => {
			ran.push("users declaration");
			return c.action(() => {});
		});
		const same: Array<boolean> = [];
		const inspect = defineExtension("inspect").preRun(async (ctx) => {
			// Only the reference: the child is not built yet, so this is its stand-in.
			const held = ctx.rootCommand.subCommands.teams;
			const parsed = await ctx.parseCommandArgv(["app", "teams"], []);
			same.push(parsed.command === held, parsed.command.hasAction);
		});
		const app = defineCommand("app")
			.extend(inspect)
			.add(users, teams)
			.add(defineCommand("preview").action(() => {}));

		expect(await run(app, ["preview"], {})).toMatchObject({ status: "completed" });
		expect(same).toEqual([true, true]);
		// Routing built only the parsed command; the sibling's declaration never ran.
		expect(ran).toEqual(["teams declaration"]);
	});

	it("fails as the command's own invocation would", async () => {
		expect(await failures(["app", "users", "delete"], [])).toMatchObject({
			code: "VALIDATION",
			message: expect.stringContaining("<id>"),
		});
		expect(await failures(["app", "users", "delete"], ["u_1", "--nope"])).toMatchObject({
			code: "PARSE",
			message: expect.stringContaining("--nope"),
		});
		expect(await failures(["app", "users", "nope"], [])).toMatchObject({
			code: "COMMAND_NOT_FOUND",
			details: { input: "nope", commandPath: ["app", "users"] },
		});
		expect(await failures(["other", "users"], [])).toMatchObject({ code: "PARSE" });
	});
});

async function executeCapturing(app: AnyCrust, argv: Array<string>) {
	const stdout: Array<string> = [];
	const stderr: Array<string> = [];
	const exitCode = await execute(app, {
		argv,
		io: { stdout: lineSink(stdout), stderr: lineSink(stderr) },
	});
	return { exitCode, processExitCode: process.exitCode, stdout, stderr };
}

const failingWithExitCode = (error: unknown) =>
	defineCommand("app").action(({ exitCode }) => {
		exitCode(3);
		throw error;
	});

function preserveExitCode() {
	let originalExitCode: typeof process.exitCode;
	beforeEach(() => {
		originalExitCode = process.exitCode;
	});
	afterEach(() => {
		process.exitCode = originalExitCode ?? 0;
	});
}

describe("Invocation pipeline — exit status", () => {
	preserveExitCode();

	it("ends with the last exitCode(n) the action set, and the action carries on", async () => {
		const app = defineCommand("app").action(({ exitCode, stdout }) => {
			exitCode(3);
			exitCode(4);
			stdout("after");
			return "done";
		});
		expect(await executeCapturing(app, [])).toEqual({
			exitCode: 4,
			processExitCode: 4,
			stdout: ["after"],
			stderr: [],
		});
		expect(await run(app, [])).toMatchObject({ status: "completed", result: "done", exitCode: 4 });
	});

	it.each([0, 255])("preserves portable status %i at the boundary", async (code) => {
		const app = defineCommand("app").action(({ exitCode }) => exitCode(code));
		expect(await executeCapturing(app, [])).toMatchObject({
			exitCode: code,
			processExitCode: code,
		});
		expect(await run(app, [])).toMatchObject({ status: "completed", exitCode: code });
	});

	it.each([-1, 1.5, 256])("rejects nonportable action status %s", async (code) => {
		const app = defineCommand("app").action(({ exitCode }) => exitCode(code));
		expect(await executeCapturing(app, [])).toMatchObject({
			exitCode: 1,
			processExitCode: 1,
			stderr: [`Error: exitCode(${code}): expected an integer from 0 to 255.`],
		});
		expect(await run(app, [])).toMatchObject({ status: "failed", exitCode: 1 });
	});

	it("rejects a result decision that would signal success to the shell", async () => {
		const app = defineCommand("app")
			.extend(defineExtension("checks").onResult(() => ({ exitCode: 256 })))
			.action(() => "changed");
		expect(await executeCapturing(app, [])).toMatchObject({
			exitCode: 1,
			processExitCode: 1,
			stderr: ["Error: onResult exitCode 256: expected an integer from 0 to 255."],
		});
		expect(await run(app, [])).toMatchObject({ status: "failed", exitCode: 1 });
	});

	it("ends with a thrown value's portable nonzero exitCode, else 1, whatever exitCode(n) set", async () => {
		const child = Object.assign(new Error("child failed"), { exitCode: 137 });
		expect(await executeCapturing(failingWithExitCode(child), [])).toMatchObject({
			exitCode: 137,
			processExitCode: 137,
			stderr: ["Error: child failed"],
		});
		expect(await run(failingWithExitCode(child), [])).toMatchObject({
			status: "failed",
			exitCode: 137,
		});
		expect((await executeCapturing(failingWithExitCode(new Error("plain")), [])).exitCode).toBe(1);
		expect((await executeCapturing(failingWithExitCode({ exitCode: 1.5 }), [])).exitCode).toBe(1);
		expect((await executeCapturing(failingWithExitCode({ exitCode: "2" }), [])).exitCode).toBe(1);
		expect((await executeCapturing(failingWithExitCode({ exitCode: 0 }), [])).exitCode).toBe(1);
		expect((await executeCapturing(failingWithExitCode({ exitCode: 1e21 }), [])).exitCode).toBe(1);
		for (const exitCode of [-1, 256, 257]) {
			const error = Object.assign(new Error("child failed"), { exitCode });
			expect(await run(failingWithExitCode(error), [])).toMatchObject({
				status: "failed",
				error,
				exitCode: 1,
			});
		}
		expect((await executeCapturing(failingWithExitCode({ exitCode: 255 }), [])).exitCode).toBe(255);
		const revoked = Proxy.revocable({}, {});
		revoked.revoke();
		expect((await executeCapturing(failingWithExitCode(revoked.proxy), [])).exitCode).toBe(1);
		expect(await run(failingWithExitCode(revoked.proxy), [])).toMatchObject({
			status: "failed",
			exitCode: 1,
		});
		// An Extension that fails to apply goes through the same rule.
		const broken = defineCommand("app")
			.extend(
				defineExtension("broken").sections(() => {
					throw child;
				}),
			)
			.action(() => {});
		expect(await executeCapturing(broken, [])).toMatchObject({
			exitCode: 137,
			processExitCode: 137,
		});
	});

	it("ends with 2 for PARSE, VALIDATION, and COMMAND_NOT_FOUND errors", async () => {
		const app = defineCommand("app")
			.flags({ mode: { type: "string", required: true } })
			.add(defineCommand("known").action(() => {}));
		const leaf = defineCommand("leaf")
			.flags({ mode: { type: "string", required: true } })
			.action(() => {});
		expect((await executeCapturing(leaf, ["--nope"])).exitCode).toBe(2);
		expect((await executeCapturing(leaf, [])).exitCode).toBe(2);
		expect((await executeCapturing(app, ["nope"])).exitCode).toBe(2);
		expect(process.exitCode).toBe(2);
		const erased: AnyCrust = leaf;
		expect(await run(erased, [])).toMatchObject({ status: "failed", exitCode: 2 });
	});

	it("ignores process.exitCode set by the action or a hook", async () => {
		const hooks = defineExtension("hooks")
			.onError(() => {
				process.exitCode = 0;
				return () => {};
			})
			.postRun(() => {
				process.exitCode = 9;
			});
		const passing = defineCommand("app")
			.extend(hooks)
			.action(() => {
				process.exitCode = 7;
			});
		expect(await executeCapturing(passing, [])).toMatchObject({ exitCode: 0, processExitCode: 0 });
		const failing = defineCommand("app")
			.extend(hooks)
			.action(() => {
				throw new Error("failed");
			});
		expect(await executeCapturing(failing, [])).toMatchObject({ exitCode: 1, processExitCode: 1 });
		const rewriting = defineCommand("app")
			.extend(
				defineExtension("rewrite").onError((error) => {
					if (!(error instanceof Error)) {
						throw error;
					}
					Object.assign(error, { exitCode: 5 });
				}),
			)
			.action(() => {
				throw Object.assign(new Error("failed"), { exitCode: 3 });
			});
		expect(await executeCapturing(rewriting, [])).toMatchObject({
			exitCode: 3,
			processExitCode: 3,
		});
		const rewritingAfterRun = defineCommand("app")
			.extend(
				defineExtension("rewrite").postRun((_context, outcome) => {
					if (outcome.status === "failed") {
						if (!(outcome.error instanceof Error)) {
							throw outcome.error;
						}
						Object.assign(outcome.error, { exitCode: 5 });
					}
				}),
			)
			.action(() => {
				throw Object.assign(new Error("failed"), { exitCode: 3 });
			});
		expect(await executeCapturing(rewritingAfterRun, [])).toMatchObject({ exitCode: 3 });
		expect(await run(rewritingAfterRun, [])).toMatchObject({ status: "failed", exitCode: 3 });
	});
});

/** What the process stdout writer throws once the reader is gone. */
const stdoutClosed = () =>
	Object.assign(new DOMException("Standard output was closed.", "AbortError"), {
		cause: "SIGPIPE",
	});

async function executeWithFailingStdout(app: AnyCrust, failure: () => Error) {
	const stderr: Array<string> = [];
	const exitCode = await execute(app, {
		argv: [],
		io: {
			stdout: {
				write() {
					throw failure();
				},
			},
			stderr: lineSink(stderr),
		},
	});
	return { exitCode, stderr };
}

const diskFull = () =>
	Object.assign(new Error("ENOSPC: no space left on device, write"), { code: "ENOSPC" });

describe("Invocation pipeline — output failures", () => {
	preserveExitCode();

	it("cancels the invocation silently with 141 when stdout's reader is gone", async () => {
		const seen: Array<unknown> = [];
		const throwing = defineCommand("app").action(({ stdout, signal }) => {
			try {
				stdout("line");
			} finally {
				seen.push(signal.reason);
			}
		});
		expect(await executeWithFailingStdout(throwing, stdoutClosed)).toEqual({
			exitCode: 141,
			stderr: [],
		});
		expect(seen).toEqual([expect.objectContaining({ name: "AbortError", cause: "SIGPIPE" })]);

		// Whatever the action did after the throw.
		const ignoring = defineCommand("app").action(({ stdout }) => {
			try {
				stdout("line");
			} catch {
				// Ignored on purpose: the exit code below must not depend on it.
			}
		});
		expect(await executeWithFailingStdout(ignoring, stdoutClosed)).toEqual({
			exitCode: 141,
			stderr: [],
		});

		const raw = defineCommand("app").action(({ stdout, signal }) => {
			try {
				stdout.write(new Uint8Array([0]));
			} finally {
				seen.push(signal.reason);
			}
		});
		expect(await executeWithFailingStdout(raw, stdoutClosed)).toEqual({
			exitCode: 141,
			stderr: [],
		});
		expect(seen[1]).toMatchObject({ name: "AbortError", cause: "SIGPIPE" });

		// A writer that bypasses stdout(), such as raw bytes to the process's stdout.
		// postRun sees the cancellation, and a failing cleanup keeps 141.
		let postRunCause: unknown;
		const leaky = defineExtension("leaky")
			.setup(({ defer }) =>
				defer(() => {
					throw new Error("close failed");
				}),
			)
			.postRun(({ signal }) => {
				const reason: unknown = signal.reason;
				postRunCause = reason instanceof Error ? reason.cause : undefined;
			})
			.onError((_error, ctx) => () => ctx.stderr("unexpected failure"));
		const direct = defineCommand("app")
			.extend(leaky)
			.action(() => {
				throw stdoutClosed();
			});
		expect(await executeWithFailingStdout(direct, stdoutClosed)).toEqual({
			exitCode: 141,
			stderr: ["Cleanup failed: close failed"],
		});
		expect(postRunCause).toBe("SIGPIPE");

		// The action's own `await using` fails while that cancellation unwinds.
		postRunCause = undefined;
		const disposing = defineCommand("app")
			.extend(leaky)
			.action(async () => {
				// oxlint-disable-next-line eslint/no-underscore-dangle -- held only for its disposal, so never read
				await using _resource = {
					async [Symbol.asyncDispose]() {
						throw new Error("own close failed");
					},
				};
				throw stdoutClosed();
			});
		expect(await executeWithFailingStdout(disposing, stdoutClosed)).toEqual({
			exitCode: 141,
			stderr: ["Error: own close failed", "Cleanup failed: close failed"],
		});
		expect(postRunCause).toBe("SIGPIPE");
	});

	it("fails the invocation with 1 on any other stdout write error", async () => {
		let aborted: boolean | undefined;
		const app = defineCommand("app").action(({ stdout, signal }) => {
			try {
				stdout.write("line");
			} finally {
				aborted = signal.aborted;
			}
		});
		expect(await executeWithFailingStdout(app, diskFull)).toEqual({
			exitCode: 1,
			stderr: ["Error: ENOSPC: no space left on device, write"],
		});
		expect(aborted).toBe(false);
	});
});

async function* reusesItsBuffer() {
	const buffer = Buffer.from("a");
	yield buffer;
	buffer[0] = 0x62;
	yield buffer;
}

// A generator queues `return()` behind the pull that never settles.
async function* neverSettles() {
	await new Promise(() => {});
	yield "never";
}

describe("Invocation pipeline — streams", () => {
	preserveExitCode();
	const quiet = { stdout: { write() {} }, stderr: { write() {} } };

	it("writes chunks as they are and answers for the injected streams", async () => {
		const out: Array<string | Uint8Array> = [];
		const err: Array<string | Uint8Array> = [];
		const seen: Array<unknown> = [];
		const app = defineCommand("app").action(async ({ stdin, stdout, stderr }) => {
			seen.push(stdin.isTTY, stdout.isTTY, stdout.columns, stderr.isTTY, stderr.columns);
			const { write } = stdout;
			write("a\0");
			write(new Uint8Array([0x62]));
			stdout(await stdin.text());
			stderr.write("no newline");
		});
		const exitCode = await execute(app, {
			argv: [],
			io: {
				stdin: Readable.from([Buffer.from("piped "), "input"]),
				stdout: { write: (chunk) => void out.push(chunk), isTTY: true, columns: 120 },
				stderr: { write: (chunk) => void err.push(chunk) },
			},
		});
		expect(exitCode).toBe(0);
		expect(seen).toEqual([false, true, 120, false, undefined]);
		expect(out).toEqual(["a\0", new Uint8Array([0x62]), "piped input\n"]);
		expect(err).toEqual(["no newline"]);
	});

	it("passes Renderers each chunk as it was written", async () => {
		const chunks: Array<unknown> = [];
		const render = defineExtension("render", { scope: "root" }).renderer(() => ({
			text: (chunk) => void chunks.push(chunk),
			diag: (chunk) => void chunks.push(chunk),
		}));
		const app = defineCommand("app")
			.extend(render)
			.action(({ stdout, stderr }) => {
				stdout.write("raw");
				stdout("line");
				stderr("note");
			});
		await execute(app, { argv: [], io: quiet });
		expect(chunks).toEqual(["raw", "line\n", "note\n"]);
	});

	it("reports no terminal under run() and captures every chunk", async () => {
		const live: Array<string | Array<number>> = [];
		const app = defineCommand("app").action(({ stdout, stderr }) => {
			stdout.write(new TextEncoder().encode("é".repeat(2)).subarray(0, 3));
			stdout.write(new TextEncoder().encode("é").subarray(1));
			const reused = Buffer.from("a");
			stdout.write(reused);
			reused[0] = 0x62;
			stdout.write(reused);
			stdout(` ${stdout.isTTY} ${stdout.columns} ${stderr.isTTY}`);
		});
		const outcome = await run(app, [], undefined, {
			stdout: (chunk) => void live.push(typeof chunk === "string" ? chunk : [...chunk]),
		});
		expect(outcome.stdout).toBe("ééab false undefined false\n");
		expect(live).toEqual([[0xc3, 0xa9, 0xc3], [0xa9], [0x61], [0x62], " false undefined false\n"]);
	});

	it("gives run() an empty stdin unless the caller passes one", async () => {
		const app = defineCommand("app").action(async ({ stdin }) => [stdin.isTTY, await stdin.text()]);
		expect(await run(app, [])).toMatchObject({ result: [false, ""] });
		expect(await run(app, [], {}, { stdin: "piped" })).toMatchObject({ result: [false, "piped"] });
		const bytes = new TextEncoder().encode("é");
		expect(await run(app, [], {}, { stdin: bytes })).toMatchObject({ result: [false, "é"] });
	});

	it("gives Contexts and Extension hooks the invocation's streams", async () => {
		const seen: Array<unknown> = [];
		const terminal = { write() {}, isTTY: true, columns: 90 };
		const probe = defineContext("probe").setup(({ stdout, stdin }) => {
			seen.push(stdout.isTTY, stdout.columns, stdin.isTTY);
		});
		const hooks = defineExtension("hooks").preRun((ctx) => {
			seen.push(ctx.stdout.isTTY, ctx.stderr.columns, ctx.stdin.isTTY);
		});
		const app = defineCommand("app")
			.provide(probe())
			.extend(hooks)
			.use(probe)
			.action(async ({ ctx }) => {
				await ctx.probe;
			});
		await execute(app, {
			argv: [],
			io: {
				stdin: Object.assign(Readable.from([]), { isTTY: true }),
				stdout: terminal,
				stderr: terminal,
			},
		});
		expect(seen).toEqual([true, 90, true, true, 90, true]);
	});

	it("continues each stdin read where the last one stopped", async () => {
		const lines: Array<string> = [];
		const app = defineCommand("app").action(async ({ stdin, stdout }) => {
			for await (const chunk of stdin.stream()) {
				stdout(new TextDecoder().decode(chunk));
				break;
			}
			stdout(await stdin.text());
			stdout(`[${await stdin.text()}]`);
		});
		const exitCode = await execute(app, {
			argv: [],
			io: {
				stdin: Readable.from(["a", "b", "c"]),
				stdout: lineSink(lines),
				stderr: { write() {} },
			},
		});
		expect(exitCode).toBe(0);
		expect(lines).toEqual(["a", "bc", "[]"]);
	});

	it("pulls an injected iterable only as a read asks, copying each item", async () => {
		let pulls = 0;
		async function* failsOnSecondPull() {
			pulls++;
			yield "one";
			pulls++;
			throw new Error("second pull failed");
		}
		const first: Array<string> = [];
		const once = defineCommand("app").action(async ({ stdin }) => {
			for await (const chunk of stdin.stream()) {
				first.push(new TextDecoder().decode(chunk));
				break;
			}
		});
		expect(await execute(once, { argv: [], io: { stdin: failsOnSecondPull(), ...quiet } })).toBe(0);
		await new Promise((resolve) => {
			setTimeout(resolve, 10);
		});
		expect({ first, pulls }).toEqual({ first: ["one"], pulls: 1 });

		const lines: Array<string> = [];
		const read = defineCommand("app").action(async ({ stdin, stdout }) => {
			const chunks: Array<string> = [];
			for await (const chunk of stdin.stream()) {
				chunks.push(new TextDecoder().decode(chunk));
			}
			stdout(chunks.join(","));
		});
		const text = defineCommand("app").action(async ({ stdin, stdout }) =>
			stdout(await stdin.text()),
		);
		for (const app of [read, text]) {
			await execute(app, {
				argv: [],
				io: { stdin: reusesItsBuffer(), stdout: lineSink(lines), stderr: { write() {} } },
			});
		}
		expect(lines).toEqual(["a,b", "ab"]);
	});

	it("closes an injected iterable the action left unfinished when the invocation ends", async () => {
		const readOne = defineCommand("app").action(async ({ stdin }) => {
			for await (const _ of stdin.stream()) {
				break;
			}
		});
		const web = new ReadableStream<string>({
			start(controller) {
				controller.enqueue("one");
				controller.enqueue("two");
			},
		});
		expect(await execute(readOne, { argv: [], io: { stdin: web, ...quiet } })).toBe(0);
		expect(web.locked).toBe(false);

		let cleanedUp = false;
		async function* holdsAResource() {
			try {
				yield "one";
				yield "two";
			} finally {
				cleanedUp = true;
			}
		}
		expect(await execute(readOne, { argv: [], io: { stdin: holdsAResource(), ...quiet } })).toBe(0);
		expect(cleanedUp).toBe(true);
	});

	it.each([
		[0, 1],
		[7, 7],
	])("reports a failed stdin close after exit code %i", async (status, expected) => {
		const errors: Array<string> = [];
		const source: AsyncIterable<string> = {
			[Symbol.asyncIterator]: () => ({
				next: async () => ({ done: false, value: "chunk" }),
				return: async () => {
					throw new Error("close failed");
				},
			}),
		};
		const app = defineCommand("app").action(async ({ stdin, exitCode }) => {
			for await (const _ of stdin.stream()) {
				break;
			}
			exitCode(status);
		});
		const io = { stdin: source, stderr: lineSink(errors) };
		expect(await execute(app, { argv: [], io })).toBe(expected);
		expect(errors).toEqual(["Cleanup failed: close failed"]);
	});

	it("refuses to read an injected Node.js readable another listener consumes", async () => {
		const source = new PassThrough();
		const owner: Array<string> = [];
		source.on("data", (chunk: Buffer) => owner.push(chunk.toString()));
		source.write("payload");
		const errors: Array<string> = [];
		const app = defineCommand("app").action(async ({ stdin }) => {
			const text = stdin.text();
			source.end();
			await text;
		});
		const exitCode = await execute(app, {
			argv: [],
			io: { stdin: source, stdout: { write() {} }, stderr: lineSink(errors) },
		});
		expect({ exitCode, errors, owner }).toEqual({
			exitCode: 1,
			errors: ["Error: stdin is in use by another reader"],
			owner: ["payload"],
		});
	});

	it("fails a read of an injected Node.js readable destroyed before it ended", async () => {
		const source = new PassThrough();
		const errors: Array<string> = [];
		const app = defineCommand("app").action(async ({ stdin }) => {
			const text = stdin.text();
			setTimeout(() => source.destroy(), 10);
			await text;
		});
		const exitCode = await execute(app, {
			argv: [],
			io: { stdin: source, stdout: { write() {} }, stderr: lineSink(errors) },
		});
		expect({ exitCode, errors }).toEqual({
			exitCode: 1,
			errors: ["Error: stdin closed before it ended"],
		});
	});

	it("refuses a stdin read started inside another read", async () => {
		const lines: Array<string> = [];
		const app = defineCommand("app").action(async ({ stdin, stdout }) => {
			for await (const chunk of stdin.stream()) {
				stdout(new TextDecoder().decode(chunk));
				await stdin.text().catch((error: unknown) => stdout(messageOf(error)));
			}
		});
		await execute(app, {
			argv: [],
			io: {
				stdin: Readable.from(["a", "b"]),
				stdout: lineSink(lines),
				stderr: { write() {} },
			},
		});
		expect(lines).toEqual([
			"a",
			"stdin is in use by another reader",
			"b",
			"stdin is in use by another reader",
		]);
	});

	it("stops reading stdin with the invocation's cancellation", async () => {
		const controller = new AbortController();
		const source = new PassThrough();
		source.write("first");
		const read: Array<string> = [];
		const app = defineCommand("app").action(async ({ stdin }) => {
			for await (const chunk of stdin.stream()) {
				read.push(new TextDecoder().decode(chunk));
				controller.abort();
			}
		});
		const exitCode = await execute(app, {
			argv: [],
			io: { stdin: source, ...quiet },
			signal: controller.signal,
		});
		expect(exitCode).toBe(130);
		expect(read).toEqual(["first"]);
	});

	it("cancels a read of an injected iterable whose pull never settles", async () => {
		const controller = new AbortController();
		const app = defineCommand("app").action(async ({ stdin }) => {
			const text = stdin.text();
			controller.abort();
			await text;
		});
		const exitCode = await execute(app, {
			argv: [],
			io: { stdin: neverSettles(), ...quiet },
			signal: controller.signal,
		});
		expect(exitCode).toBe(130);
	});

	it("lets a caller abort end the close of an injected iterable whose return never settles", async () => {
		const controller = new AbortController();
		// Like a `tee()` branch, whose `return()` waits for its sibling.
		const source: AsyncIterable<string> = {
			[Symbol.asyncIterator]: () => ({
				next: async () => ({ done: false, value: "chunk" }),
				return: () => new Promise(() => {}),
			}),
		};
		const app = defineCommand("app").action(async ({ stdin }) => {
			for await (const _ of stdin.stream()) {
				break;
			}
			setTimeout(() => controller.abort(), 10);
		});
		const exitCode = await execute(app, {
			argv: [],
			io: { stdin: source, ...quiet },
			signal: controller.signal,
		});
		// The action had completed before the abort.
		expect(exitCode).toBe(0);
	});

	it("leaves no listener on the invocation's signal after execute()", async () => {
		// One caller signal across many runs would otherwise keep every finished invocation alive.
		const caller = new AbortController();
		let signal: AbortSignal | undefined;
		const app = defineCommand("app").action((ctx) => {
			signal = ctx.signal;
		});
		await execute(app, {
			argv: [],
			io: quiet,
			signal: caller.signal,
		});
		expect(signal && getEventListeners(signal, "abort")).toEqual([]);
	});
});

describe("Invocation pipeline — inherited signal ignores", () => {
	// Bun keeps an inherited SIG_IGN (Node resets it at startup). The real executable, not a
	// version-manager shim that may reset signals before exec.
	const bunPath =
		process.platform === "linux"
			? spawnSync("bun", ["-e", "console.log(process.execPath)"], {
					encoding: "utf8",
					timeout: 10_000,
				}).stdout?.trim()
			: undefined;

	it.skipIf(!bunPath).each([
		["SIGINT", "INT"],
		["SIGTERM", "TERM"],
	])(
		"keeps a process started with %s ignored immune to it on Bun",
		async (signal, trapName) => {
			const dir = await mkdtemp(join(tmpdir(), "crust-ignored-signal-"));
			const probe = join(dir, "probe.ts");
			await writeFile(
				probe,
				`import { defineCommand, execute } from ${JSON.stringify(pathToFileURL(join(import.meta.dirname, "../../src/index.ts")).href)};
await execute(defineCommand("app").action(() => {}), { argv: [] });
process.kill(process.pid, ${JSON.stringify(signal)});
await new Promise((resolve) => setTimeout(resolve, 200));
console.log("alive");`,
			);
			try {
				const result = spawnSync(
					"sh",
					["-c", `trap "" ${trapName}; exec "$0" "$1"`, defined(bunPath, "bun on PATH"), probe],
					{
						encoding: "utf8",
						timeout: 10_000,
					},
				);
				expect(result).toMatchObject({ status: 0, stdout: "alive\n" });
			} finally {
				await rm(dir, { recursive: true, force: true });
			}
		},
		15_000,
	);
});

describe("Invocation pipeline — per-invocation state", () => {
	preserveExitCode();
	const io = { stdout: { write() {} }, stderr: { write() {} } };

	it("gives hooks the argv the invocation started with", async () => {
		const argv = ["original"];
		const seen: Array<ReadonlyArray<string>> = [];
		const app = defineCommand("app")
			.args({ name: "word", type: "string" })
			.extend(defineExtension("observe").postRun((context) => void seen.push(context.argv)))
			.action(() => {
				argv[0] = "changed";
			});
		await execute(app, { argv, io });
		expect(seen).toEqual([["original"]]);
	});

	it("gives hooks the path run() started with", async () => {
		const path: ["deploy"] = ["deploy"];
		const seen: Array<ReadonlyArray<string>> = [];
		const app = defineCommand("app")
			.extend(defineExtension("observe").postRun((context) => void seen.push(context.argv)))
			.add(
				defineCommand("deploy").action(() => {
					path.splice(0);
				}),
			);
		await run(app, path);
		expect(seen).toEqual([["deploy"]]);
	});

	it("keeps a stream's write, isTTY and columns off its own keys, and read-only", async () => {
		const copies: Array<object> = [];
		const thrown: Array<unknown> = [];
		const app = defineCommand("app").action(({ stdout }) => {
			copies.push(Object.assign({}, stdout));
			try {
				Object.assign(stdout, { write() {} });
			} catch (error) {
				thrown.push(error);
			}
		});
		await execute(app, { argv: [], io });
		expect(copies.map((copy) => Reflect.ownKeys(copy))).toEqual([[]]);
		expect(thrown).toEqual([expect.any(TypeError)]);
	});

	it("shares no stream and no empty Context bag between invocations", async () => {
		const frozenOnArrival: Array<boolean> = [];
		const streams: Array<unknown> = [];
		const bags: Array<unknown> = [];
		const app = defineCommand("app")
			.extend(
				defineExtension("freezer").setup(({ stderr }) => {
					frozenOnArrival.push(Object.isFrozen(stderr));
					streams.push(Object.freeze(stderr));
				}),
			)
			.action(({ ctx }) => void bags.push(ctx));
		await execute(app, { argv: [], io });
		await execute(app, { argv: [], io });
		expect(frozenOnArrival).toEqual([false, false]);
		expect(streams[0]).not.toBe(streams[1]);
		// `ctx` can key a WeakMap of one run's state.
		expect(bags).toHaveLength(2);
		expect(bags[0]).not.toBe(bags[1]);
	});

	it("keeps what one invocation adds to a stream's prototype from the next", async () => {
		const seen: Array<boolean> = [];
		const app = defineCommand("app").action(({ stdout }) => {
			seen.push("tag" in stdout);
			try {
				Object.assign(Object.getPrototypeOf(stdout), { tag: "leaked" });
			} catch {
				// Refusing the write is one way to keep it out.
			}
		});
		await execute(app, { argv: [], io });
		await execute(app, { argv: [], io });
		expect(seen).toEqual([false, false]);
	});
});

const usageErrorOf = async (cli: AnyCrust, argv: Array<string>) => {
	const stderr: Array<string> = [];
	expect(await execute(cli, { argv, io: { stderr: lineSink(stderr) } })).toBe(2);
	return stderr;
};

describe("deprecation warnings", () => {
	const app = defineCommand("app")
		.flags({
			"kernel-memory": { type: "string", deprecated: "Use --memory instead.", env: "KMEM" },
			scope: {
				type: "exclusive",
				flags: { old: { type: "boolean", deprecated: "Use --all." }, all: { type: "boolean" } },
			},
		})
		.add(
			defineCommand("db", { deprecated: "Use `data`." }).add(
				defineCommand("scan").action(() => {}),
			),
		)
		.action(() => {});

	async function warnings(argv: Array<string>): Promise<Array<string>> {
		const stderr: Array<string> = [];
		expect(await execute(app, { argv, io: { stderr: lineSink(stderr) } })).toBe(0);
		return stderr;
	}

	it("warns once for each deprecated command and flag given on the command line", async () => {
		expect(await warnings(["--kernel-memory", "1g", "--kernel-memory", "2g", "--old"])).toEqual([
			'Warning: flag "--kernel-memory" is deprecated. Use --memory instead.',
			'Warning: flag "--old" is deprecated. Use --all.',
		]);
		expect(await warnings(["db", "scan"])).toEqual([
			'Warning: command "app db" is deprecated. Use `data`.',
		]);
		expect(await warnings(["--all"])).toEqual([]);
	});

	it("warns for a deprecated group member when no other flag is deprecated", async () => {
		const stderr: Array<string> = [];
		const members = defineCommand("app")
			.flags({
				scope: {
					type: "exclusive",
					flags: { old: { type: "boolean", deprecated: "Use --all." }, all: { type: "boolean" } },
				},
			})
			.action(() => {});
		expect(await execute(members, { argv: ["--old"], io: { stderr: lineSink(stderr) } })).toBe(0);
		expect(stderr).toEqual(['Warning: flag "--old" is deprecated. Use --all.']);
	});

	it("checks required and requires flags of a prepared command, each declared alone", async () => {
		const required = defineCommand("app")
			.flags({ all: { type: "boolean", required: true } })
			.action(() => {});
		expect(await usageErrorOf(required, [])).toEqual(['Error: Missing required flag "--all"']);
		const requires = defineCommand("app")
			.flags({ jq: { type: "string", requires: ["json"] }, json: { type: "boolean" } })
			.action(() => {});
		expect(await usageErrorOf(requires, ["--jq", "."])).toEqual([
			'Error: Flag "--jq" requires "--json"',
		]);
	});

	it("stays silent for values from the environment or typed input", async () => {
		vi.stubEnv("KMEM", "1g");
		try {
			expect(await warnings([])).toEqual([]);
		} finally {
			vi.unstubAllEnvs();
		}
		const outcome = await run(app, ["db", "scan"], {});
		expect(outcome).toMatchObject({ status: "completed", stderr: "" });
	});
});
