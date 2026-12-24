import { defineContext } from "../../src/api/context.ts";
import type { ContextInstance } from "../../src/api/context.ts";
import { defineExtension } from "../../src/api/extension.ts";
import type { Extension } from "../../src/api/extension.ts";
import { defineCommand } from "../../src/command/crust.ts";
import type { AnyCrust, CommandDefinition } from "../../src/command/crust.ts";
import { execute } from "../../src/command/execute-invocation.ts";
import { snapshot as snapshotApp } from "../../src/command/invocation.ts";
import { run } from "../../src/command/run-invocation.ts";
import type { CommandShape } from "../../src/command/typed-run.ts";
import type { RunOutcome } from "../../src/index.ts";
import type { Equal, Expect } from "../support/helpers.ts";

// A command whose type is not statically known may be an async generator action.
type OpenEvents = ReadonlyArray<unknown> | undefined;

const id = "boundary";

function _extensionBoundary(broad: Extension) {
	const empty = defineExtension(id);
	const nested = defineCommand("app").extend(
		defineExtension(id).build(({ snapshot }) => {
			const _name: string = snapshot.meta.name;
			return [];
		}),
		defineExtension("second"),
	);
	void run(nested, []);
	const contributed = defineCommand("app").extend(
		defineExtension(id)
			.provide(defineContext("logger").setup(() => "logger")())
			.globalFlags({ trace: { type: "boolean" } })
			.add(defineCommand("child").action(() => 42))
			.preRun(({ flags }) => {
				const _trace: boolean | undefined = flags.trace;
			}),
	);
	const result = run(contributed, ["child"], { flags: { trace: true } });
	type _Result = Expect<Equal<typeof result, Promise<RunOutcome<number>>>>;
	const list = [empty];
	defineCommand("app").extend(...list);
	defineCommand("app").extend(broad);
	const choice = Math.random()
		? empty
		: defineExtension(id).globalFlags({ trace: { type: "boolean" } });
	defineCommand("app").extend(choice);
	function _generic<E extends Extension>(extension: E) {
		// @ts-expect-error Unresolved generic contributions cannot use the trusted path.
		defineCommand("app").extend(extension);
	}
	defineCommand("app").extend();
}

function _privateCommandProof() {
	const child = defineCommand("child")
		.flags({ token: { type: "string" } })
		.action(() => 42);
	// A copy used as an attachment carries the original declaration data.
	const copy = Object.assign({}, child);
	const app = defineCommand("app").add(copy);
	const outcome = run(app, ["child"], { flags: { token: "value" } });
	type _result = Expect<Equal<typeof outcome, Promise<RunOutcome<number>>>>;
	const db = defineContext("db").setup(() => 1);
	const demanding = defineCommand("demand").use(db);
	// @ts-expect-error Copying a command cannot sidestep the provider check.
	void run(defineCommand("app").add(Object.assign({}, demanding)), []);
}

function _holderErasure() {
	const db = defineContext("db").setup(() => 1);
	const command = defineCommand("demand").use(db);
	// @ts-expect-error A typed holder cannot erase privately retained demands.
	const _erasedCommand: CommandDefinition<"demand", readonly [], CommandShape<[], {}>> = command;
	const extension = defineExtension(id).use(db);
	// @ts-expect-error An empty Extension holder cannot erase demands.
	const _erasedExtension: Extension<{}, [], {}, []> = extension;
	const instance = defineContext("owned")
		.flags({ token: { type: "string" } })
		.setup(() => 1)();
	// @ts-expect-error An empty Context holder cannot erase owned flag state.
	const _erasedContext: ContextInstance<"owned", number, {}, {}> = instance;
	const app = defineCommand("app").flags({ token: { type: "string", required: true } });
	const fresh = defineCommand("app");
	// @ts-expect-error Fresh-root defaults cannot be a holder for a nonempty root.
	const _erasedRoot: typeof fresh = app;
}

