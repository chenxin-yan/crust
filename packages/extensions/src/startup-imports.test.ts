import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { isAbsolute, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

import { Crust, defineCommand } from "@crustjs/core";
import { captureExecute } from "@crustjs/testing";
import { describe, expect, it, vi } from "vite-plus/test";

import { importGraph } from "../../crust/tests/perf-budget.ts";
import { help } from "./help.ts";
import { schema } from "./schema.ts";
import { search } from "./search.ts";
import { telemetry } from "./telemetry.ts";

const state = vi.hoisted(() => ({ rankingLoaded: false, storeLoaded: false }));
// search() ranks commands only when `search` runs; registering it must not load the ranking.
vi.mock("@crustjs/utils/search", async (importOriginal) => {
	state.rankingLoaded = true;
	return importOriginal();
});
// telemetry() reads its saved setting only when a variable does not decide, or its command runs.
vi.mock("@crustjs/store", async (importOriginal) => {
	state.storeLoaded = true;
	return importOriginal();
});

const srcDir = import.meta.dirname;

describe("startup import graph", () => {
	const entry = join(srcDir, "index.ts");
	const graph = importGraph(entry);
	const root = graph.reach(entry, "startup");
	const coreEntry = fileURLToPath(import.meta.resolve("@crustjs/core"));
	const core = importGraph(coreEntry).reach(coreEntry, "startup");
	/** The import() targets of the modules `root` loads. */
	const dynamicImports = () =>
		[...root].flatMap((file) =>
			(graph.modules.get(file) ?? [])
				.filter((edge) => edge.kind === "dynamic-import")
				.map((edge) => edge.path),
		);

	it("loads only @crustjs/core and modules it loads itself when the package is imported", () => {
		expect(root).toContain("@crustjs/core");
		expect([...root].filter((specifier) => !isAbsolute(specifier) && !core.has(specifier))).toEqual(
			["@crustjs/core"],
		);
	});

	it("never reaches the optional peers @crustjs/prompts and @crustjs/store", () => {
		expect(
			[...graph.reach(entry, "use")].filter(
				(specifier) =>
					specifier.startsWith("@crustjs/prompts") || specifier.startsWith("@crustjs/store"),
			),
		).toEqual([]);
	});

	it("imports what @crustjs/core loads statically, never through import()", () => {
		// A split build (`crust.external`) makes every import() target its own chunk, so one
		// that Core also loads splits Core's modules into chunks that every command then loads.
		expect(dynamicImports().filter((specifier) => core.has(specifier))).toEqual([]);
	});

	it("keeps lazily loaded modules from importing startup modules", () => {
		const lazyEntries = dynamicImports().filter((specifier) => isAbsolute(specifier));
		expect(lazyEntries.length).toBeGreaterThan(0);
		for (const lazy of lazyEntries) {
			const reached = [...graph.reach(lazy, "startup")];
			// A lazy module that imports a startup module forces the bundler to split
			// that module into a shared chunk, which every CLI then loads at startup.
			expect(
				reached.flatMap((file) =>
					isAbsolute(file) && root.has(file) ? [relative(srcDir, file)] : [],
				),
				relative(srcDir, lazy),
			).toEqual([]);
			// A static `node:*` import evaluates every lazy getter on the built-in;
			// `process.getBuiltinModule()` at the call site skips that.
			expect(
				reached.filter((specifier) => specifier.startsWith("node:")),
				relative(srcDir, lazy),
			).toEqual([]);
		}
	});
});

describe("search() at startup", () => {
	it("loads the ranking only when `search` runs", async () => {
		const app = new Crust("acme")
			.extend(search(), help(), schema())
			.add(
				defineCommand("deploy", { description: "Deploy the app" }, (cmd) => cmd.action(() => {})),
			);
		for (const argv of [["deploy"], ["--help"], ["--llms"]]) {
			expect((await captureExecute(app, argv)).exitCode, argv.join(" ")).toBe(0);
		}
		await app.snapshot();
		expect(state.rankingLoaded).toBe(false);

		const found = await captureExecute(app, ["search", "deploy"]);
		expect(found.stdout).toBe("acme deploy  Deploy the app\n");
		expect(state.rankingLoaded).toBe(true);
	});
});

describe("telemetry() at startup", () => {
	it("loads the store only when neither variable decides or `telemetry` runs", async () => {
		const configHome = mkdtempSync(join(tmpdir(), "crust-telemetry-startup-"));
		vi.stubEnv("XDG_CONFIG_HOME", configHome);
		vi.stubEnv("APPDATA", configHome);
		try {
			const send = vi.fn(async () => {});
			const app = new Crust("acme")
				.extend(telemetry({ env: "ACME_TELEMETRY", enabled: "opt-out", send }), help())
				.add(defineCommand("deploy", (cmd) => cmd.action(() => {})));
			for (const [variable, doNotTrack] of [
				["0", undefined],
				["1", undefined],
				[undefined, "1"],
			] as const) {
				vi.stubEnv("ACME_TELEMETRY", variable);
				vi.stubEnv("DO_NOT_TRACK", doNotTrack);
				for (const argv of [["deploy"], ["--help"]]) {
					expect((await captureExecute(app, argv)).exitCode, argv.join(" ")).toBe(0);
				}
			}
			expect(send).toHaveBeenCalledTimes(2);
			expect(state.storeLoaded).toBe(false);

			vi.stubEnv("ACME_TELEMETRY", undefined);
			vi.stubEnv("DO_NOT_TRACK", undefined);
			expect((await captureExecute(app, ["deploy"])).exitCode).toBe(0);
			expect(state.storeLoaded).toBe(true);
			expect(send).toHaveBeenCalledTimes(3);
		} finally {
			vi.unstubAllEnvs();
			rmSync(configHome, { recursive: true, force: true });
		}
	});
});
