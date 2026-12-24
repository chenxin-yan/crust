import { z } from "zod";

import { run, at } from "../../src/command/run-invocation.ts";
import { defineCommand, defineContext } from "../../src/index.ts";
import type { CommandDefinition, CommandShape, RunOutcome } from "../../src/index.ts";
import type { Equal, Expect } from "../support/helpers.ts";

type Completed<O> = Extract<Awaited<O>, { status: "completed" }>;
type Failed<O> = Extract<Awaited<O>, { status: "failed" }>;

function _generatorTypesEventsAndResult() {
	const app = defineCommand("cli").action(async function* () {
		yield { step: 1 };
		yield "done" as const;
		return 42;
	});
	const outcome = run(app, []);
	type _result = Expect<Equal<Completed<typeof outcome>["result"], number>>;
	type _events = Expect<
		Equal<Completed<typeof outcome>["events"], ReadonlyArray<{ step: number } | "done">>
	>;
	type _failedEvents = Expect<
		Equal<Failed<typeof outcome>["events"], ReadonlyArray<{ step: number } | "done"> | undefined>
	>;
	type _outcome = Expect<
		Equal<Awaited<typeof outcome>, RunOutcome<number, ReadonlyArray<{ step: number } | "done">>>
	>;
}

function _onEventReceivesTheYieldedValues() {
	const sync = defineCommand("sync")
		.flags({ dry: { type: "boolean" } })
		.action(async function* () {
			yield { file: "a.txt" };
			return 1;
		});
	const app = defineCommand("cli").add(sync);
	const onEvent = (event: { file: string }) => event.file;
	void run(app, ["sync"], {}, { onEvent });
	void run(app, ["sync"], { flags: { dry: true } }, { onEvent: (event) => event.file });
	void at(app, ["sync"]).run({}, { onEvent });
	// A callback written for any event still fits.
	void run(app, ["sync"], {}, { onEvent: (event: unknown) => event });
	// @ts-expect-error -- the event is `{ file: string }`
	void run(app, ["sync"], {}, { onEvent: (event) => event.path });
	// @ts-expect-error -- the event is `{ file: string }`
	void at(app, ["sync"]).run({}, { onEvent: (event: { path: string }) => event });
}

function _zeroYieldsStillReportEvents() {
	// oxlint-disable-next-line require-yield -- a generator that yields nothing still streams.
	const app = defineCommand("cli").action(async function* () {
		return "ok";
	});
	const outcome = run(app, []);
	type _events = Expect<Equal<Completed<typeof outcome>["events"], ReadonlyArray<never>>>;
}

function _normalActionsHaveNoEvents() {
	const app = defineCommand("cli").action(() => 1);
	const outcome = run(app, []);
	type _outcome = Expect<Equal<Awaited<typeof outcome>, RunOutcome<number>>>;
	type _noEvents = Expect<
		Equal<"events" extends keyof Completed<typeof outcome> ? true : false, false>
	>;
}

function _aPromiseOfAGeneratorIsTheResult() {
	async function* count() {
		yield 1;
		return "end";
	}
	const app = defineCommand("cli").action(async () => count());
	const outcome = run(app, []);
	type _result = Expect<
		Equal<Completed<typeof outcome>["result"], AsyncGenerator<number, string, unknown>>
	>;
	type _noEvents = Expect<
		Equal<"events" extends keyof Completed<typeof outcome> ? true : false, false>
	>;
	const forwarded = defineCommand("cli").action(async function* () {
		return yield* count();
	});
	const forwardedOutcome = run(forwarded, []);
	type _forwarded = Expect<
		Equal<Completed<typeof forwardedOutcome>["events"], ReadonlyArray<number>>
	>;
}

function _aGeneratorOnOneBranchStreamsOnThatBranch() {
	async function* count() {
		yield "a";
		return 2;
	}
	const streaming = Math.random() > 0.5;
	const app = defineCommand("cli").action(() => (streaming ? count() : "skipped"));
	const outcome = run(app, []);
	type _result = Expect<Equal<Completed<typeof outcome>["result"], number | "skipped">>;
	type _events = Expect<
		Equal<Completed<typeof outcome>["events"], ReadonlyArray<string> | undefined>
	>;
	void run(app, [], {}, { onEvent: (event) => event satisfies string });
	void app.result(z.union([z.number(), z.string()]));
	// @ts-expect-error the other branch completes with a string
	void app.result(z.number());
}