function _completedHolder() {
	const db = defineContext("db").setup(() => "value");
	const root = defineCommand("app").provide(db());
	const fresh = defineCommand("app");
	// @ts-expect-error A root holder cannot erase provided Context expectations.
	const _empty: typeof fresh = root;
	const broad: AnyCrust = root;
	// @ts-expect-error Completed-application holders cannot regenerate empty-root proof.
	const _regained: typeof fresh = broad;
	// @ts-expect-error Completed holders are not an authoring escape hatch.
	broad.provide(db());
	void execute(broad);
	void snapshotApp(broad);
	void run(broad, [], {});
	void run(broad, []);
	function identity<B extends AnyCrust>(builder: B): B {
		return builder;
	}
	identity(root)
		.use(db)
		.action(async ({ ctx }) => {
			const _value: string = await ctx.db;
		});
}

function _spreadExtensionsOpenResults() {
	const name: string = "child";
	const commands = [defineCommand(name).action(() => "replacement")];
	const app = defineCommand("app")
		.flags({ root: { type: "number" } })
		.add(defineCommand("child").action(() => 42))
		.extend(defineExtension(id).add(...commands));
	void run(app, ["child"]);
	void run(app, [], { flags: { root: 1 } });
	const replacements = [
		defineExtension(id).add(defineCommand("child").action(() => "replacement")),
	];
	const dynamic = defineCommand("app")
		.add(defineCommand("child").action(() => 42))
		.add(defineCommand("sibling").action(() => true))
		.extend(...replacements);
	// A spread Extension list is only known at runtime, but it cannot replace app commands.
	const result = run(dynamic, ["child"]);
	type _result = Expect<Equal<typeof result, Promise<RunOutcome<number>>>>;
	const sibling = run(dynamic, ["sibling"]);
	type _sibling = Expect<Equal<typeof sibling, Promise<RunOutcome<boolean>>>>;
	const other = run(dynamic, ["other"]);
	type _other = Expect<Equal<typeof other, Promise<RunOutcome<unknown, OpenEvents>>>>;
}

function _definitionHolderProof() {
	const child = defineCommand("child");
	const erase = (b: typeof child): typeof child => b;
	// @ts-expect-error A default holder cannot erase local flags.
	erase(child.flags({ token: { type: "number" } }));
}

function _openInlineOwnedFlags() {
	const name: string = "token";
	const owner = defineContext("owner")
		.flags({ [name]: { type: "string" } })
		.setup(() => 1);
	const app = defineCommand("app").provide(owner());
	app.add(
		defineCommand("child")
			.use(owner)
			.flags({ token: { type: "number" } }),
	);
	app.add(defineCommand("child").flags({ safe: { type: "number" } }));
}

function _demandValues() {
	const text = defineContext("db").setup(() => "db");
	const number = defineContext("db").setup(() => 42);
	const command = defineCommand("child")
		.use(text)
		.action(async ({ ctx }) => (await ctx.db).toUpperCase());
	const extension = defineExtension(id).use(text);
	const app = defineCommand("app").provide(number());
	// @ts-expect-error A name does not prove the command's demanded value type.
	app.add(command);
	// @ts-expect-error Extension demands retain their value contracts.
	app.extend(extension);
	// @ts-expect-error Inline demands also compare provider values.
	app.add(defineCommand("child").use(text));
	defineCommand("app").provide(text()).add(command);
	// @ts-expect-error -- missing provider "db"
	void run(defineCommand("app").add(command), []);
}

function _descendantExtensionDemand() {
	const text = defineContext("db").setup(() => "db");
	const number = defineContext("db").setup(() => 42);
	const child = defineCommand("child").provide(number());
	const extension = defineExtension(id)
		.use(text)
		.preRun(async ({ ctx }) => {
			(await ctx.db).toUpperCase();
		});
	// @ts-expect-error Existing descendant shadowing must satisfy application-wide hook demands.
	defineCommand("app").provide(text()).add(child).extend(extension);
	// @ts-expect-error Future descendants must satisfy retained hook demands.
	defineCommand("app").provide(text()).extend(extension).add(child);

	const compatible = defineCommand("child").provide(text());
	defineCommand("app").provide(text()).extend(extension).add(compatible);
	defineCommand("app").provide(text()).add(compatible).extend(extension);
	defineCommand("app").provide(text()).add(child); // Replacement without an applicable hook demand is allowed.
}

