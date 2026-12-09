import { createPromptIO, renderPrompt } from "@crustjs/testing/interactive";
import { describe, expect, it } from "vite-plus/test";
import { z } from "zod";

import { input } from "./input.ts";
import { nonTTYIO, tick } from "./test-helpers.ts";

// ────────────────────────────────────────────────────────────────────────────
// Initial value — empty-string edge case
// ────────────────────────────────────────────────────────────────────────────

// Guards the `options.initial !== undefined` semantics against a regression to
// a truthy check (which would treat "" as absent and drop into interactive mode).
describe("input — initial value", () => {
	it("returns empty string initial value", async () => {
		const result = await input({
			message: "Name?",
			initial: "",
		});

		expect(result).toBe("");
	});
});

// ────────────────────────────────────────────────────────────────────────────
// Interactive behavior
// ────────────────────────────────────────────────────────────────────────────

describe("input — interactive", () => {
	it("renders default value as placeholder when no placeholder is set", async () => {
		const prompt = renderPrompt(input, {
			message: "Name?",
			default: "World",
		});

		await tick();
		// Default is shown as placeholder text, not as a (hint)
		expect(prompt.screen()).toContain("World");
		expect(prompt.screen()).not.toContain("(World)");

		prompt.keys("return");
		await prompt.answer;
	});

	it("renders default hint when both placeholder and default are set", async () => {
		const prompt = renderPrompt(input, {
			message: "Name?",
			placeholder: "Enter your name",
			default: "World",
		});

		await tick();
		expect(prompt.screen()).toContain("Enter your name");
		expect(prompt.screen()).toContain("(World)");

		prompt.keys("return");
		await prompt.answer;
	});

	it("uses default value when submitting empty input", async () => {
		const prompt = renderPrompt(input, {
			message: "Name?",
			default: "DefaultName",
		});

		await tick();
		prompt.keys("return");

		const result = await prompt.answer;
		expect(result).toBe("DefaultName");
	});

	it("submits typed value even when default is set", async () => {
		const prompt = renderPrompt(input, {
			message: "Name?",
			default: "DefaultName",
		});

		await tick();
		prompt.type("X");
		prompt.keys("return");

		const result = await prompt.answer;
		expect(result).toBe("X");
	});

	it("renders the submitted success line", async () => {
		const prompt = renderPrompt(input, { message: "Name?" });

		await tick();
		prompt.type("OK");
		prompt.keys("return");

		await prompt.answer;
		expect(prompt.screen()).toBe("✓ Name? OK");
	});
});

// ────────────────────────────────────────────────────────────────────────────
// Keypress handling (editing)
// ────────────────────────────────────────────────────────────────────────────

describe("input — keypress editing", () => {
	it.each([
		["backspace deletes character before cursor", ["A", "B", "backspace"], "A"],
		["backspace at position 0 does nothing", ["backspace", "A"], "A"],
		["delete removes character at cursor", ["A", "B", "C", "left", "left", "delete"], "AC"],
		["right arrow moves cursor right", ["A", "B", "left", "left", "right", "C"], "ACB"],
		["home key jumps to start", ["A", "B", "home", "C"], "CAB"],
		["end key jumps to end", ["A", "B", "home", "end", "C"], "ABC"],
	])("%s", async (_title, keys, expected) => {
		const prompt = renderPrompt(input, { message: "Name?" });

		await tick();
		prompt.keys(...keys, "return");

		expect(await prompt.answer).toBe(expected);
	});
});

// ────────────────────────────────────────────────────────────────────────────
// Validation
// ────────────────────────────────────────────────────────────────────────────

describe("input — validation", () => {
	it("shows error message when validation fails", async () => {
		let validateCallCount = 0;
		const prompt = renderPrompt(input, {
			message: "Email?",
			validate: (v) => {
				validateCallCount++;
				if (!v.includes("@")) {
					throw new Error("Must contain @");
				}
			},
		});

		await tick();
		prompt.type("ab");
		prompt.keys("return");
		await tick();

		expect(prompt.screen()).toContain("Must contain @");

		prompt.type("@");
		prompt.keys("return");

		const result = await prompt.answer;
		expect(result).toBe("ab@");
		expect(validateCallCount).toBe(2);
	});

	it("validates default value when used", async () => {
		const prompt = renderPrompt(input, {
			message: "Name?",
			default: "bad",
			validate: (v) => {
				if (v === "bad") {
					throw new Error("Required");
				}
			},
		});

		await tick();
		// Submit without typing — the non-empty default should fail validation
		prompt.keys("return");
		await tick();

		expect(prompt.screen()).toContain("Required");

		prompt.type("X");
		prompt.keys("return");

		const result = await prompt.answer;
		expect(result).toBe("X");
	});
});

