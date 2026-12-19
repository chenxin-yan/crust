import type { StandardJSONSchema, StandardSchema, StandardTyped } from "@crustjs/utils/schema";
import { z } from "zod";

import type { Equal, Expect } from "../../tests/helpers.ts";
import { Crust, declareResult, defineCommand } from "../index.ts";
import type { CommandDefinitionBuilder, RunOutcome, ShapeRunOutcome } from "../index.ts";
import { run } from "./run-invocation.ts";

type Completed<O> = Awaited<O> extends RunOutcome<infer Result> ? Result : never;

const user = z.object({ id: z.number(), status: z.enum(["active", "disabled"]) });
type User = z.output<typeof user>;

function _printConsumesTheFinalResult(pretty: boolean) {
	const app = new Crust("cli")
		.args({ name: "word", type: "string", required: true })
		.flags({ wide: { type: "boolean" } })
		.result(z.string().transform((word) => word.length))
		.action(({ args }) => args.word)
		.print((length, context) => {
			type _length = Expect<Equal<typeof length, number>>;
			type _wide = Expect<Equal<typeof context.flags.wide, boolean | undefined>>;
			// @ts-expect-error diagnostics belong in the action
			context.stderr("warning");
			return context.args.word + length;
		});
	// @ts-expect-error changing the result would invalidate the printer
	app.result(z.string());
	// @ts-expect-error declare the action before its printer
	new Crust("cli").print(() => "nothing");
	const base = new Crust("cli").action(() => 1);
	const inferred = base.print((count) => count.toFixed());
	const conditional = pretty ? inferred : base;
	// @ts-expect-error a conditional printer still expects a number
	conditional.action(() => "not a number");
	// @ts-expect-error a transformation would change the conditional printer's input
	conditional.result(z.number().transform(String));
	// @ts-expect-error replacing the action would invalidate the printer
	inferred.action(() => "not a number");
	// @ts-expect-error a printer returns text or writes to stdout
	new Crust("cli").action(() => 1).print((count) => count);
}

function _outputTypesTheResult() {
	const app = new Crust("cli").result(user).action(() => ({ id: 1, status: "active" }));
	const outcome = run(app, []);
	type _result = Expect<Equal<Completed<typeof outcome>, User>>;

	// Async actions return a promise of the schema input.
	const asyncApp = new Crust("cli").result(user).action(async () => ({ id: 1, status: "active" }));
	const asyncAppOutcome = run(asyncApp, []);
	type _async = Expect<Equal<Completed<typeof asyncAppOutcome>, User>>;
}

function _actionReturnIsCheckedAgainstTheSchemaInput() {
	// @ts-expect-error the action returns a string id
	new Crust("cli").result(user).action(() => ({ id: "1", status: "active" }));
	// @ts-expect-error the action returns an unknown status
	new Crust("cli").result(user).action(async () => ({ id: 1, status: "gone" }));
	// @ts-expect-error the action returns nothing
	new Crust("cli").result(user).action(() => {});
}

function _transformsTypeTheResultAsTheSchemaOutput() {
	const length = z.string().transform((value) => value.length);
	const app = new Crust("cli").result(length).action(() => "four");
	const outcome = run(app, []);
	type _result = Expect<Equal<Completed<typeof outcome>, number>>;
	// @ts-expect-error the action must return the schema input, not its output
	new Crust("cli").result(length).action(() => 4);
}

function _outputSurvivesLaterBuilderSteps() {
	const app = new Crust("cli")
		.result(user)
		.flags({ verbose: { type: "boolean" } })
		.args({ name: "id", type: "number", required: true })
		.action(({ args }) => ({ id: args.id, status: "active" }));
	const outcome = run(app, [], { args: { id: 1 } });
	type _result = Expect<Equal<Completed<typeof outcome>, User>>;
}

function _subcommandResultsUseTheSchemaOutput() {
	const show = defineCommand("show", (cmd) =>
		cmd.result(user).action(() => ({ id: 1, status: "disabled" as const })),
	);
	const app = new Crust("cli")
		.add(show)
		.command("list", (cmd) => cmd.result(z.array(user)).action(() => []));
	const shown: Promise<RunOutcome<User>> = run(app, ["show"]);
	const listed: Promise<RunOutcome<Array<User>>> = run(app, ["list"]);
	void shown;
	void listed;
}

function _outputAfterActionChecksTheActionResult() {
	const app = new Crust("cli").action(() => ({ id: 1, status: "active" as const })).result(user);
	const outcome = run(app, []);
	type _result = Expect<Equal<Completed<typeof outcome>, User>>;
	// @ts-expect-error the earlier action's result does not match the schema input
	new Crust("cli").action(() => ({ id: "1" })).result(user);
	// @ts-expect-error an earlier action that returns nothing does not satisfy the schema
	new Crust("cli").action(() => {}).result(z.number());
	new Crust("cli").action(() => {}).result(z.void());
}