function _subcommandsAndHandlesKeepEvents() {
	const watch = defineCommand("watch").action(async function* () {
		yield 1;
	});
	const app = defineCommand("cli").add(watch);
	const watchOutcome = run(app, ["watch"]);
	type _run = Expect<Equal<Completed<typeof watchOutcome>["events"], ReadonlyArray<number>>>;
	const handle = at(app, ["watch"]);
	type _handle = Expect<
		Equal<Completed<ReturnType<typeof handle.run>>["events"], ReadonlyArray<number>>
	>;
	// A Context read adds flags without dropping events.
	const auth = defineContext("auth")
		.flags({ token: { type: "string" } })
		.setup(({ flags }) => flags.token);
	const withFlags = defineCommand("cli")
		.provide(auth())
		.add(
			defineCommand("tail")
				.use(auth)
				.action(async function* () {
					yield "line";
				}),
		);
	const tailOutcome = run(withFlags, ["tail"], { flags: { token: "ok" } });
	type _inherited = Expect<Equal<Completed<typeof tailOutcome>["events"], ReadonlyArray<string>>>;
}

function _annotatedDefinitionsKeepTheirEvents() {
	// Annotations that leave Events open (as published Extensions write them) still match.
	const _open: CommandDefinition<
		"watch",
		readonly [],
		CommandShape<[], {}, {}, void, {}>
	> = defineCommand("watch").action(async function* () {
		yield 1;
	});
	const exact: CommandDefinition<
		"watch",
		readonly [],
		CommandShape<[], {}, {}, void, {}, ReadonlyArray<number>>
	> = defineCommand("watch").action(async function* () {
		yield 1;
	});
	const app = defineCommand("cli").add(exact);
	const watchOutcome = run(app, ["watch"]);
	type _exact = Expect<Equal<Completed<typeof watchOutcome>["events"], ReadonlyArray<number>>>;
}

function _outputChecksTheGeneratorReturn() {
	const user = z.object({ id: z.number() });
	const app = defineCommand("cli")
		.result(user)
		.action(async function* () {
			yield "progress";
			return { id: 1 };
		});
	const outcome = run(app, []);
	type _result = Expect<Equal<Completed<typeof outcome>["result"], { id: number }>>;
	type _events = Expect<Equal<Completed<typeof outcome>["events"], ReadonlyArray<string>>>;
	async function* progress() {
		yield "progress";
		return { id: 1 };
	}
	defineCommand("cli")
		.result(user)
		// @ts-expect-error a promise of a generator is a result, not the schema's input
		.action(async () => progress());
	defineCommand("cli")
		.result(user)
		// @ts-expect-error the generator returns a string id
		.action(async function* () {
			yield 1;
			return { id: "1" };
		});
	const late = defineCommand("cli").action(async function* () {
		yield 1;
		return { id: 1 };
	});
	void late.result(user);
	// @ts-expect-error `.result()` after `.action()` checks the generator's return value
	void late.result(z.string());
}

function _alwaysThrowingGeneratorSubcommands() {
	// A generator that only throws still gives an attachable command.
	defineCommand("cli").add(
		// oxlint-disable-next-line require-yield -- it throws before yielding on purpose.
		defineCommand("fail").action(async function* () {
			throw new Error("unavailable");
		}),
	);
}

function _aDeclarationThatOnlyThrowsKeepsEventsOnAFailedOutcome() {
	const app = defineCommand("cli").add(
		defineCommand("child").defer((): never => {
			throw new Error("never built");
		}),
	);
	const outcome = run(app, ["child"]);
	type _failedEvents = Expect<
		Equal<Failed<typeof outcome>["events"], ReadonlyArray<unknown> | undefined>
	>;
}