// ────────────────────────────────────────────────────────────────────────────
// No message
// ────────────────────────────────────────────────────────────────────────────

describe("input — no message", () => {
	it("renders default message before and after submission", async () => {
		const prompt = renderPrompt(input, {});

		await tick();
		expect(prompt.screen()).toContain("Enter a value");
		expect(prompt.screen()).not.toContain("undefined");

		prompt.type("A");
		prompt.keys("return");

		const result = await prompt.answer;
		expect(result).toBe("A");
		expect(prompt.screen()).toContain("Enter a value");
		expect(prompt.screen()).not.toContain("undefined");
		expect(prompt.screen()).toContain("A");
	});
});

// ────────────────────────────────────────────────────────────────────────────
// Standard Schema validation
// ────────────────────────────────────────────────────────────────────────────

describe("input — schema validation", () => {
	it("rejects combining schema with a function validator", async () => {
		// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the overloads forbid `schema` together with `validate`; the cast passes both to reach the runtime check
		await expect(input({ schema: z.string(), validate: () => {} } as never)).rejects.toThrow(
			'input() cannot combine "schema" with "validate"',
		);
	});

	it("resolves to the schema's transformed output (number from coerce)", async () => {
		const prompt = renderPrompt(input<number>, {
			message: "Port?",
			schema: z.coerce.number().int().min(1),
		});

		await tick();
		prompt.type("42");
		prompt.keys("return");

		const result = await prompt.answer;
		expect(result).toBe(42);
	});

	it("renders the first issue's message and waits for retry on failure", async () => {
		const prompt = renderPrompt(input<string>, {
			message: "Name?",
			schema: z.string().min(3, "Too short"),
		});

		await tick();
		prompt.type("A");
		prompt.keys("return");
		await tick();

		expect(prompt.screen()).toContain("Too short");

		prompt.type("li");
		prompt.keys("return");

		const result = await prompt.answer;
		expect(result).toBe("Ali");
	});

	it("falls back to 'Validation failed' when issue message is empty", async () => {
		// Custom Standard Schema that returns an empty-message issue.
		const emptyMessageSchema = {
			"~standard": {
				version: 1 as const,
				vendor: "test",
				validate: (value: unknown) => {
					if (value === "ok") {
						return { value: "ok" };
					}
					return { issues: [{ message: "" }] };
				},
			},
		};

		const prompt = renderPrompt(input<string>, {
			message: "Word?",
			schema: emptyMessageSchema,
		});

		await tick();
		prompt.type("x");
		prompt.keys("return");
		await tick();

		expect(prompt.screen()).toContain("Validation failed");

		prompt.keys("backspace");
		prompt.type("ok");
		prompt.keys("return");

		const result = await prompt.answer;
		expect(result).toBe("ok");
	});

	it("treats `{ issues: [] }` as a failure and `issues: undefined` as success", async () => {
		const emptyIssuesSchema = {
			"~standard": {
				version: 1 as const,
				vendor: "test",
				validate: (value: unknown) => ({
					value: "ok",
					issues: value === "bad" ? ([] as const) : undefined,
				}),
			},
		};

		const prompt = renderPrompt(input<string>, { message: "Word?", schema: emptyIssuesSchema });

		await tick();
		prompt.type("bad");
		prompt.keys("return");
		await tick();

		expect(prompt.screen()).toContain("Validation failed");

		prompt.keys("backspace");
		prompt.keys("return");

		const result = await prompt.answer;
		expect(result).toBe("ok");
	});
	it("reads a schema result's issues once", async () => {
		const onceSchema = {
			"~standard": {
				version: 1 as const,
				vendor: "test",
				validate: (value: unknown) => {
					let reads = 0;
					return value === "bad"
						? {
								get issues(): [] {
									reads += 1;
									if (reads > 1) {
										throw new Error("issues read twice");
									}
									return [];
								},
							}
						: { value: "ok" };
				},
			},
		};

		const prompt = renderPrompt(input<string>, { message: "Word?", schema: onceSchema });

		await tick();
		prompt.type("bad");
		prompt.keys("return");
		await tick();

		expect(prompt.screen()).toContain("Validation failed");

		prompt.keys("backspace");
		prompt.keys("return");

		expect(await prompt.answer).toBe("ok");
	});
});

