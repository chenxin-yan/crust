import type { StandardSchema } from "@crustjs/utils/schema";

import { defineContext } from "../../src/api/context.ts";
import type { ContextBag } from "../../src/api/context.ts";
import { defineExtension } from "../../src/api/extension.ts";
import { defineFlag } from "../../src/api/flags.ts";
import { defineCommand } from "../../src/command/crust.ts";
import { run, at } from "../../src/command/run-invocation.ts";
import type { Equal, Expect } from "../support/helpers.ts";

function _typecheckRejectsVariadicMethodsOnConditionalBuilderUnion(condition: boolean) {
	const text = defineContext("db").setup(() => "text");
	const other = defineContext("other").setup(() => 1);
	const c = defineCommand("cli");

	// @ts-expect-error -- .provide() rejects failed input inference on a builder union
	void (condition ? c.provide(text()) : c).provide(other());
	// @ts-expect-error -- union of distinct builders is not callable via .flags()
	void (condition ? c.provide(text()) : c).flags({ verbose: { type: "boolean" } });

	// flags-only unions share Ctx; the union check must inspect the whole receiver to reject them
	const flagsUnion = condition ? c.flags({ first: { type: "boolean" } }) : c;
	// @ts-expect-error -- union of builders differing only in Flags is not callable via .flags()
	void flagsUnion.flags({ second: { type: "boolean" } });
	// @ts-expect-error -- union of distinct builders is not callable via .args()
	void flagsUnion.args({ name: "target", type: "string" });
	// @ts-expect-error -- .provide() rejects failed inference even when both branches share Ctx
	void flagsUnion.provide(other());

	const child = defineCommand("child");
	const treeUnion = condition ? c.add(child) : c;
	// @ts-expect-error -- .add() rejects a union of builders that differ in state
	void treeUnion.add(child.as("other"));
	// @ts-expect-error -- inline .add() has the same union check
	void treeUnion.add(defineCommand("inline"));

	const extension = defineExtension("conditional");
	// @ts-expect-error -- app-capability builders still reject union calls via .extend()
	void flagsUnion.extend(extension);

	const reads = condition ? c.use(text) : c;
	// @ts-expect-error -- .use() rejects failed input inference on a union
	void reads.use(other);

	// identical branches collapse and chain normally
	void (condition ? c.provide(text()) : c.provide(text()))
		.provide(other())
		.use(text)
		.use(other)
		.action(({ ctx }) => {
			type _ctx = Expect<Equal<typeof ctx, ContextBag<{ db: string } & { other: number }>>>;
		});

	// non-variadic methods on a union keep working; ctx is the honest union of both branches
	void (condition ? c.use(text) : c).action(({ ctx }) => {
		type _ctx = Expect<Equal<typeof ctx, ContextBag<{ db: string }> | ContextBag>>;
	});
}

// Builder methods read their state off an inferred `this`; explicit type arguments would skip
// that inference and type the call against no builder state, so they are rejected.
// `.action()` keeps class parameters and accepts them.
function _typecheckRejectsExplicitTypeArgumentsOnStateMethods() {
	const app = defineCommand("cli").flags({ verbose: { type: "boolean" } });
	const child = defineCommand("child");
	// @ts-expect-error -- FIX_EXPLICIT_TYPE_ARGUMENTS
	void app.flags<{ force: { type: "boolean" } }>({ force: { type: "boolean" } });
	// @ts-expect-error -- FIX_EXPLICIT_TYPE_ARGUMENTS
	void app.args<[{ name: "target"; type: "string" }]>({ name: "target", type: "string" });
	void app.action<void>(() => {});
	// @ts-expect-error -- FIX_EXPLICIT_TYPE_ARGUMENTS
	void app.add<readonly [typeof child]>(child);
	// @ts-expect-error -- an inline definition cannot bypass state checks with explicit arguments
	void app.add<readonly [typeof child]>(defineCommand("child"));
	// @ts-expect-error -- FIX_EXPLICIT_TYPE_ARGUMENTS
	void run<readonly []>(app, []);
	// @ts-expect-error -- FIX_EXPLICIT_TYPE_ARGUMENTS
	void at<readonly []>(app, []);
}

