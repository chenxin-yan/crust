import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import {
	resolveColorCapability,
	resolveColorDepth,
	resolveModifierCapability,
} from "./capability.ts";

beforeEach(() => {
	// Tests exercise the auto ladder; ambient NO_COLOR/FORCE_COLOR (e.g. CI
	// runners) must not leak in. afterEach still restores the ambient values.
	vi.stubEnv("NO_COLOR", undefined);
	vi.stubEnv("FORCE_COLOR", undefined);
	vi.stubEnv("COLORTERM", undefined);
	vi.stubEnv("TERM", undefined);
});
afterEach(() => vi.unstubAllEnvs());

// ────────────────────────────────────────────────────────────────────────────
// resolveColorDepth — depth-tier resolution
// ────────────────────────────────────────────────────────────────────────────

describe("resolveColorDepth", () => {
	it("does not read process.stdout when isTTY is overridden", () => {
		const stdout = vi.spyOn(process, "stdout", "get");
		try {
			expect(resolveColorDepth({ output: { isTTY: true } })).toBe("16");
			expect(resolveColorDepth({ output: { isTTY: undefined } })).toBe("none");
			expect(stdout).not.toHaveBeenCalled();
		} finally {
			stdout.mockRestore();
		}
	});

	it("counts an output as a terminal only when its isTTY is true", () => {
		// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- A string where `isTTY` takes a boolean, as a JavaScript caller can pass: the runtime check is under test.
		const output = { isTTY: "false" } as never;
		expect(resolveModifierCapability({ output })).toBe(false);
		expect(resolveColorDepth({ output })).toBe("none");
	});

	it('`never` mode → "none"', () => {
		expect(resolveColorDepth({ mode: "never" })).toBe("none");
		expect(
			resolveColorDepth({
				mode: "never",
				output: { isTTY: true },
				overrides: { noColor: undefined, colorTerm: "truecolor" },
			}),
		).toBe("none");
	});

	it('`always` mode → "truecolor"', () => {
		expect(resolveColorDepth({ mode: "always" })).toBe("truecolor");
		expect(
			resolveColorDepth({
				mode: "always",
				output: { isTTY: false },
				overrides: { noColor: "1", colorTerm: undefined, term: undefined },
			}),
		).toBe("truecolor");
	});

	describe("`auto` mode", () => {
		it("falls back to the environment for each omitted override", () => {
			vi.stubEnv("COLORTERM", "truecolor");
			expect(resolveColorDepth({ output: { isTTY: true } })).toBe("truecolor");
		});

		it.each([
			["NO_COLOR set", "none", { noColor: "1", colorTerm: "truecolor" }],
			["COLORTERM=24bit (case-insensitive)", "truecolor", { colorTerm: "24BIT" }],
			["TERM=screen-256color (uppercase, case-insensitive)", "256", { term: "SCREEN-256COLOR" }],
			["TERM=xterm", "16", { term: "xterm" }],
			["TERM=DUMB (case-insensitive)", "none", { term: "DUMB" }],
			["TERM=xterm-24bit", "truecolor", { term: "xterm-24bit" }],
			[
				"TERM=xterm-256color-direct (`-direct` suffix wins over `256color`)",
				"truecolor",
				{ term: "xterm-256color-direct" },
			],
			["TERM=xterm-TRUECOLOR (case-insensitive)", "truecolor", { term: "xterm-TRUECOLOR" }],
		])("TTY + %s → %j", (_label, depth, overrides) => {
			expect(resolveColorDepth({ output: { isTTY: true }, overrides: { ...overrides } })).toBe(
				depth,
			);
		});

		it("TERM=dumb wins over COLORTERM=truecolor and disables modifiers too", () => {
			const dumb = { colorTerm: "truecolor", term: "dumb" };
			expect(resolveColorDepth({ output: { isTTY: true }, overrides: { ...dumb } })).toBe("none");
			expect(resolveModifierCapability({ output: { isTTY: true }, overrides: { ...dumb } })).toBe(
				false,
			);
			expect(
				resolveModifierCapability({
					output: { isTTY: true },
					overrides: { ...dumb, forceColor: "1" },
				}),
			).toBe(true);
		});
	});

	describe("auto mode — FORCE_COLOR", () => {
		it("numeric levels map like chalk: 1→16, 2→256, 3→truecolor", () => {
			expect(resolveColorDepth({ output: { isTTY: false }, overrides: { forceColor: "1" } })).toBe(
				"16",
			);
			expect(resolveColorDepth({ output: { isTTY: false }, overrides: { forceColor: "2" } })).toBe(
				"256",
			);
			expect(resolveColorDepth({ output: { isTTY: false }, overrides: { forceColor: "3" } })).toBe(
				"truecolor",
			);
		});

		it('"0" and "false" force off — even on a truecolor TTY', () => {
			const tty = { colorTerm: "truecolor" };
			expect(
				resolveColorDepth({ output: { isTTY: true }, overrides: { ...tty, forceColor: "0" } }),
			).toBe("none");
			expect(
				resolveColorDepth({ output: { isTTY: true }, overrides: { ...tty, forceColor: "false" } }),
			).toBe("none");
		});

		it('empty string / "true" force on at the COLORTERM/TERM-detected depth', () => {
			expect(resolveColorDepth({ output: { isTTY: false }, overrides: { forceColor: "" } })).toBe(
				"16",
			);
			expect(
				resolveColorDepth({
					output: { isTTY: false },
					overrides: { forceColor: "true", colorTerm: "truecolor" },
				}),
			).toBe("truecolor");
			expect(
				resolveColorDepth({
					output: { isTTY: false },
					overrides: { forceColor: "", term: "xterm-256color" },
				}),
			).toBe("256");
		});

		it("force-on beats TERM=dumb — forced depth detection never returns none", () => {
			expect(
				resolveColorDepth({
					output: { isTTY: false },
					overrides: { forceColor: "1", term: "dumb" },
				}),
			).toBe("16");
			expect(
				resolveColorDepth({
					output: { isTTY: false },
					overrides: { forceColor: "", term: "dumb" },
				}),
			).toBe("16");
		});
	});
});

describe("resolveColorCapability", () => {
	it('is whether resolveColorDepth is not "none"', () => {
		for (const mode of ["auto", "always", "never"] as const) {
			for (const isTTY of [true, false]) {
				for (const forceColor of [undefined, "", "0", "false", "1", "3", "true"]) {
					for (const noColor of [undefined, "", "1"]) {
						for (const term of [undefined, "dumb", "xterm-256color"]) {
							const options = {
								mode,
								output: { isTTY },
								overrides: { forceColor, noColor, term, colorTerm: undefined },
							};
							expect(resolveColorCapability(options), JSON.stringify(options)).toBe(
								resolveColorDepth(options) !== "none",
							);
						}
					}
				}
			}
		}
	});
});
