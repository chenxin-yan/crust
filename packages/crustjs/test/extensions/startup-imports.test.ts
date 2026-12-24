import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { isAbsolute, join, relative } from "node:path";

import { describe, expect, it, vi } from "vite-plus/test";

import { importGraph } from "../../../crust/test/support/perf-budget.ts";
import { help } from "../../src/extensions/help.ts";
import { schema } from "../../src/extensions/schema.ts";
import { search } from "../../src/extensions/search.ts";
import { telemetry } from "../../src/extensions/telemetry.ts";
import { snapshot, defineCommand } from "../../src/index.ts";
import { captureExecute } from "../../src/testing/index.ts";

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

const srcDir = join(import.meta.dirname, "../../src/extensions");

describe("startup import graph", () => {
	const entry = join(srcDir, "index.ts");
	const graph = importGraph(entry);
	const root = graph.reach(entry, "startup");
	const coreEntry = join(srcDir, "../index.ts");
	const core = importGraph(coreEntry).reach(coreEntry, "startup");
	const dynamicImports = [...root].flatMap((file) =>
		(graph.modules.get(file) ?? [])
			.filter((edge) => edge.kind === "dynamic-import")
			.map((edge) => edge.path),
	);

	it("loads only crustjs and modules it loads itself when the package is imported", () => {
		expect(root).toContain(join(srcDir, "../api/extension.ts"));
		expect([...root].filter((specifier) => !isAbsolute(specifier) && !core.has(specifier))).toEqual(
			[],
		);
	});

	it("imports what crustjs loads statically, never through import()", () => {
		// A split build (`crust.external`) makes every import() target its own chunk, so one
		// that Core also loads splits Core's modules into chunks that every command then loads.
		expect(dynamicImports.filter((specifier) => core.has(specifier))).toEqual([]);
	});

	it("keeps lazy modules from importing startup modules outside Core", () => {
		const lazyEntries = dynamicImports.filter((specifier) => isAbsolute(specifier));
		expect(lazyEntries.length).toBeGreaterThan(0);
		for (const lazy of lazyEntries) {
			const reached = [...graph.reach(lazy, "startup")];
			// Outside the shared Core, a lazy import of a startup module forces the bundler to split
			// that module into a shared chunk, which every CLI then loads at startup.
			expect(
				reached.flatMap((file) =>
					isAbsolute(file) && root.has(file) && !core.has(file) ? [relative(srcDir, file)] : [],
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
		const app = defineCommand("acme")
			.extend(search(), help(), schema())
			.add(defineCommand("deploy", { description: "Deploy the app" }).action(() => {}));
		for (const argv of [["deploy"], ["--help"], ["--llms"]]) {
			expect((await captureExecute(app, argv)).exitCode, argv.join(" ")).toBe(0);
		}
		await snapshot(app);
		expect(state.rankingLoaded).toBe(false);

		const found = await captureExecute(app, ["search", "deploy"]);
		expect(found.stdout).toBe("acme deploy  Deploy the app\n");
		expect(state.rankingLoaded).toBe(true);
	});
});

describe("telemetry() at startup", () => {
	it("defers loading the store until neither variable decides", async () => {
		const configHome = mkdtempSync(join(tmpdir(), "crust-telemetry-startup-"));
		vi.stubEnv("XDG_CONFIG_HOME", configHome);
		vi.stubEnv("APPDATA", configHome);
		try {
			const send = vi.fn(async () => {});
			const app = defineCommand("acme")
				.extend(telemetry({ env: "ACME_TELEMETRY", enabled: "opt-out", send }), help())
				.add(defineCommand("deploy").action(() => {}));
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