function _replacingTheSchemaChecksTheActionReturn() {
	const length = z.string().transform((value) => value.length);
	const returnsString = new Crust("cli").result(length).action(() => "x");
	// @ts-expect-error the action still returns a string, not the transformed number
	returnsString.result(z.number());
	returnsString.result(z.string());
	// Without an action, a replacement only declares the new schema.
	const app = new Crust("cli")
		.result(length)
		.result(z.number())
		.action(() => 1);
	const outcome = run(app, []);
	type _result = Expect<Equal<Completed<typeof outcome>, number>>;
}

function _promiseOutputsAreAwaitedLikeActionResults() {
	const app = new Crust("cli").result(z.promise(z.number())).action(async () => 3);
	const outcome = run(app, []);
	type _result = Expect<Equal<Completed<typeof outcome>, number>>;
	const actionless = new Crust("cli").result(z.promise(z.number()));
	const actionlessOutcome = run(actionless, []);
	type _actionless = Expect<Equal<Completed<typeof actionlessOutcome>, number>>;
}

function _schemasWithoutTypesAcceptAnyReturn(schema: StandardSchema) {
	const app = new Crust("cli").result(schema).action(() => 42);
	const outcome = run(app, []);
	type _result = Expect<Equal<Completed<typeof outcome>, unknown>>;
}

// A Standard Typed declaration (no `validate`) types the result; TypeScript is its only check.
function _declarationsTypeTheResult(
	declared: StandardTyped<User>,
	typed: StandardJSONSchema<User>,
) {
	const app = new Crust("cli").result(declared).action(() => ({ id: 1, status: "active" }));
	const outcome = run(app, []);
	type _result = Expect<Equal<Completed<typeof outcome>, User>>;
	const withJson = new Crust("cli").result(typed).action(() => ({ id: 1, status: "active" }));
	const withJsonOutcome = run(withJson, []);
	type _json = Expect<Equal<Completed<typeof withJsonOutcome>, User>>;
	// @ts-expect-error the action returns a string id
	new Crust("cli").result(declared).action(() => ({ id: "1", status: "active" }));
	// @ts-expect-error `.result()` after `.action()` checks the action's result against it
	new Crust("cli").action(() => ({ id: "1" })).result(declared);
	// @ts-expect-error a declaration does not validate, so it is not a flag schema
	new Crust("cli").flags({ user: { type: "json", schema: declared } });
}

function _aDeclarationIsNotAnArgumentSchema(declared: StandardTyped<string>) {
	// @ts-expect-error a declaration does not validate, so it is not an argument schema
	new Crust("cli").args({ name: "user", schema: declared });
}

// A declaration transforms nothing: it declares one type, in either call order.
function _aDeclarationDeclaresOneType(declared: StandardTyped<string, number>) {
	// @ts-expect-error its input and output types differ
	new Crust("cli").result(declared).action(() => "four");
	// @ts-expect-error its input and output types differ
	new Crust("cli").action(() => "four").result(declared);
}

// A declaration checks nothing at run time, so what it receives is checked: the awaited result
// or a generator's return value, not the promise or generator, in either call order.
function _aDeclarationChecksTheCompletedResult(declared: StandardTyped<object>) {
	// @ts-expect-error the promise is an object; its value, 42, is not
	new Crust("cli").result(declared).action(async () => 42);
	// @ts-expect-error the generator is an object; its return value, 42, is not
	new Crust("cli").result(declared).action(async function* () {
		yield 1;
		return 42;
	});
	// @ts-expect-error the promise is an object; its value, 42, is not
	new Crust("cli").action(async () => 42).result(declared);
	new Crust("cli")
		.action(async function* () {
			yield 1;
			return 42;
		})
		// @ts-expect-error the generator is an object; its return value, 42, is not
		.result(declared);
	const resolved = new Crust("cli").result(declared).action(async () => ({ id: 1 }));
	const resolvedOutcome = run(resolved, []);
	type _resolved = Expect<Equal<Completed<typeof resolvedOutcome>, object>>;
	new Crust("cli")
		.args({ name: "id", type: "number", required: true })
		.result(declared)
		.action(async ({ args }) => {
			type _args = Expect<Equal<typeof args.id, number>>;
			return { id: args.id };
		});
}

// A generic validating schema is forwarded without the declaration rules.
function _forwardGenericSchema<S extends StandardSchema>(schema: S) {
	return new Crust("cli").result(schema);
}

