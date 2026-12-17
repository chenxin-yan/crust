import type { Equal, Expect } from "../../tests/helpers.ts";
import { defineContext } from "../api/context.ts";
import { defineExtension } from "../api/extension.ts";
import type { NoKeys } from "../types.ts";
import { Crust, defineCommand } from "./crust.ts";
import type { CommandDefinitionBuilder } from "./crust.ts";
import { execute } from "./execute-invocation.ts";
import { snapshot } from "./invocation.ts";
import type { CommandNode } from "./node.ts";
import { run } from "./run-invocation.ts";

// Compile-time regression checks; intentionally never invoked.
// infers pulled Context values while preserving fluent action types
function _typecheckInfersPulledContextValuesWhilePreservingFluentActionTypes() {
	const auth = defineContext("auth").setup(() => ({ user: "yan" }));
	const region = defineContext("region").setup(() => "us-east-1");
	const definition = defineCommand("deploy", (command) =>
		command
			.use(auth)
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
			}),
	);

	new Crust("cli").provide(auth()).add(definition);
}

// a recipe with a required arg that nests a flagged child must still satisfy the erased recipe bound
// (a partially-`any` Crust bound falls back to structural checks and rejects the args tuple)
function _typecheckNestedFlaggedDefinitionAfterArgsSatisfiesErasedBuilder() {
	defineCommand("parent", (command) =>
		command
			.args({ name: "source", type: "string", required: true })
			.add(
				defineCommand("child", (child) =>
					child.flags({ mode: { type: "string" } }).action(() => {}),
				),
			)
			.action(({ args }) => {
				type _Source = Expect<Equal<typeof args.source, string>>;
			}),
	);
}

// capability constraints keep root-only operations uncallable in recipes across fluent transitions
function _typecheckRestrictsBuilderCapabilities() {
	const auth = defineContext("auth").setup(() => ({ user: "yan" }));
	const extension = defineExtension("nested");
	const app = new Crust("app");

	// @ts-expect-error -- Context demand declarations are recipe-only
	app.use(auth);
	app.command("child", (command) => command);
	app.extend(extension);

	defineCommand("configured", (command) => {
		const configured = command
			.flags({ force: { type: "boolean" } })
			.use(auth)
			.action(async ({ ctx }) => (await ctx.auth).user);

		// @ts-expect-error -- Extensions are root-only
		configured.extend(extension);
		// @ts-expect-error -- Programmatic invocation is root-only
		void run(configured, []);
		// @ts-expect-error -- CLI execution is root-only
		void execute(configured);
		// @ts-expect-error -- Snapshots are root-only
		void snapshot(configured);

		return configured;
	});
}

// both call forms require a recipe; there is no runtime check for an omitted one
function _typecheckRequiresARecipe(
	recipe: Parameters<typeof defineCommand>[2],
	maybe: Parameters<typeof defineCommand>[2] | undefined,
) {
	// @ts-expect-error -- the name-only form needs a recipe
	defineCommand("deploy");
	// @ts-expect-error -- the config form needs a recipe too
	defineCommand("deploy", { description: "Deploy" });
	defineCommand("deploy", { description: "Deploy" }, recipe);
	// @ts-expect-error -- a possibly missing recipe is rejected
	defineCommand("deploy", { description: "Deploy" }, maybe);
}

// inline `.command()` takes the same config as `defineCommand`, checked the same way
function _typecheckInlineCommandConfig() {
	const app = new Crust("cli")
		.command("list", { description: "List", aliases: ["ls"], hidden: false }, (c) =>
			c.action(() => 1),
		)
		.command("show", { sections: [{ title: "Notes", body: "Read-only." }] }, (c) => c);
	const ls = run(app, ["ls"]);
	const list = run(app, ["list"]);
	type _Alias = Expect<Equal<Awaited<typeof ls>, Awaited<typeof list>>>;
	type _Result = Expect<
		Equal<Extract<Awaited<typeof ls>, { status: "completed" }>["result"], number>
	>;

	// @ts-expect-error -- version belongs on the root constructor
	app.command("other", { version: "1.0.0" }, (c) => c);
	defineCommand("group", (c) => c.command("get", { description: "Get" }, (get) => get));
}

