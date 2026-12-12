import { z } from "zod";

import type { Equal, Expect } from "../../tests/helpers.ts";
import { Crust, defineCommand, defineContext } from "../index.ts";
import type { CommandDefinition, CommandShape, RunOutcome } from "../index.ts";
import { run, at } from "./run-invocation.ts";

type Completed<O> = Extract<Awaited<O>, { status: "completed" }>;
type Failed<O> = Extract<Awaited<O>, { status: "failed" }>;

// Compile-time regression checks; intentionally never invoked.
function _generatorTypesEventsAndResult() {
	const app = new Crust("cli").action(async function* () {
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
	const sync = defineCommand("sync", (cmd) =>
		cmd.flags({ dry: { type: "boolean" } }).action(async function* () {
			yield { file: "a.txt" };
			return 1;
		}),
	);
	const app = new Crust("cli").add(sync);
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
	const app = new Crust("cli").action(async function* () {
		return "ok";
	});
	const outcome = run(app, []);
	type _events = Expect<Equal<Completed<typeof outcome>["events"], ReadonlyArray<never>>>;
}

function _normalActionsHaveNoEvents() {
	const app = new Crust("cli").action(() => 1);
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
	const app = new Crust("cli").action(async () => count());
	const outcome = run(app, []);
	type _result = Expect<
		Equal<Completed<typeof outcome>["result"], AsyncGenerator<number, string, unknown>>
	>;
	type _noEvents = Expect<
		Equal<"events" extends keyof Completed<typeof outcome> ? true : false, false>
	>;
	const forwarded = new Crust("cli").action(async function* () {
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
	const app = new Crust("cli").action(() => (streaming ? count() : "skipped"));
	const outcome = run(app, []);
	type _result = Expect<Equal<Completed<typeof outcome>["result"], number | "skipped">>;
	type _events = Expect<
		Equal<Completed<typeof outcome>["events"], ReadonlyArray<string> | undefined>
	>;
	void run(app, [], {}, { onEvent: (event) => event satisfies string });
	void app.output(z.union([z.number(), z.string()]));
	// @ts-expect-error the other branch completes with a string
	void app.output(z.number());
}

function _subcommandsAndHandlesKeepEvents() {
	const watch = defineCommand("watch", (cmd) =>
		cmd.action(async function* () {
			yield 1;
		}),
	);
	const app = new Crust("cli").add(watch);
	const watchOutcome = run(app, ["watch"]);
	type _run = Expect<Equal<Completed<typeof watchOutcome>["events"], ReadonlyArray<number>>>;
	const handle = at(app, ["watch"]);
	type _handle = Expect<
		Equal<Completed<ReturnType<typeof handle.run>>["events"], ReadonlyArray<number>>
	>;
	// Context-owned flags reshape added children; events survive.
	const withFlags = new Crust("cli")
		.provide(
			defineContext("auth")
				.flags({ token: { type: "string" } })
				.setup(({ flags }) => flags.token)(),
		)
		.command("tail", (cmd) =>
			cmd.action(async function* () {
				yield "line";
			}),
		);
	const tailOutcome = run(withFlags, ["tail"]);
	type _inherited = Expect<Equal<Completed<typeof tailOutcome>["events"], ReadonlyArray<string>>>;
}

function _annotatedDefinitionsKeepTheirEvents() {
	// Annotations that leave Events open (as published Extensions write them) still match.
	const _open: CommandDefinition<
		"watch",
		readonly [],
		CommandShape<[], {}, {}, void, {}>
	> = defineCommand("watch", (cmd) =>
		cmd.action(async function* () {
			yield 1;
		}),
	);
	const exact: CommandDefinition<
		"watch",
		readonly [],
		CommandShape<[], {}, {}, void, {}, ReadonlyArray<number>>
	> = defineCommand("watch", (cmd) =>
		cmd.action(async function* () {
			yield 1;
		}),
	);
	const app = new Crust("cli").add(exact);
	const watchOutcome = run(app, ["watch"]);
	type _exact = Expect<Equal<Completed<typeof watchOutcome>["events"], ReadonlyArray<number>>>;
}

function _outputChecksTheGeneratorReturn() {
	const user = z.object({ id: z.number() });
	const app = new Crust("cli").output(user).action(async function* () {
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
	// @ts-expect-error a promise of a generator is a result, not the schema's input
	new Crust("cli").output(user).action(async () => progress());
	// @ts-expect-error the generator returns a string id
	new Crust("cli").output(user).action(async function* () {
		yield 1;
		return { id: "1" };
	});
	const late = new Crust("cli").action(async function* () {
		yield 1;
		return { id: 1 };
	});
	void late.output(user);
	// @ts-expect-error `.output()` after `.action()` checks the generator's return value
	void late.output(z.string());
}

function _alwaysThrowingGeneratorSubcommands() {
	// A generator that only throws returns `never`, which TypeScript matches against
	// `CommandRecipeResult` structurally.
	new Crust("cli").command("fail", (cmd) =>
		// oxlint-disable-next-line require-yield -- it throws before yielding on purpose.
		cmd.action(async function* () {
			throw new Error("unavailable");
		}),
	);
}

function _aRecipeThatOnlyThrowsKeepsEventsOnAFailedOutcome() {
	const app = new Crust("cli").command("child", (): never => {
		throw new Error("never built");
	});
	const outcome = run(app, ["child"]);
	type _failedEvents = Failed<typeof outcome>["events"];
}