// A declaration is one thing: a union with a member without `validate` is rejected, in either
// call order. A union of validating schemas behaves as before.
function _unionsWithADeclarationAreRejected(
	mixed: StandardSchema<string, boolean> | StandardTyped<number>,
	sameInput: StandardSchema<string, number> | StandardTyped<string>,
	declarations: StandardTyped<string> | StandardTyped<number>,
) {
	// @ts-expect-error a union with a declaration
	new Crust("cli").result(mixed).action(() => "text");
	// @ts-expect-error a union with a declaration
	new Crust("cli").action(() => "text").result(mixed);
	// @ts-expect-error a union with a declaration, even when every member accepts the result
	new Crust("cli").result(sameInput).action(() => "x");
	// @ts-expect-error a union of declarations
	new Crust("cli").result(declarations).action(() => "x");
	const validating = new Crust("cli").result(z.string().or(z.number())).action(() => "x");
	const validatingOutcome = run(validating, []);
	type _validating = Expect<Equal<Completed<typeof validatingOutcome>, string | number>>;
	void _forwardGenericSchema(z.string());
}

// What dispatch hands a declaration is the completed result: a promise's value, an async
// generator's `return`, and anything else as it is, a plain async iterable included.
function _aDeclarationAcceptsWhatDispatchHandsIt(
	iterable: StandardTyped<AsyncIterable<number>>,
	declared: StandardTyped<number>,
) {
	const values: AsyncIterable<number> = {
		async *[Symbol.asyncIterator]() {
			yield 1;
		},
	};
	new Crust("cli").result(iterable).action(() => values);
	new Crust("cli").action(() => values).result(iterable);
	new Crust("cli").result(declared).action(async () => 1);
	new Crust("cli").action(async () => 1).result(declared);
	// @ts-expect-error the promise's value is a string
	new Crust("cli").result(declared).action(async () => "1");
	// @ts-expect-error the generator's return value is a string
	new Crust("cli").result(declared).action(async function* () {
		yield 1;
		return "1";
	});
}

// Without a known action nothing gives the declared type: the result is `unknown` (`undefined`
// at run time) until an action is registered. A real schema still types an actionless result.
function _anActionlessDeclarationDoesNotTypeTheResult(
	declared: StandardTyped<number>,
	open: CommandDefinitionBuilder,
) {
	const leaf = new Crust("cli").result(declared);
	const leafOutcome = run(leaf, []);
	type _leaf = Expect<Equal<Completed<typeof leafOutcome>, unknown>>;
	const withAction = leaf.action(() => 1);
	const withActionOutcome = run(withAction, []);
	type _action = Expect<Equal<Completed<typeof withActionOutcome>, number>>;
	// A builder whose action TypeScript does not know may return anything.
	const annotated = open.result(declared);
	// A recipe builder cannot run; `_types.shape` is the root shape `run([])` would read.
	type _annotated = Expect<
		Equal<Completed<ShapeRunOutcome<(typeof annotated)["_types"]["shape"]>>, unknown>
	>;
	const schemaLeaf = new Crust("cli").result(z.number().default(3));
	const schemaLeafOutcome = run(schemaLeaf, []);
	type _schema = Expect<Equal<Completed<typeof schemaLeafOutcome>, number>>;
}

// `.result()` takes a validator or a declaration without `validate`, nothing in between.
function _malformedValidatorsAreRejected() {
	// @ts-expect-error `validate` is neither a validator nor absent
	new Crust("cli").result({ "~standard": { version: 1, vendor: "test", validate: false } });
	// @ts-expect-error `validate` returns neither a value nor issues
	new Crust("cli").result({ "~standard": { version: 1, vendor: "test", validate: () => ({}) } });
	new Crust("cli").result({
		"~standard": {
			version: 1,
			vendor: "test",
			validate: (value) => {
				type _value = Expect<Equal<typeof value, unknown>>;
				return { value };
			},
		},
	});
}

function _declareResultDeclaresTheResultType() {
	const typed = new Crust("cli").result(declareResult<number>()).action(() => 42);
	const typedOutcome = run(typed, []);
	type _typed = Expect<Equal<Completed<typeof typedOutcome>, number>>;
	const published = new Crust("cli")
		.result(declareResult<number>({ type: "number" }))
		.action(async () => 42);
	const publishedOutcome = run(published, []);
	type _published = Expect<Equal<Completed<typeof publishedOutcome>, number>>;
	// @ts-expect-error -- the action's result does not match the declared type (FIX_OUTPUT)
	new Crust("cli").result(declareResult<number>()).action(() => "four");
	// @ts-expect-error -- a declaration validates nothing, so it is no flag schema
	new Crust("cli").flags({ port: { type: "json", schema: declareResult<number>() } });
}

function _declarationsWithoutTypesAcceptAnyReturn() {
	const app = new Crust("cli")
		.result({ "~standard": { version: 1, vendor: "crust-test" } })
		.action(() => 42);
	const outcome = run(app, []);
	type _result = Expect<Equal<Completed<typeof outcome>, unknown>>;
}
