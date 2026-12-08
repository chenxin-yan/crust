import { describe, expect, it } from "vite-plus/test";

import { formatDuration, formatSize, keptAllReason, keptEntry, stepLine } from "./build-output.ts";

describe("build output", () => {
	it("formats durations and sizes in the unit a reader compares them in", () => {
		expect([0.4, 134.4, 999.4, 1000, 1249, 61_000].map(formatDuration)).toEqual([
			"0 ms",
			"134 ms",
			"999 ms",
			"1.0 s",
			"1.2 s",
			"61.0 s",
		]);
		expect([0, 999, 1000, 117_774, 999_949, 111_175_856].map(formatSize)).toEqual([
			"0 B",
			"999 B",
			"1.0 kB",
			"117.8 kB",
			"999.9 kB",
			"111.2 MB",
		]);
	});

	it("ends a step's time at one column, or two spaces after a line too long for it", () => {
		const short = stepLine("Snapshot", "acme", "65 ms");
		const other = stepLine("Type check", "typescript 7.0.2", "134 ms");
		expect(short).toBe(`✓ Snapshot     acme${" ".repeat(54)}65 ms`);
		expect(short.length).toBe(other.length);
		expect(stepLine("Compile", "x".repeat(80), "1.2 s")).toBe(
			`✓ Compile      ${"x".repeat(80)}  1.2 s`,
		);
		expect(stepLine("Commands", "all kept eager", "", "!")).toBe("! Commands     all kept eager");
	});

	it("splits a kept-eager line after the file, whatever its path holds", () => {
		expect(keptEntry("src/a: b.ts: has a default export")).toEqual({
			file: "src/a: b.ts",
			reason: "has a default export",
		});
		// What a module printed may name a file too; the line is still about every module.
		expect(keptEntry("all command modules: the run ended (guard.ts: not ready)")).toEqual({
			reason: "the run ended (guard.ts: not ready)",
		});
		expect(keptEntry("view.jsx: its source could not be transpiled (x: y)")).toEqual({
			file: "view.jsx",
			reason: "its source could not be transpiled (x: y)",
		});
	});

	it("tells the reason that covers every command module from one module's", () => {
		expect(keptAllReason(["a.ts: has a default export"])).toBeUndefined();
		expect(
			keptAllReason(["a.ts: has a default export", "all command modules: crust.bunPlugins is set"]),
		).toBe("crust.bunPlugins is set");
	});
});
