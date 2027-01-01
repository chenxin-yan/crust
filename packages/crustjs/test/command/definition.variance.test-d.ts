import { defineContext } from "../../src/api/context.ts";
import { defineExtension } from "../../src/api/extension.ts";
import type { ExtensionBuilder } from "../../src/api/extension.ts";
import { defineCommand } from "../../src/command/crust.ts";
import type { AnyCommandDefinition, CommandDefinition } from "../../src/command/crust.ts";
import { execute } from "../../src/command/execute-invocation.ts";
import { snapshot } from "../../src/command/invocation.ts";
import type { CommandNode } from "../../src/command/node.ts";
import { run } from "../../src/command/run-invocation.ts";
import type { CommandShape } from "../../src/command/typed-run.ts";
import { help, json, version as showVersion } from "../../src/extensions/index.ts";
import type { Equal, Expect } from "../support/helpers.ts";

// Compile-time regression checks; intentionally never invoked.
// infers pulled Context values while preserving fluent action types
function _typecheckInfersPulledContextValuesWhilePreservingFluentActionTypes() {
	const auth = defineContext("auth").setup(() => ({ user: "yan" }));
	const region = defineContext("region").setup(() => "us-east-1");
	const definition = defineCommand("deploy")
		.use(auth, region)
		.args({ name: "target", type: "string", required: true })
		.flags({ force: { type: "boolean", required: true } })
		.provide(region())
		.action(async ({ args, flags, ctx }) => {
			const identity = await ctx.auth;
			const location = await ctx.region;
			type _Target = Expect<Equal<typeof args.target, string>>;
			type _Force = Expect<Equal<typeof flags.force, boolean>>;
			type _Auth = Expect<Equal<typeof identity, { user: string }>>;
			type _Region = Expect<Equal<typeof location, string>>;
		});

	defineCommand("cli").provide(auth()).add(definition);
}

// A required argument and nested flags still satisfy the erased definition bound.
function _typecheckNestedFlaggedDefinitionAfterArgsSatisfiesErasedBuilder() {
	const parent: AnyCommandDefinition = defineCommand("parent")
		.args({ name: "source", type: "string", required: true })
		.add(
			defineCommand("child")
				.flags({ mode: { type: "string" } })
				.action(() => {}),
		)
		.action(({ args }) => {
			type _Source = Expect<Equal<typeof args.source, string>>;
		});
	defineCommand("root").add(parent);
}

// Entry points require a complete command. Assembly can still supply a dependency later.
function _typecheckCommandBoundaries() {
	const auth = defineContext("auth").setup(() => ({ user: "yan" }));
	const configured = defineCommand("configured")
		.flags({ force: { type: "boolean" } })
		.use(auth)
		.action(async ({ ctx }) => (await ctx.auth).user)
		.extend(defineExtension("nested"));
	// @ts-expect-error -- auth is not supplied
	void run(configured, []);
	// @ts-expect-error -- auth is not supplied
	void execute(configured);
	// @ts-expect-error -- snapshots must be complete without invocation overrides
	void snapshot(configured);
	const complete = configured.provide(auth());
	void run(complete, []);
	void execute(complete);
	void snapshot(complete);
	const supplied = defineCommand("root").provide(auth());
	supplied
		.action(({ ctx }) => {
			// @ts-expect-error -- provision alone grants no reads
			const _missing = ctx.auth;
		})
		.use(auth);
	void run(supplied.add(configured), ["configured"]);
}

