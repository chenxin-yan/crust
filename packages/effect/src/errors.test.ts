import { CrustError } from "@crustjs/core";
import { Cause, Effect, Exit } from "effect";
import { describe, expect, it } from "vite-plus/test";

import {
	CrustCommandNotFoundError,
	CrustDefinitionError,
	CrustEnvError,
	CrustOutputError,
	CrustParseError,
	CrustValidationError,
	fromCrustError,
	tryCrust,
	unwrapExit,
} from "./errors.ts";
import type { CrustTaggedError } from "./errors.ts";

declare module "@crustjs/core" {
	// A code an application adds, which @crustjs/effect has no tagged class for.
	interface CrustErrorDetailsMap {
		TEST_AUGMENTED: undefined;
	}
}

/** Run an Effect and unwrap its Exit the way handler() does. */
const runAndUnwrap = async <A, E>(effect: Effect.Effect<A, E>): Promise<A> =>
	unwrapExit(await Effect.runPromiseExit(effect));

describe("tagged errors", () => {
	const parentCommand = { meta: { name: "cli" }, args: [], flags: {}, subCommands: {} };
	const cases: Array<{
		error: CrustTaggedError["cause"];
		class: abstract new (...args: Array<never>) => CrustTaggedError;
		tag: CrustTaggedError["_tag"];
	}> = [
		{
			error: new CrustError("DEFINITION", "d", { subject: "context", name: "db" }),
			class: CrustDefinitionError,
			tag: "CrustDefinitionError",
		},
		{
			error: new CrustError("VALIDATION", "v", {
				issues: [{ message: "required", path: "flags.count" }],
			}),
			class: CrustValidationError,
			tag: "CrustValidationError",
		},
		{
			error: new CrustError("PARSE", "p", { flag: "bogus", reason: "unknown-flag" }),
			class: CrustParseError,
			tag: "CrustParseError",
		},
		{
			error: new CrustError("COMMAND_NOT_FOUND", "c", {
				input: "x",
				available: [],
				commandPath: ["cli"],
				// SAFETY: structural snapshot fixture; the wrapper only carries it through.
				parentCommand: parentCommand as never,
			}),
			class: CrustCommandNotFoundError,
			tag: "CrustCommandNotFoundError",
		},
		{
			error: new CrustError("ENV", "e", {
				issues: [{ name: "PORT", expected: "number", received: "invalid" }],
			}),
			class: CrustEnvError,
			tag: "CrustEnvError",
		},
		{
			error: new CrustError("OUTPUT", "o", {
				issues: [{ message: "expected number", path: "id" }],
			}),
			class: CrustOutputError,
			tag: "CrustOutputError",
		},
	];

	it.each(cases)(
		"round-trips a $tag through its tagged class",
		async ({ error, class: cls, tag }) => {
			const tagged = fromCrustError(error);
			expect(tagged).toBeInstanceOf(cls);
			expect(tagged._tag).toBe(tag);
			expect(tagged.message).toBe(error.message);
			expect(tagged.details).toBe(error.details);
			expect(tagged.cause).toBe(error);

			const caught = await Effect.runPromise(
				Effect.fail(tagged).pipe(Effect.catchTag(tag, (e) => Effect.succeed(e))),
			);
			expect(caught).toBe(tagged);
			await expect(runAndUnwrap(Effect.fail(tagged))).rejects.toBe(error);
		},
	);

	it("turns an AbortError into interruption, not a failure", async () => {
		const exit = await Effect.runPromiseExit(
			tryCrust(() => {
				throw new DOMException("Prompt was cancelled.", "AbortError");
			}),
		);
		expect(Exit.isFailure(exit)).toBe(true);
		if (!Exit.isFailure(exit)) {
			return;
		}
		expect(Cause.hasInterruptsOnly(exit.cause)).toBe(true);
		expect(Cause.hasFails(exit.cause)).toBe(false);
	});

	it("lets a CrustError of a code with no tagged class through unchanged", async () => {
		const custom = new CrustError("TEST_AUGMENTED", "augmented");
		expect(() => fromCrustError(custom)).toThrow(custom);
		const exit = await Effect.runPromiseExit(
			tryCrust(() => {
				throw custom;
			}),
		);
		expect(Exit.isFailure(exit) && Cause.hasDies(exit.cause)).toBe(true);
		await expect(
			runAndUnwrap(
				tryCrust(() => {
					throw custom;
				}),
			),
		).rejects.toBe(custom);
	});

	it("treats a non-Crust throw as a defect", async () => {
		const boom = new Error("boom");
		const exit = await Effect.runPromiseExit(
			tryCrust(() => {
				throw boom;
			}),
		);
		expect(Exit.isFailure(exit) && Cause.hasDies(exit.cause)).toBe(true);
		expect(Exit.isFailure(exit) && Cause.squash(exit.cause)).toBe(boom);
	});
});