// an inline child's action sees the Context-owned flags it parses: its parent's, at the call site
function _typecheckInlineChildContextFlags() {
	const home = defineContext("home")
		.flags({ home: { type: "string" } })
		.setup(({ flags }) => flags.home ?? "/");
	const group = defineCommand("group", (c) =>
		c.use(home).command("child", (child) =>
			child.flags({ force: { type: "boolean" } }).action(({ flags }) => {
				type _Flags = Expect<Equal<typeof flags.home, string | undefined>>;
				type _Local = Expect<Equal<typeof flags.force, boolean | undefined>>;
			}),
		),
	);
	new Crust("app")
		.provide(home())
		.add(group)
		.command("root-child", (child) =>
			child.action(({ flags }) => {
				type _Flags = Expect<Equal<typeof flags.home, string | undefined>>;
			}),
		)
		.add(
			defineCommand("reusable", (c) =>
				c.action(({ flags }) => {
					// @ts-expect-error -- a reusable command parses only the Context flags it uses
					const _home = flags.home;
				}),
			),
		);
}

// a definition demands its children's Contexts; the command that adds it checks them
function _typecheckGroupForwardsChildDemands() {
	const config = defineContext("config").setup(() => ({ root: "." }));
	const other = defineContext("config").setup(() => 1);
	const bump = defineCommand("bump", (c) =>
		c.use(config).action(async ({ ctx }) => (await ctx.config).root),
	);
	const version = defineCommand("version", (c) => c.add(bump));
	const inline = defineCommand("version", (c) =>
		c.command("bump", (b) => b.use(config).action(() => {})),
	);
	const nested = defineCommand("release", (c) => c.add(version));

	new Crust("app").provide(config()).add(version, nested.as("ship"));
	new Crust("app").provide(config()).add(inline);
	new Crust("app").provide(config()).command("release", (c) => c.add(version));
	// a definition that provides the Context forwards nothing
	new Crust("app").add(defineCommand("own", (c) => c.provide(config()).add(bump)));

	// @ts-expect-error -- nothing provides config (FIX_MISSING_DEPENDENCY)
	new Crust("app").add(version);
	// @ts-expect-error -- forwarded through two groups (FIX_MISSING_DEPENDENCY)
	new Crust("app").add(nested);
	// @ts-expect-error -- inline children forward too (FIX_MISSING_DEPENDENCY)
	new Crust("app").add(inline);
	// @ts-expect-error -- an inline group at the root forwards to the root (FIX_MISSING_DEPENDENCY)
	new Crust("app").command("release", (c) => c.add(version));
	// @ts-expect-error -- the forwarded demand keeps its value type (FIX_DEPENDENCY_TYPE)
	new Crust("app").provide(other()).add(version);
}

// A recipe returns the recipe builder it was given, which carries the shape and dependencies.
function _recipeResultIsTheRecipeBuilder(runtimeFields: { node: CommandNode; lineage: object }) {
	// @ts-expect-error -- a root application is no recipe builder
	defineCommand("child", () => new Crust("other"));
	const db = defineContext("db").setup(() => "db");
	// @ts-expect-error -- the runtime fields alone carry no shape or dependency evidence
	// oxlint-disable-next-line typescript/no-unsafe-class-instance-assignment -- the lookalike is the input this check rejects
	defineCommand("child", () => runtimeFields);
	// @ts-expect-error -- inline commands too
	new Crust("app").command("child", () => new Crust("other"));
	// A record holding the untouched builder's types and another builder's run-time fields, as a
	// spread would, hides the Context that builder demands.
	const disguise = (c: CommandDefinitionBuilder<NoKeys, []>) => ({
		// oxlint-disable-next-line typescript/no-misused-spread -- the test checks that a record spread from a builder is rejected.
		...c.use(db),
		_state: c._state,
		_recipeTypes: c._recipeTypes,
	});
	// @ts-expect-error -- a record is no builder
	defineCommand("child", disguise);
	// @ts-expect-error -- inline commands too
	new Crust("app").command("child", disguise);
	// @ts-expect-error -- and group commands
	new Crust("app").group("G", (g) => g.command("child", disguise));
}

// variadic .use() declares every factory, and rejects calls that contribute no types
function _typecheckVariadicUseDeclaresEveryFactory() {
	const logging = defineContext("logging").setup(() => ({ verbose: true }));
	const db = defineContext("db").setup(() => "database");
	const status = defineCommand("status", (command) =>
		command.use(db, logging).action(async ({ ctx }) => {
			await ctx.db;
		}),
	);
	new Crust("cli").provide(logging(), db()).add(status);
	// @ts-expect-error -- variadic .use() declares every factory as a dependency; "db" is not provided
	new Crust("cli").provide(logging()).add(status);

	// .use() is type-only, so calls that contribute no types are compile errors:
	const widened = [db, logging];
	defineCommand("w", (command) =>
		// @ts-expect-error -- widened spreads lose the factory tuple and would declare nothing
		command.use(...widened).action(() => {}),
	);
	defineCommand("e", (command) =>
		// @ts-expect-error -- empty .use() would be a silent no-op
		command.use().action(() => {}),
	);
}