function _typecheckFixedScope(scope: "root" | "subtree", enabled: boolean) {
	const local = defineExtension("format");
	const subtree = defineExtension("format", { scope: "subtree" });
	const root = defineExtension("format", { scope: "root" });
	type _same = Expect<Equal<typeof local, typeof subtree>>;
	// @ts-expect-error -- attaching at the root is not an explicit scope declaration
	defineCommand("cli").extend(local.renderer(() => undefined));
	// @ts-expect-error -- chaining cannot promote a subtree Extension
	subtree.setup(() => {}).renderer(() => undefined);
	// @ts-expect-error -- a factory receives the same subtree scope
	local.factory((base) => base.renderer(() => undefined));
	// @ts-expect-error -- returning a different handle cannot change scope
	root.factory(() => local);
	// @ts-expect-error -- a conditional return cannot introduce a root-only branch
	local.factory((base) => (enabled ? root : base));
	const widened: ExtensionBuilder = local;
	// @ts-expect-error -- widening cannot enable a scope change
	widened.factory(() => root);
	// @ts-expect-error -- a widened scope does not guarantee root placement
	widened.renderer(() => undefined);
	// @ts-expect-error -- narrow scope before declaring the Extension
	defineExtension("dynamic", { scope });
	const output = root.factory((base, active: boolean) =>
		active ? base.renderer(() => undefined) : base,
	);
	// @ts-expect-error -- both branches are root-only, even without a selector
	defineCommand("app").add(defineCommand("child").extend(output(false)));
}

function _typecheckRootOnlyPlacement(scope: "root" | "subtree", enabled: boolean) {
	const root = defineCommand("cli");
	const policy = defineExtension("policy").preRun(() => {});
	const shell = defineExtension("shell", { scope: "root" }).factory((e) => e.setup(() => {}));
	const feature = defineCommand("feature").extend(policy);
	const standalone = feature
		.extend(shell())
		.extend(defineExtension("extra").add(defineCommand("list")))
		.action(() => 1)
		.as("standalone");
	void execute(standalone);
	root.add(feature);
	// @ts-expect-error -- the copy with a root-only Extension cannot be a child
	root.add(feature, standalone);
	// @ts-expect-error -- a group also contributes children
	root.group("Tools", (g) => g.add(standalone));
	// @ts-expect-error -- an Extension's commands are children even when it attaches to the root
	defineExtension("tools", { scope: "root" }).add(standalone);

	const output = defineExtension("output", { scope: "root" }).factory((e) =>
		e.renderer(() => undefined).postRun(() => {}),
	);
	const lazy = feature.defer((c) => c.extend(output())).as("lazy");
	void run(lazy, []);
	// @ts-expect-error -- the factory preserves root scope, even inside a deferred body
	root.add(lazy);
	// @ts-expect-error -- built-in handles retain the same placement evidence
	root.add(feature.extend(help()));
	// @ts-expect-error -- an explicit version removes the metadata requirement, not root scope
	root.add(feature.extend(showVersion("1")));
	// @ts-expect-error -- json selects a Renderer
	root.add(feature.extend(json()));

	const dynamic =
		scope === "root" ? defineExtension("dynamic", { scope }) : defineExtension("dynamic");
	root.add(feature.extend(dynamic));
	const fixed = feature.extend(...(enabled ? [dynamic] : []), shell());
	// @ts-expect-error -- a fixed registration after an open spread is still guaranteed
	root.add(fixed);
	root.add(feature.extend(...(enabled ? [shell()] : [])));
	const erased: AnyCommandDefinition = standalone;
	root.add(erased);
}

function _typecheckTerminalDeferredBody() {
	const child = defineCommand("child");
	const deferred = child.defer((c) => c.action(() => 1));
	// @ts-expect-error -- a deferred declaration is terminal
	deferred.flags({ force: { type: "boolean" } });
	// @ts-expect-error -- a deferred body cannot be deferred again
	deferred.defer(() => child);
	// @ts-expect-error -- declaration work is synchronous
	child.defer(async (c) => c);
	// @ts-expect-error -- callbacks are not metadata
	defineCommand("deploy", () => child);
	// @ts-expect-error -- no declaration callback overload
	defineCommand("deploy", { description: "Deploy" }, () => child);
	void run(deferred, []);
	void run(defineCommand("root").add(deferred.as("other")), ["other"]);
}

function _typecheckInlineCommandConfig() {
	const app = defineCommand("cli")
		.add(
			defineCommand("list", { description: "List", aliases: ["ls"], hidden: false }).action(
				() => 1,
			),
		)
		.add(defineCommand("show", { sections: [{ title: "Notes", body: "Read-only." }] }));
	const ls = run(app, ["ls"]);
	const list = run(app, ["list"]);
	type _Alias = Expect<Equal<Awaited<typeof ls>, Awaited<typeof list>>>;
	type _Result = Expect<
		Equal<Extract<Awaited<typeof ls>, { status: "completed" }>["result"], number>
	>;

	// Version belongs to the standalone definition and is valid on an attached child too.
	app.add(defineCommand("other", { version: "1.0.0" }));
	defineCommand("group").add(defineCommand("get", { description: "Get" }));
}