function _dynamicDemandValues() {
	const text = defineContext("db").setup(() => "db");
	const extension = defineExtension(id).use(text);
	const unknownProvider = defineContext("db").setup((): unknown => 42);
	const unknownChild = defineCommand("child").provide(unknownProvider());
	defineCommand("app")
		.provide(text())
		.extend(extension)
		// @ts-expect-error Unknown shadowing cannot establish a string demand.
		.add(unknownChild);
	const dynamicName: string = "db";
	const homogeneous = defineContext(dynamicName).setup(() => "compatible");
	const providers = [homogeneous()];
	defineCommand("app")
		.provide(...providers)
		.extend(extension);
	const unknowns = [defineContext(dynamicName).setup((): unknown => 42)()];
	// A fully open unknown-valued provider collection has no provable mismatch.
	defineCommand("app")
		.provide(...unknowns)
		.extend(extension);
	defineCommand("app")
		.provide(text())
		.extend(extension)
		// @ts-expect-error A later checked replacement must preserve previously declared hook demands.
		.provide(unknownProvider());
	defineCommand("app")
		.provide(text())
		.extend(extension)
		// @ts-expect-error -- an inline shadow must satisfy the hook too
		.add(defineCommand("child").provide(unknownProvider()));
}

function _contributedDemandValues() {
	const text = defineContext("db").setup(() => "db");
	const number = defineContext("db").setup(() => 42);
	const demand = defineExtension(id).use(text);
	const child = defineCommand("child").provide(number());
	const contribute = defineExtension("commands").add(child);
	// @ts-expect-error Contributed children also run applicable hooks.
	defineCommand("app").provide(text()).extend(demand).extend(contribute);
	// @ts-expect-error Existing contributed children cannot invalidate new hooks.
	defineCommand("app").provide(text()).extend(contribute).extend(demand);
	defineCommand("app")
		.provide(text())
		.extend(demand)
		// The explicit provider still satisfies the hook despite a lower-priority default.
		.extend(defineExtension("provider").provide(number()));
	// @ts-expect-error An open holder cannot erase a concrete provider shape.
	const broad: CommandDefinition = child;
	// A broad child holder has no statically known descendant value mismatch.
	defineCommand("app").provide(text()).extend(demand).add(broad);
	const dependent = defineContext("dependent")
		.use(text)
		.setup(() => true);
	// @ts-expect-error Checked Context dependency names do not establish promised values.
	defineCommand("app").provide(number()).provide(dependent());
}

function _onlyHookDemandsAreApplicationWide() {
	const text = defineContext("db").setup(() => "db");
	const unrelated = defineCommand("other").provide(defineContext("db").setup(() => 42)());
	const command = defineCommand("consumer").use(text);
	const extension = defineExtension(id).add(command);
	defineCommand("app").provide(text()).extend(extension).add(unrelated);
	defineCommand("app").provide(text()).add(unrelated).extend(extension);
}

function _hookDemandProofCannotBeErased() {
	const text = defineContext("db").setup(() => "db");
	const extension = defineExtension(id).use(text);
	// @ts-expect-error Keeping aggregate demands cannot erase separately retained hook demands.
	const _erased: Extension<{ db: string }, [], {}, [], never, {}> = extension;
	const root = defineCommand("app").provide(text()).extend(extension);
	const empty = defineCommand("app").provide(text());
	// @ts-expect-error Application holders cannot erase retained hook obligations.
	const _holder: typeof empty = root;
}