// ────────────────────────────────────────────────────────────────────────────
// Schema short-circuit (initial / non-TTY default) soundness
// ────────────────────────────────────────────────────────────────────────────
//
// When `schema` is present, `initial` and non-TTY `default` must
// flow through the schema before being returned. Otherwise the
// `Promise<Output>` overload silently leaks a raw `string`.

describe("input — schema short-circuit", () => {
	it("parses `initial` through the schema and returns the transformed output", async () => {
		const result = await input({
			message: "Port?",
			initial: "8080",
			schema: z.coerce.number().int(),
		});

		expect(result).toBe(8080);
	});

	it("throws when `initial` is rejected by the schema", async () => {
		await expect(
			input({
				message: "Port?",
				initial: "not-a-number",
				schema: z.coerce.number().int(),
			}),
		).rejects.toThrow(/initial value rejected by schema/);
	});

	it("parses non-TTY `default` through the schema and returns transformed output", async () => {
		const result = await input(
			{
				message: "Port?",
				default: "3000",
				schema: z.coerce.number().int(),
			},
			nonTTYIO(),
		);

		expect(result).toBe(3000);
	});
});

const required = (value: string) => {
	if (!value) {
		throw new Error("Name is required");
	}
};

describe("input — validate short-circuit", () => {
	it("returns `initial` that passes `validate`", async () => {
		expect(await input({ message: "Name?", initial: "crust", validate: required })).toBe("crust");
	});

	it("throws when `initial` is rejected by `validate`", async () => {
		await expect(input({ message: "Name?", initial: "", validate: required })).rejects.toThrow(
			"initial value rejected: Name is required",
		);
	});

	it("throws when non-TTY `default` is rejected by `validate`", async () => {
		await expect(
			input(
				{
					message: "Name?",
					default: "bad",
					validate: () => {
						throw new Error("nope");
					},
				},
				nonTTYIO(),
			),
		).rejects.toThrow("default value rejected: nope");
	});
});

describe("input — output terminal", () => {
	it("returns `default` without rendering when only the input is a TTY", async () => {
		const tty = createPromptIO();
		const redirected = createPromptIO({ isTTY: false });
		const io = { input: tty.io.input, output: redirected.io.output };

		expect(await input({ message: "Name?", default: "ci-user" }, io)).toBe("ci-user");
		expect(redirected.screen()).toBe("");
	});
});

describe("input — control keys", () => {
	it("ignores Tab and submits on Ctrl+J", async () => {
		const prompt = renderPrompt(input, { message: "Name?" });

		await tick();
		prompt.type("a");
		prompt.keys("tab");
		prompt.type("b");
		prompt.keys("ctrl+j");

		expect(await prompt.answer).toBe("ab");
	});
});

describe("input — schema submitted line", () => {
	it("renders the submitted text, not the schema output", async () => {
		const prompt = renderPrompt(input<{ name: string }>, {
			message: "Name?",
			schema: z.string().transform((name) => ({ name })),
		});

		await tick();
		prompt.type("crust");
		prompt.keys("return");

		expect(await prompt.answer).toEqual({ name: "crust" });
		expect(prompt.screen()).toContain("Name? crust");
		expect(prompt.screen()).not.toContain("[object Object]");
	});

	it("renders the default when submitting empty input", async () => {
		const prompt = renderPrompt(input<number>, {
			message: "Port?",
			default: "4000",
			schema: z.coerce.number().int(),
		});

		await tick();
		prompt.keys("return");

		expect(await prompt.answer).toBe(4000);
		expect(prompt.screen()).toContain("Port? 4000");
	});
});