// A child action sees the flags of its own Context reads, not its parent’s.
function _typecheckInlineChildContextFlags() {
	const home = defineContext("home")
		.flags({ home: { type: "string" } })
		.setup(({ flags }) => flags.home ?? "/");
	const group = defineCommand("group")
		.use(home)
		.add(
			defineCommand("child")
				.use(home)
				.flags({ force: { type: "boolean" } })
				.action(({ flags }) => {
					type _Flags = Expect<Equal<typeof flags.home, string | undefined>>;
					type _Local = Expect<Equal<typeof flags.force, boolean | undefined>>;
				}),
		);
	defineCommand("app")
		.provide(home())
		.add(group)
		.add(
			defineCommand("root-child").action(({ flags }) => {
				// @ts-expect-error -- supplying home at the root does not declare a child read
				const _home = flags.home;
			}),
		)
		.add(
			defineCommand("reusable").action(({ flags }) => {
				// @ts-expect-error -- a reusable command parses only the Context flags it uses
				const _home = flags.home;
			}),
		);
}

// Child demands are checked when the completed tree is consumed.
function _typecheckGroupForwardsChildDemands() {
	const config = defineContext("config").setup(() => ({ root: "." }));
	const other = defineContext("config").setup(() => 1);
	const bump = defineCommand("bump")
		.use(config)
		.action(async ({ ctx }) => (await ctx.config).root);
	const version = defineCommand("version").add(bump);
	const inline = defineCommand("version").add(
		defineCommand("bump")
			.use(config)
			.action(() => {}),
	);
	const nested = defineCommand("release").add(version);

	void run(defineCommand("app").provide(config()).add(version, nested.as("ship")), []);
	void run(defineCommand("app").provide(config()).add(inline), []);
	void run(defineCommand("app").provide(config()).add(defineCommand("release").add(version)), []);
	// a definition that provides the Context forwards nothing
	void run(defineCommand("app").add(defineCommand("own").provide(config()).add(bump)), []);

	// @ts-expect-error -- nothing provides config (FIX_MISSING_DEPENDENCY)
	void run(defineCommand("app").add(version), []);
	// @ts-expect-error -- forwarded through two groups (FIX_MISSING_DEPENDENCY)
	void run(defineCommand("app").add(nested), []);
	// @ts-expect-error -- inline children forward too (FIX_MISSING_DEPENDENCY)
	void run(defineCommand("app").add(inline), []);
	// @ts-expect-error -- an inline group at the root forwards to the root (FIX_MISSING_DEPENDENCY)
	void run(defineCommand("app").add(defineCommand("release").add(version)), []);
	// @ts-expect-error -- the forwarded demand keeps its value type (FIX_DEPENDENCY_TYPE)
	defineCommand("app").provide(other()).add(version);
}