// Generic receivers resolve builder state through their constraint.
function _typecheckAcceptsGenericReceivers() {
	const child = defineCommand("child");
	const fresh = defineCommand("root");
	function withEverything<C extends typeof fresh>(c: C) {
		void c.args({ name: "target", type: "string" });
		void c.add(child);
		void c.add(defineCommand("inline"));
		void c.action(() => {});
		return c.flags({ verbose: { type: "boolean" } });
	}
	type _flags = Expect<
		Equal<keyof ReturnType<typeof withEverything<typeof fresh>>["_types"]["flags"], "verbose">
	>;
	// The same constraint holds when the receiver comes through an explicit this parameter.
	function addChildren(this: typeof fresh) {
		return this.add(child).add(defineCommand("inline"));
	}
	void run(addChildren.call(fresh), ["inline"]);
}

// a union receiver cannot drop one branch's Extension Context demands
function _typecheckUnionReceiverKeepsExtensionContextDemands(condition: boolean) {
	const db = defineContext("db").setup(() => "ok");
	const wrongDb = defineContext("db").setup(() => 42);
	const extension = defineExtension("demands")
		.use(db)
		.preRun(async ({ ctx }) => {
			(await ctx.db).toUpperCase();
		});
	const base = defineCommand("app").provide(db());
	const child = defineCommand("child").provide(wrongDb());
	// @ts-expect-error -- FIX_DEPENDENCY_TYPE through the Extension's demands
	void base.extend(extension).add(child);
	// @ts-expect-error -- the union receiver is rejected rather than checked against `{}` demands
	void (condition ? base.extend(extension) : base).add(child);
	// @ts-expect-error -- the union receiver is rejected rather than checked against `{}` demands
	void (condition ? base.extend(extension) : base).add(defineCommand("child").provide(wrongDb()));
}

// explicit registration inputs preserve inference without bypassing collision checks
function _typecheckExplicitInputsOnConditionalBuilderUnion(condition: boolean) {
	const text = defineContext("db").setup(() => "text");
	const other = defineContext("other").setup(() => 1);
	const c = defineCommand("cli");
	const contextUnion = condition ? c.provide(text()) : c;

	// @ts-expect-error -- an explicit input tuple still checks FIX_DUPLICATE_CONTEXT
	void contextUnion.provide<readonly [ReturnType<typeof text>]>(text());
	void contextUnion.provide<readonly [ReturnType<typeof other>]>(other()).action(({ ctx }) => {
		type _ctx = Expect<Equal<typeof ctx, ContextBag>>;
	});

	const reads = condition ? c.use(text) : c;
	reads.use<readonly [typeof other]>(other).action(async ({ ctx }) => {
		const value = await ctx.other;
		type _value = Expect<Equal<typeof value, number>>;
	});
}

// accepts a definition union whose variants alias each other's canonical name
function _typecheckAcceptsCrossAliasedDefinitionUnion(condition: boolean) {
	const x = defineCommand("x", { aliases: ["y"] });
	const y = defineCommand("y", { aliases: ["x"] });
	void defineCommand("app").add(condition ? x : y);
}

function _typecheckSameNameConditionalDefinitionsStayRuntimeOnly(condition: boolean) {
	const a = defineCommand("task").add(defineCommand("a"));
	const b = defineCommand("task").add(defineCommand("b"));
	const tree = defineCommand("cli").add(condition ? a : b);
	void run(tree, ["task", "a"]);
	void run(tree, ["task", "b"]);

	const left = defineCommand("same", { aliases: ["left"] });
	const right = defineCommand("same", { aliases: ["right"] });
	const element = defineCommand("cli").add(condition ? left : right);
	void element.add(defineCommand("left"));
	void run(element, ["runtime-only"]);
	const spread = defineCommand("cli").add(...(condition ? ([left] as const) : ([right] as const)));
	void spread.add(defineCommand("left"));
	void run(spread, ["runtime-only"]);
}