function _commandLocalDemandValues() {
	const text = defineContext("db").setup(() => "db");
	const number = defineContext("db").setup(() => 42);
	// @ts-expect-error Local checked providers cannot invalidate an existing demand.
	defineCommand("child").use(text).provide(number());
	// @ts-expect-error Demands also compare previously provided local values.
	defineCommand("child").provide(number()).use(text);
}

// An Extension command never replaces an app command (preparation throws `DEFINITION`).
function _dynamicExtensionCommandsKeepAppResults(condition: boolean) {
	const name: string = "child";
	const open = defineExtension(id).add(defineCommand(name).action(() => "dynamic"));
	const root = defineCommand("app").add(defineCommand("child").action(() => 42));
	const extended = root.extend(open);
	const result = run(extended, ["child"]);
	type _result = Expect<Equal<typeof result, Promise<RunOutcome<number>>>>;
	const other = run(extended, ["other"]);
	type _other = Expect<Equal<typeof other, Promise<RunOutcome<unknown, OpenEvents>>>>;
	const literal = defineExtension(id).add(defineCommand("lit").action(() => 1n));
	const chosen = run(root.extend(condition ? open : literal), ["child"]);
	type _chosen = Expect<Equal<typeof chosen, Promise<RunOutcome<number>>>>;
	const later = run(extended.add(defineCommand("later").action(() => true)), ["later"]);
	type _later = Expect<Equal<typeof later, Promise<RunOutcome<boolean>>>>;
	const global = defineExtension(id)
		.globalFlags({ trace: { type: "boolean" } })
		.add(defineCommand(name));
	const inherited = run(root.extend(global), ["child"], { flags: { trace: true } });
	type _inherited = Expect<Equal<typeof inherited, Promise<RunOutcome<number>>>>;
}

function _spreadExtensionsOpenAliasResults() {
	const old = defineCommand("old", { aliases: ["shared"] }).action(() => 42);
	const incoming = defineCommand("incoming", { aliases: ["shared", "old"] }).action(() => "new");
	// Unchecked spread collisions with app commands throw `DEFINITION` at preparation.
	const aliases = [defineExtension(id).add(incoming)];
	const app = defineCommand("app")
		.add(old)
		.extend(...aliases);
	void run(app, ["shared"]);
	void run(app, ["old"]);
	const shared = run(app, ["shared"], {});
	type _shared = Expect<Equal<typeof shared, Promise<RunOutcome<number>>>>;
}

function _providersAfterPendingCommands() {
	const owner = defineContext("owner")
		.flags({ token: { type: "string" } })
		.setup(() => 1);
	const child = defineCommand("child").flags({ token: { type: "boolean" } });
	const ext = defineExtension(id).add(child);
	// Contributed commands parse only the Context flags they use, in either attachment order.
	defineCommand("app").extend(ext).provide(owner());
	defineCommand("app").provide(owner()).extend(ext);
	const nested = defineExtension(id).add(defineCommand("parent").add(child));
	defineCommand("app").extend(nested).provide(owner());
	defineCommand("app").add(child).provide(owner());
}

