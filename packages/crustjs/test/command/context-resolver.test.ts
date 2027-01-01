import { describe, expect, it } from "vite-plus/test";

import { contextSources, defineContext } from "../../src/api/context.ts";
import { defineFlag } from "../../src/api/flags.ts";
import { createContextResolver } from "../../src/command/context-resolver.ts";
import type { ErasedContextBag } from "../../src/command/context-resolver.ts";
import type { CaughtError } from "../../src/errors.ts";
import type { InvocationIO } from "../../src/types.ts";

// No Context setup in these tests reads or writes the streams, so each method throws.
const unused = (): never => {
	throw new Error("These tests use no IO");
};
const unusedOutput = Object.assign(() => unused(), {
	write: unused,
	lineEnded: true,
	isTTY: false,
	columns: undefined,
});
const unusedIO: InvocationIO = {
	stdin: { isTTY: false, text: unused, stream: unused },
	stdout: unusedOutput,
	stderr: unusedOutput,
	report: unused,
};

/** A resolver with IO that must stay unused and a signal that never aborts. */
function resolverFor(
	contexts: Parameters<typeof createContextResolver>[0],
	disposal: AsyncDisposableStack,
	flagContexts: Parameters<typeof createContextResolver>[1] = new Map(),
) {
	return createContextResolver(
		contexts,
		flagContexts,
		unusedIO,
		disposal,
		new AbortController().signal,
	);
}

const nextTimer = () =>
	new Promise((resolve) => {
		setTimeout(resolve, 0);
	});

describe("createContextResolver", () => {
	it("pre-handles early bag rejections so enumeration cannot crash the process", async () => {
		const token = defineFlag({ type: "string" });
		const gate = defineContext("gate")
			.flags({ token })
			.setup(() => "gate");
		let unhandled: CaughtError;
		const onUnhandled = (error: CaughtError) => {
			unhandled = error;
		};
		process.on("unhandledRejection", onUnhandled);
		try {
			await using disposal = new AsyncDisposableStack();
			const resolver = resolverFor([gate()], disposal, new Map([["gate", ["token"]]]));
			const bag = resolver.bag([gate]);
			// Spread invokes every getter without awaiting; before flag validation the
			// getter returns a rejected promise that must arrive pre-handled.
			const spread = { ...bag };
			await nextTimer();
			expect(unhandled).toBeUndefined();
			await expect(spread.gate).rejects.toMatchObject({
				details: { reason: "flags-before-validation" },
			});
		} finally {
			process.off("unhandledRejection", onUnhandled);
		}
	});

	it("keeps a dependency that rejects after a setup spread its bag handled", async () => {
		const dep = defineContext("dep").setup(() => Promise.reject(new Error("dep failed")));
		// Spread invokes the dependency getter without awaiting its promise.
		const parent = defineContext("parent")
			.use(dep)
			.setup(({ ctx }) => ({ ...ctx }));
		let unhandled: CaughtError;
		const onUnhandled = (error: CaughtError) => {
			unhandled = error;
		};
		process.on("unhandledRejection", onUnhandled);
		try {
			await using disposal = new AsyncDisposableStack();
			const resolver = resolverFor([dep(), parent()], disposal);
			await resolver.bag([parent]).parent;
			await expect(resolver.bag([dep]).dep).rejects.toThrow("dep failed");
			await nextTimer();
			expect(unhandled).toBeUndefined();
		} finally {
			process.off("unhandledRejection", onUnhandled);
		}
	});

	it("keeps missing and disposed guards on lazy bag getters", async () => {
		const service = defineContext("service").setup(() => "service");
		await using missingDisposal = new AsyncDisposableStack();
		const missing = resolverFor([], missingDisposal).bag([service]);
		await expect(missing.service).rejects.toMatchObject({ details: { reason: "missing-context" } });

		let disposed: ErasedContextBag;
		{
			await using disposal = new AsyncDisposableStack();
			const resolver = resolverFor([service()], disposal);
			disposed = resolver.bag([service]);
			const first = disposed.service;
			expect(disposed.service).toBe(first);
			expect(await first).toBe("service");
			await resolver.settle();
			expect(disposed.service).toBe(first);
		}
		await expect(disposed.service).rejects.toMatchObject({
			details: { reason: "context-after-disposal" },
		});
	});

	it("exposes its sources under the contextSources symbol without pulling anything", async () => {
		let built = 0;
		const db = defineContext("db").setup(() => {
			built += 1;
			return "db";
		});
		const instance = db();
		await using disposal = new AsyncDisposableStack();
		const bag = resolverFor([instance], disposal).bag([instance]);

		expect(bag[contextSources]).toEqual([instance]);
		expect(Object.isFrozen(bag[contextSources])).toBe(true);
		expect(Object.keys(bag)).toEqual(["db"]);
		expect(Object.getOwnPropertyDescriptor(bag, contextSources)?.enumerable).toBe(false);
		expect(built).toBe(0);
	});

	it("settle() drains dependencies started while it waits, then closes construction", async () => {
		const log: Array<string> = [];
		let freshSetups = 0;
		const gate = Promise.withResolvers<void>();
		const lateGate = Promise.withResolvers<void>();
		const late = defineContext("late").setup(async ({ defer }) => {
			await lateGate.promise;
			defer(() => {
				log.push("defer:late");
			});
			return {
				[Symbol.asyncDispose]: async () => {
					log.push("dispose:late");
				},
			};
		});
		const slow = defineContext("slow")
			.use(late)
			.setup(async ({ ctx }) => {
				await gate.promise;
				return await ctx.late;
			});
		const fresh = defineContext("fresh").setup(() => {
			freshSetups++;
			return "fresh";
		});

		{
			await using disposal = new AsyncDisposableStack();
			const resolver = resolverFor([late(), slow(), fresh()], disposal);
			const bag = resolver.bag([slow, late, fresh]);
			const pulled = bag.slow;
			let settled = false;
			const draining = resolver.settle().finally(() => {
				settled = true;
			});

			// `late` is pulled only after settle() started waiting on `slow`.
			gate.resolve();
			await nextTimer();
			expect(settled).toBe(false);
			lateGate.resolve();
			await draining;
			expect(await pulled).toBe(await bag.late);

			await expect(bag.fresh).rejects.toMatchObject({
				code: "DEFINITION",
				details: { subject: "context", name: "fresh", reason: "context-during-disposal" },
			});
			expect(freshSetups).toBe(0);
		}
		expect(log).toEqual(["dispose:late", "defer:late"]);
	});
});