function _typecheckTypesPulledCapabilitiesAndLocalValuesInActions() {
	const verbose = defineFlag({ type: "boolean" });
	const logging = defineContext("logging")
		.flags({ verbose })
		.setup(({ flags }) => ({
			verbose: flags.verbose === true,
		}));
	defineCommand("cli")
		.flags({ rootOnly: { type: "string" } })
		.provide(logging())
		.add(
			defineCommand("level1")
				.use(logging)
				.add(
					defineCommand("level2")
						.use(logging)
						.args({ name: "target", type: "string", required: true })
						.action(async ({ args, flags, ctx }) => {
							const log = await ctx.logging;
							type _target = Expect<Equal<typeof args.target, string>>;
							type _verbose = Expect<Equal<typeof log.verbose, boolean>>;
							// A used Context's flags are action-visible
							type _flag = Expect<Equal<typeof flags.verbose, boolean | undefined>>;
							// @ts-expect-error -- root-local flags do not propagate
							const _rootOnly = flags.rootOnly;
						}),
				),
		);
}

function _typecheckExtensionOwnedHookFlags(
	endpointSchema: StandardSchema<string | undefined, URL>,
	tagsSchema: StandardSchema<Array<string>, Array<string>>,
) {
	defineExtension("typed-flags")
		.flags({ rootPort: { type: "number", default: 3000 } })
		.globalFlags({
			verbose: { type: "boolean", default: false },
			token: { type: "string", required: true },
			endpoint: {
				type: "string",
				schema: endpointSchema,
			},
			tags: {
				type: "string",
				multiple: true,
				schema: tagsSchema,
			},
		})
		.preRun((ctx) => {
			type _verbose = Expect<Equal<typeof ctx.flags.verbose, boolean>>;
			type _rootPort = Expect<Equal<typeof ctx.flags.rootPort, number | undefined>>;
			// Hooks run before validation, so a required flag may still be absent.
			type _token = Expect<Equal<typeof ctx.flags.token, string | undefined>>;
			// Schema flags reflect the raw syntax token, not the schema output.
			type _endpoint = Expect<Equal<typeof ctx.flags.endpoint, string | undefined>>;
			type _tags = Expect<Equal<typeof ctx.flags.tags, Array<string> | undefined>>;
			// @ts-expect-error A flag the Extension neither owns nor reaches through a Context is untyped.
			const _commandFlag = ctx.flags.commandFlag;
		});
}

// infers defineFlag() values attached to an Extension
function _typecheckDefinedExtensionFlags() {
	const trace = defineFlag({ type: "boolean", default: false });
	defineExtension("defined-flags")
		.globalFlags({ trace })
		.preRun((ctx) => {
			type _trace = Expect<Equal<typeof ctx.flags.trace, boolean>>;
		});
}

function _typecheckNestedDeclarationChildrenDoNotOwnRecursiveExtensionFlags() {
	const trace = defineExtension("nested-trace").globalFlags({
		trace: { type: "boolean" },
	});
	const deep = defineCommand("deep");
	const app = defineCommand("app")
		.extend(trace)
		.add(
			defineCommand("x")
				.add(deep)
				.action(() => {}),
		);
	void run(app, ["x", "deep"], { flags: { trace: true } });
}

// Global Extension flags reach every routed input, but not a standalone child's inferred action.
function _typecheckRecursiveExtensionFlags() {
	const logging = defineExtension("logging")
		.globalFlags({ trace: { type: "boolean", default: false } })
		.flags({ root: { type: "string" } });
	const app = defineCommand("x")
		.extend(logging)
		.add(
			defineCommand("group").add(
				defineCommand("leaf").action(({ flags }) => {
					// @ts-expect-error -- a standalone definition cannot assume a host Extension
					const _trace = flags.trace;
					// @ts-expect-error -- a root-only flag does not reach children
					const _root = flags.root;
				}),
			),
		);
	void run(app, ["group", "leaf"], { flags: { trace: true } });
	// @ts-expect-error -- the global flag retains its type on the nested input
	void run(app, ["group", "leaf"], { flags: { trace: "yes" } });
}