function _conditionalDescendantDemand(condition: boolean) {
	const text = defineContext("db").setup(() => "db");
	const number = defineContext("db").setup(() => 42);
	const other = defineContext("other").setup(() => true);
	const demand = defineExtension(id).use(text);
	const child = defineCommand("child").defer((c) => (condition ? c.provide(number()) : c));
	const root = defineCommand("app").provide(text());
	// @ts-expect-error An absent branch cannot hide an incompatible descendant provider.
	root.add(child).extend(demand);
	// @ts-expect-error Retained demands apply to every conditional declaration branch.
	root.extend(demand).add(child);

	root
		.extend(demand)
		// @ts-expect-error Inline declarations retain every provider branch.
		.add(defineCommand("child").defer((c) => (condition ? c.provide(number()) : c)));

	root
		.add(defineCommand("child").defer((c) => (condition ? c.provide(number()) : c)))
		// @ts-expect-error Later hooks check existing conditional inline declarations.
		.extend(demand);

	const contribution = defineExtension("conditional").add(child);
	// @ts-expect-error Contributed conditional declarations must satisfy existing hooks.
	root.extend(demand).extend(contribution);
	// @ts-expect-error Later hooks must check contributed conditional declarations.
	root.extend(contribution).extend(demand);

	const leaf = defineCommand("leaf").provide(number());
	const nested = defineCommand("nested").defer((c) => (condition ? c.add(leaf) : c));
	// @ts-expect-error An absent child branch cannot hide a nested incompatible provider.
	root.add(nested).extend(demand);
	// @ts-expect-error Nested conditional children preserve retained demands.
	root.extend(demand).add(nested);

	const mixed = defineCommand("mixed").defer((c) =>
		condition ? c.provide(number()) : c.provide(other()),
	);
	// @ts-expect-error Disjoint provider names do not imply an empty provider record.
	root.extend(demand).add(mixed);
	const unknown = defineContext("db").setup((): unknown => 42);
	const uncertain = defineCommand("uncertain").defer((c) => (condition ? c.provide(unknown()) : c));
	// @ts-expect-error Unknown outputs remain unproven even beside an empty branch.
	root.add(uncertain).extend(demand);

	const compatible = defineCommand("compatible").defer((c) => (condition ? c.provide(text()) : c));
	root.extend(demand).add(compatible);
	root.add(compatible).extend(demand);
	root
		.extend(demand)
		.add(defineCommand("inline").defer((c) => (condition ? c.provide(text()) : c)));
	const compatibleContribution = defineExtension("compatible").add(compatible);
	root.extend(demand).extend(compatibleContribution);
	root.extend(compatibleContribution).extend(demand);
	root.add(child); // No applicable hook demand: conditional replacement remains allowed.
	const sibling = defineCommand("sibling").defer((c) => (condition ? c.provide(other()) : c));
	root.extend(demand).add(sibling);
	root.add(sibling).extend(demand);
}

function _conditionalProviderAndChildHolders(
	child: CommandDefinition<
		"child",
		readonly [],
		CommandShape<[], {}, {}, void, { db: number } | {}>
	>,
	nested: CommandDefinition<
		"nested",
		readonly [],
		CommandShape<[], {}, { leaf: CommandShape<[], {}, {}, void, { db: number }> } | {}, void, {}>
	>,
	compatible: CommandDefinition<
		"compatible",
		readonly [],
		CommandShape<[], {}, {}, void, { db: string } | {}>
	>,
) {
	const text = defineContext("db").setup(() => "db");
	const demand = defineExtension(id).use(text);
	const root = defineCommand("app").provide(text());
	// @ts-expect-error A supported provider-record holder cannot erase an incompatible branch.
	root.extend(demand).add(child);
	// @ts-expect-error Later hooks inspect each provider-record alternative too.
	root.add(child).extend(demand);
	// @ts-expect-error A conditional child-record holder cannot hide its nested provider.
	root.extend(demand).add(nested);
	// @ts-expect-error Later hooks inspect each child-record alternative too.
	root.add(nested).extend(demand);
	root.extend(demand).add(compatible);
	root.add(compatible).extend(demand);
	root.add(child);
}

function _runtimeOnlyNamesKeepExtensionResults(name: string) {
	const literal = defineExtension("literal").add(
		defineCommand("child", { aliases: ["c"] }).action(() => 1),
	);
	const open = defineExtension("open").add(defineCommand(name).action(() => "s"));
	const app = defineCommand("app").extend(literal).extend(open);
	const alias = run(app, ["c"]);
	type _alias = Expect<Equal<typeof alias, Promise<RunOutcome<number>>>>;
	const later = run(defineCommand("app").extend(open).extend(literal), ["child"]);
	type _later = Expect<Equal<typeof later, Promise<RunOutcome<number>>>>;
	const dynamic = run(app, [name]);
	type _dynamic = Expect<Equal<typeof dynamic, Promise<RunOutcome<unknown, OpenEvents>>>>;
}