function _typecheckBatchDemands(
	choose: boolean,
	erased: ReadonlyArray<AnyCommandDefinition>,
	optional: CommandDefinition<"optional", [], CommandShape<[], {}>, { db?: string }>,
) {
	const db = defineContext("db").setup(() => "db");
	const count = defineContext("db").setup(() => 1);
	const log = defineContext("log").setup(() => true);
	const read = defineCommand("read").use(db);
	const plain = defineCommand("plain");
	const write = defineCommand("write").use(log);
	const root = defineCommand("app").provide(log());
	const maybe = choose ? plain : read;
	const batch = root.add(write, maybe);
	// @ts-expect-error -- log covers write, but the read branch still needs db
	void run(batch, []);
	void run(batch.provide(db()), []);
	void run(root.provide(db()).add(write, maybe), []);
	// @ts-expect-error -- the empty branch must not hide an incompatible value
	root.provide(count()).add(write, maybe);
	// @ts-expect-error -- a known suffix after an erased spread still needs db
	void run(root.add(...erased, read), []);
	const providers = [count()];
	// @ts-expect-error -- the open provider map cannot satisfy even an optional string field
	root.provide(...providers).add(plain, optional);

	const stringify = defineContext("toString").setup(() => (): string => "text");
	const numeric = defineContext("toString").setup(() => 1);
	const print = defineCommand("print").use(stringify);
	// @ts-expect-error -- log's inherited toString cannot stand in for the numeric Context
	defineCommand("app").provide(log(), numeric()).add(plain, print);
	void run(defineCommand("app").provide(log(), stringify()).add(plain, print), []);

	const loose = defineContext("db").setup((): any => 1);
	const group = root.use(loose).add(read, defineCommand("count").use(count));
	// @ts-expect-error -- the earlier untyped read must not hide the batch's incompatible db types
	group.provide(db());

	const flag = defineContext("db").setup(() => true);
	const fail = defineContext("db").setup((): never => {
		throw new Error();
	});
	// @ts-expect-error -- never fits each read, but the combined requirements reduce to never
	void run(root.provide(fail()).add(read, defineCommand("check").use(flag)), []);
}

function _typecheckBatchAfterUntypedRead() {
	const loose = defineContext("db").setup((): { value: any } => ({ value: 1 }));
	const text = defineContext("db").setup(() => ({ value: "" }));
	const numeric = defineContext("db").setup(() => ({ value: 1 }));
	const app = defineCommand("app")
		.use(loose)
		.add(defineCommand("read").use(text), defineCommand("plain"));
	// @ts-expect-error -- the batch still requires a string even though the earlier read accepts either
	app.provide(numeric());

	const callback = defineContext("db").setup((): (() => any) => () => 1);
	const getText = defineContext("db").setup(() => () => "");
	const getNumber = defineContext("db").setup(() => () => 1);
	const group = defineCommand("group")
		.use(callback)
		.add(defineCommand("text").use(getText), defineCommand("number").use(getNumber));
	// @ts-expect-error -- the two return types are both required, not just the first one
	group.provide(getText());
}

// Runtime lookalikes and spreads cannot forge a deferred declaration.
function _deferredResultMustBeABuilder(runtimeFields: { node: CommandNode; lineage: object }) {
	const db = defineContext("db").setup(() => "db");
	const child = defineCommand("child");
	// @ts-expect-error -- runtime fields alone carry no shape or dependency evidence
	// oxlint-disable-next-line typescript/no-unsafe-class-instance-assignment -- the lookalike is the input this check rejects
	child.defer(() => runtimeFields);
	const disguise = (c: typeof child) => ({
		// oxlint-disable-next-line typescript/no-misused-spread -- the test checks that a record spread from a builder is rejected.
		...c.use(db),
		_state: c._state,
		_types: c._types,
	});
	// @ts-expect-error -- a record is no builder
	child.defer(disguise);
	// @ts-expect-error -- a structural copy cannot hide the db demand
	void run(defineCommand("app").add(disguise(child)), []);
	const grouped = defineCommand("app").group("G", (g) => g.add(disguise(child)));
	// @ts-expect-error -- a group cannot hide it either
	void run(grouped, []);
}

// variadic .use() declares every factory, and rejects calls that contribute no types
function _typecheckVariadicUseDeclaresEveryFactory() {
	const logging = defineContext("logging").setup(() => ({ verbose: true }));
	const db = defineContext("db").setup(() => "database");
	const status = defineCommand("status")
		.use(db, logging)
		.action(async ({ ctx }) => {
			await ctx.db;
		});
	void run(defineCommand("cli").provide(logging(), db()).add(status), []);
	// @ts-expect-error -- variadic .use() declares every factory as a dependency; "db" is not provided
	void run(defineCommand("cli").provide(logging()).add(status), []);

	const widened = [db, logging];
	defineCommand("w")
		// @ts-expect-error -- widened spreads lose the factory tuple
		.use(...widened)
		.action(() => {});
	defineCommand("e")
		// @ts-expect-error -- empty .use() would be a silent no-op
		.use()
		.action(() => {});
}
