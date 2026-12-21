import type { StandardSchema } from "@crustjs/utils/schema";

import type { Equal, Expect } from "../../tests/helpers.ts";
import { defineExtension } from "../api/extension.ts";
import type { AnyExtension, Extension } from "../api/extension.ts";
import { Crust, defineCommand } from "./crust.ts";
import type { CommandDefinitionData } from "./crust.ts";
import { run, at } from "./run-invocation.ts";
import type { CommandPath, CommandShapeAt, RunInput, RunOutcome } from "./typed-run.ts";

interface NamedJsonPayload {
	name: string;
	nested: { enabled: boolean };
}
interface NonJsonPayload {
	createdAt: Date;
}

// "root" plus 14 "next" segments — a path exactly at the depth-15 cap.
type FifteenDeep = readonly [
	"root",
	"next",
	"next",
	"next",
	"next",
	"next",
	"next",
	"next",
	"next",
	"next",
	"next",
	"next",
	"next",
	"next",
	"next",
];

// A root command over a chain of `next` commands `Depth` levels deep.
type Nest<
	Depth extends number,
	Leaf = void,
	Mid = void,
	Acc extends ReadonlyArray<unknown> = [],
> = Acc["length"] extends Depth
	? { args: []; flags: {}; children: {}; result: Leaf }
	: {
			args: [];
			flags: {};
			children: { next: Nest<Depth, Leaf, Mid, readonly [...Acc, unknown]> };
			result: Mid;
		};

// Compile-time regression checks; intentionally never invoked.
// A recipe widened to the public parameter type must still carry a command shape and dependencies.
function _typecheckWidenedRecipe(recipe: Parameters<typeof defineCommand>[2]) {
	const command = defineCommand("child", recipe);
	type Data = CommandDefinitionData<typeof command>;
	type _Shape = Expect<Equal<[NonNullable<Data["_shape"]>] extends [never] ? true : false, false>>;
	type _Deps = Expect<Equal<keyof NonNullable<Data["_deps"]> extends never ? true : false, false>>;
}

function _typecheckLayersRecursiveExtensionFlagsOntoEarlierCommandTrees() {
	const local = defineCommand("local", (command) => command.action(() => {}));
	const trace = defineExtension("trace").globalFlags({
		trace: {
			type: "boolean",
		},
	});
	const addedThenExtended = new Crust("cli").add(local).extend(trace);
	type LocalInput = RunInput<
		CommandShapeAt<(typeof addedThenExtended)["_types"]["shape"], readonly ["local"]>
	>;
	type _addedCommandFlags = Expect<
		Equal<NonNullable<LocalInput["flags"]>, { trace?: boolean | undefined }>
	>;

	const tools = defineExtension("tools").add(
		defineCommand("inspect", (command) => command.action(() => {})),
	);
	const extendedTwice = new Crust("cli").extend(tools).extend(trace);
	type InspectInput = RunInput<
		CommandShapeAt<(typeof extendedTwice)["_types"]["shape"], readonly ["inspect"]>
	>;
	type _extensionCommandFlags = Expect<
		Equal<NonNullable<InspectInput["flags"]>, { trace?: boolean | undefined }>
	>;
}

// A union can have no common keys without being an empty flag record.
function _typecheckConditionalFlagsAfterExtend(condition: boolean) {
	const app = new Crust("cli").flags(
		condition
			? { port: { type: "integer", required: true } }
			: { token: { type: "string", required: true } },
	);
	const extended = app.extend(defineExtension("noop"));
	type _Flags = Expect<Equal<typeof extended._types.flags, typeof app._types.flags>>;
}

function _typecheckKeepsConditionallyAssembledExtensionContributionsRuntimeOnly(
	condition: boolean,
) {
	const foo = defineCommand("foo", (command) => command.action(() => {}));
	const bar = defineCommand("bar", (command) => command.action(() => {}));
	const conditional = defineExtension("conditional")
		.flags(condition ? { fa: { type: "boolean" } } : { fb: { type: "boolean" } })
		.add(...(condition ? [foo] : [bar]));
	const app = new Crust("cli").action(() => {}).extend(conditional);
	const elementConditional = defineExtension("element").add(condition ? foo : bar);
	const elementApp = new Crust("cli").extend(elementConditional);

	// A conditional commands array leaves paths to runtime checks, like other runtime-only names.
	void run(app, ["foo"]);
	void run(app, [], { flags: { fa: true } });
	void run(elementApp, ["foo"]);
}

function _typecheckKeepsDynamicallyAssembledExtensionsAndContributionArraysRuntimeOnly(
	condition: boolean,
) {
	const foo = defineCommand("foo", (command) => command.action(() => "foo" as const));
	const bar = defineCommand("bar", (command) => command.action(() => "bar" as const));

	// Homogeneous variable-length contribution arrays may be empty at runtime.
	const homoCommands: Array<typeof foo> = condition ? [foo] : [];
	const homoExt = defineExtension("homo").add(...homoCommands);
	const homoApp = new Crust("cli").extend(homoExt);

	// A conditionally selected Extension installs only one branch.
	const extFoo = defineExtension("extfoo").add(foo);
	const extBar = defineExtension("extbar").add(bar);
	const unionApp = new Crust("cli").extend(condition ? extFoo : extBar);
	const bothApp = new Crust("cli").extend(extFoo, extBar);

	// A variable-length Extension list may install nothing.
	const extensionList: Array<typeof extFoo> = condition ? [extFoo] : [];
	const spreadApp = new Crust("cli").extend(...extensionList);

	void run(homoApp, ["foo"]);
	// A conditionally selected Extension leaves paths to runtime checks, like other runtime-only names.
	void run(unionApp, ["foo"]);
	void run(unionApp, ["bar"]);
	// Separate static Extensions in one call still publish both paths.
	void run(bothApp, ["foo"]);
	void run(bothApp, ["bar"]);
	void run(spreadApp, ["foo"]);
	void spreadApp.add(foo);
}

type TokenFlags = { token: { type: "string"; required: true } };

function _typecheckRequiredInEitherScope(
	ext: Extension<{}, [], { local: TokenFlags } | { global: TokenFlags }, []>,
) {
	const app = new Crust("cli")
		.extend(ext)
		.action(({ flags }) => flags.token.toUpperCase())
		.command("child", (c) => c.action(() => {}));
	void run(app, [], { flags: { token: "ok" } });
	// @ts-expect-error -- both branches require token at the root
	void run(app, []);
	// @ts-expect-error -- the root token still takes a string
	void run(app, [], { flags: { token: 1 } });
	// Only the global branch installs token on children.
	void run(app, ["child"]);
	void run(app, ["child"], { flags: { token: "ok" } });
}

function _typecheckKeepsDynamicLocalFlagsOffChildren(name: string) {
	const scoped = defineExtension("scoped")
		.flags({ [name]: { type: "string" } })
		.globalFlags({ trace: { type: "boolean" } });
	const child = defineCommand("child", (command) => command.action(() => {}));
	const app = new Crust("cli").add(child).extend(scoped);
	void run(app, ["child"], { flags: { trace: true } });
	const locals = [defineExtension("local").flags({ mode: { type: "string" } })];
	// @ts-expect-error -- spreading root-only Extensions does not open child input
	void run(new Crust("cli").extend(...locals).add(child), ["child"], { flags: { mode: "dev" } });
	// @ts-expect-error -- dynamic local flags do not open child input
	void run(app, ["child"], { flags: { local: "text" } });
	// @ts-expect-error -- global flags retain their type
	void run(app, ["child"], { flags: { trace: "text" } });
}

function _typecheckAcceptsStructurallyJSONCompatibleNamedInterfaces() {
	const app = new Crust("cli").flags({ config: { type: "json" } }).action(() => {});
	const payload: NamedJsonPayload = { name: "demo", nested: { enabled: true } };
	void run(app, [], { flags: { config: payload } });
	const invalid: NonJsonPayload = { createdAt: new Date() };
	// @ts-expect-error -- named interfaces still reject recursively non-JSON properties
	void run(app, [], { flags: { config: invalid } });
}

// A dynamic sibling can own a possible alias, but never a guaranteed spelling.
function _typecheckPossibleAliases(condition: boolean, name: string) {
	const aliases = ["fixed", condition ? "one" : "two"] as const;
	const numeric = defineCommand("numeric", { aliases }, (c) => c.action(() => 1));
	const dynamic = defineCommand(name, (c) => c.action(() => "dynamic"));
	const closed = new Crust("cli").add(numeric);
	// @ts-expect-error -- the alias depends on a runtime choice
	void run(closed, ["two"]);

	type Open = Promise<RunOutcome<unknown, ReadonlyArray<unknown> | undefined>>;
	const conditional = new Crust("cli").add(condition ? numeric : dynamic);
	const maybeFixed = run(conditional, ["fixed"]);
	type _maybeFixed = Expect<Equal<typeof maybeFixed, Open>>;

	const extended = closed.extend(defineExtension("extra").add(dynamic));
	const possible = run(extended, ["two"]);
	type _possible = Expect<Equal<typeof possible, Open>>;
	const fixed = run(extended, ["fixed"]);
	type _fixed = Expect<Equal<typeof fixed, Promise<RunOutcome<number>>>>;

	const inline = new Crust("cli")
		.add(dynamic)
		.command("numeric", { aliases }, (c) => c.action(() => 1));
	const handle = at(inline, ["one"]).run();
	type _handle = Expect<Equal<typeof handle, Open>>;
	const canonical = run(inline, ["numeric"]);
	type _canonical = Expect<Equal<typeof canonical, Promise<RunOutcome<number>>>>;

	const batch = new Crust("cli").extend(defineExtension("batch").add(numeric, dynamic));
	const uncertain = run(batch, ["two"]);
	type _uncertain = Expect<Equal<typeof uncertain, Open>>;
	const literal = run(batch, ["fixed"]);
	type _literal = Expect<Equal<typeof literal, Promise<RunOutcome<number>>>>;
}

function _typecheckPreservesCommandAliasesAndPreParseInputTypes() {
	const rawNumber: StandardSchema<string | undefined, number> = {
		"~standard": {
			version: 1,
			vendor: "test",
			validate: (value) => ({ value: Number(value) }),
		},
	};
	const deploy = defineCommand("deploy", { aliases: ["ship"] }, (command) =>
		command
			.args(
				{ name: "target", type: "string", required: true },
				{ name: "port", schema: rawNumber },
				{ name: "region", type: "string", required: true, default: "us" },
			)
			.flags({
				mode: { type: "string", choices: ["dev", "prod"], required: true },
				retries: { type: "string", parse: Number },
				color: { type: "boolean", default: true },
				env: { type: "string", required: true, default: "prod" },
				version: { type: "boolean" },
				verbose: { type: "count", short: "v" },
				replicas: { type: "integer", min: 1 },
			})
			.action(() => {}),
	);
	const release = defineCommand("release-now", (command) => command.add(deploy));
	const app = new Crust("cli").add(release);

	type Path = CommandPath<(typeof app)["_types"]["tree"]>;
	type _nestedPath = Expect<readonly ["release-now", "deploy"] extends Path ? true : false>;
	type _aliasPath = Expect<readonly ["release-now", "ship"] extends Path ? true : false>;
	type _kebabPath = Expect<readonly ["release-now"] extends Path ? true : false>;
	type DeployShape = CommandShapeAt<
		(typeof app)["_types"]["shape"],
		readonly ["release-now", "deploy"]
	>;
	type DeployInput = RunInput<DeployShape>;
	const _valid: DeployInput = {
		args: { target: "prod", port: "8080" },
		flags: { mode: "prod", retries: "2", version: false, verbose: 2, replicas: 3 },
	};
	// Defaulted flags/args remain optional in pre-parse input, even when
	// declared `required: true` — the default satisfies requiredness at parse time.
	const _withoutDefault: DeployInput = { args: { target: "prod" }, flags: { mode: "dev" } };

	// @ts-expect-error -- required positional argument is missing
	const _missingArg: DeployInput = { flags: { mode: "dev" } };
	// A required flag with an `env` binding is optional: its variable may supply it.
	const login = new Crust("login")
		.flags({
			token: { type: "string", env: "TOKEN", required: true },
			scope: { type: "string", required: true },
		})
		.action(() => {});
	const _envOptional: RunInput<(typeof login)["_types"]["shape"]> = { flags: { scope: "repo" } };
	// @ts-expect-error -- a required flag without an `env` binding stays required
	const _missingScope: RunInput<(typeof login)["_types"]["shape"]> = { flags: { token: "t" } };
	const _unknownArg: DeployInput = {
		// @ts-expect-error -- unknown argument name
		args: { target: "prod", host: "localhost" },
		flags: { mode: "dev" },
	};
	// @ts-expect-error -- choices remain a literal union
	const _invalidChoice: DeployInput = { args: { target: "prod" }, flags: { mode: "staging" } };
	const _invalidCount: DeployInput = {
		args: { target: "prod" },
		// @ts-expect-error -- a count is given as a number
		flags: { mode: "dev", verbose: true },
	};
	// @ts-expect-error -- the structural JSON overload does not bypass required arguments
	void run(app, ["release-now", "deploy"] as const, { flags: { mode: "dev" } });
	void run(app, ["release-now", "deploy"], {
		args: { target: "prod" },
		// @ts-expect-error -- the structural JSON overload preserves non-JSON literal contracts
		flags: { mode: "staging" },
	});
}

function _typecheckWidensPathsPastThe15LevelDepthCapInsteadOfFailingTheChecker() {
	type DeepTree = { root: Nest<16> };
	type Paths = CommandPath<DeepTree>;
	// Below the cap, paths stay exact; at the cap the tail widens to strings
	// so deep-but-valid applications keep compiling (TS2589 escape hatch).
	type _exactShallow = Expect<readonly ["root", "next"] extends Paths ? true : false>;
	type _rejectsShallowTypo = Expect<
		Equal<readonly ["root", "nope"] extends Paths ? true : false, false>
	>;
	// Segment 16 sits past the cap, so any string is accepted there.
	type _widenedDeep = Expect<
		readonly [...FifteenDeep, "not-a-command"] extends Paths ? true : false
	>;
}

function _typecheckResolvesActionResultsForLiteralPathsPastTheDepthCap() {
	type DeepTree = { root: Nest<16, "deep-result", "mid"> };
	type Root = { args: []; flags: {}; children: DeepTree; result: "root-result" };
	// The depth-15 cap only widens the CommandPath constraint; `const Path` still
	// infers the literal tuple, and CommandShapeAt (uncapped) resolves it fully.
	type SeventeenDeep = readonly [...FifteenDeep, "next", "next"];
	type _deepResult = Expect<Equal<CommandShapeAt<Root, SeventeenDeep>["result"], "deep-result">>;
	// A path variable widened past the cap cannot name its command statically,
	// so the shape (and its result) widens to unknown instead of an ancestor's.
	type _widenedResult = Expect<
		Equal<CommandShapeAt<Root, readonly ["root", ...Array<string>]>["result"], unknown>
	>;
	// A CommandPath<Tree>-typed variable (union of literal tuples and widened
	// arrays) never resolves to never, and a widened head widens instead.
	type _pathVariable = CommandShapeAt<Root, CommandPath<DeepTree>>["result"];
	type _pathVariableSound = Expect<Equal<[_pathVariable] extends [never] ? true : false, false>>;
	type _widenedHead = Expect<
		Equal<CommandShapeAt<Root, readonly [string, ...Array<string>]>["result"], unknown>
	>;
}

// explicit cached shapes cannot replace or narrow the selected command's contract
function _typecheckRejectsSubstitutedRunShapes() {
	const app = new Crust("cli").add(
		defineCommand("build", (command) =>
			command.flags({ count: { type: "number", required: true } }).action(() => 123),
		),
	);
	type Path = readonly ["build"];
	type Shape = CommandShapeAt<(typeof app)["_types"]["shape"], Path>;
	type Fake = Omit<Shape, "result"> & { result: "fake" };
	type Empty = { args: []; flags: {}; children: {}; result: number };
	type Narrow = Shape & { result: 123 };
	type Extra = Shape & { flags: { extra: { type: "string" } } };

	// An explicit `State` stands in for the receiver an inferred call reads it from.
	type State = (typeof app)["_state"];

	// @ts-expect-error -- the action does not return the substituted result type
	void run<Path, State, Fake>(app, ["build"], { flags: { count: 1 } });
	// @ts-expect-error -- an explicit shape cannot remove required flags
	void run<Path, State, Empty>(app, ["build"], {});
	// @ts-expect-error -- a subtype cannot narrow the action result
	void run<Path, State, Narrow>(app, ["build"], { flags: { count: 1 } });
	// @ts-expect-error -- a subtype cannot add undeclared flags
	void run<Path, State, Extra>(app, ["build"], { flags: { count: 1, extra: "value" } });

	const inferred = run(app, ["build"], { flags: { count: 1 } });
	const explicit = run<Path, State, Shape>(app, ["build"], { flags: { count: 1 } });
	type _inferred = Expect<Equal<Awaited<typeof inferred>, RunOutcome<number>>>;
	type _explicit = Expect<Equal<Awaited<typeof explicit>, RunOutcome<number>>>;
}

// binds valid paths on apps with ~1,000 commands without TS2590 (failed from ~600 path members)
function _typecheckBindsValidPathsOnLargeAppsWithoutTS2590() {
	type Digit = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9;
	type Leaf = { args: []; flags: {}; children: {}; result: "leaf" };
	type LargeTree = { [K in `command-${Digit}${Digit}${Digit}`]: Leaf } & {
		group: {
			args: [];
			flags: { mode: { type: "string"; required: true } };
			children: { add: Leaf };
			result: void;
		};
	};
	const app: Crust<{}, [], {}, LargeTree> = new Crust("app");

	const handle = at(app, ["command-071"]);
	type _handleResult = Expect<Equal<Awaited<ReturnType<typeof handle.run>>, RunOutcome<"leaf">>>;
	void at(app, ["group", "add"]);
	void run(app, ["command-999"]);
	void run(app, ["group"], { flags: { mode: "fast" } });
	// @ts-expect-error -- unknown path
	void at(app, ["command-1000"]);
	// @ts-expect-error -- unknown subcommand under a valid prefix
	void run(app, ["group", "nope"], { flags: { mode: "fast" } });

	type PathAt<Path extends ReadonlyArray<string>> = Parameters<
		typeof at<Path, (typeof app)["_state"]>
	>[1];
	type _nested = Expect<
		Equal<PathAt<readonly ["group", ""]>, readonly ["group"] | readonly ["group", "add"]>
	>;
}

function _typecheckSuggestsContinuationsInTreesDeeperThanTheDepthCap() {
	const app: Crust<{}, [], {}, { root: Nest<30> }> = new Crust("app");

	// @ts-expect-error -- a typo below the cap is still rejected
	void at(app, ["root", "next", "nope"]);

	type PathAt<Path extends ReadonlyArray<string>> = Parameters<
		typeof at<Path, (typeof app)["_state"]>
	>[1];
	type SeventeenDeep = readonly [...FifteenDeep, "next", "next"];
	type _deepValid = Expect<Equal<PathAt<SeventeenDeep>, SeventeenDeep>>;
	type Continuations = PathAt<readonly ["root", "next", "nope"]>;
	type _keepsValidPrefix = Expect<
		readonly ["root", "next", "next"] extends Continuations ? true : false
	>;
	type _rejectsTypo = Expect<
		Equal<readonly ["root", "next", "nope"] extends Continuations ? true : false, false>
	>;
	type _noSiblingsOfPrefix = Expect<Equal<readonly [] extends Continuations ? true : false, false>>;
}

function _typecheckNarrowsSiblingsAddedByOneVariadicAddToTheirOwnShapes() {
	const add = defineCommand("add", (command) =>
		command
			.args({ name: "name", type: "string", required: true })
			.action(({ args }) => ({ name: args.name })),
	);
	const list = defineCommand("list", { aliases: ["ls"] }, (command) =>
		command.action(() => ["origin"]),
	);
	const app = new Crust("cli").add(defineCommand("remote", (command) => command.add(add, list)));

	type Shape = (typeof app)["_types"]["shape"];
	type _addResult = Expect<
		Equal<CommandShapeAt<Shape, readonly ["remote", "add"]>["result"], { name: string }>
	>;
	type _listResult = Expect<
		Equal<CommandShapeAt<Shape, readonly ["remote", "list"]>["result"], Array<string>>
	>;
	type _aliasResult = Expect<
		Equal<CommandShapeAt<Shape, readonly ["remote", "ls"]>["result"], Array<string>>
	>;
}

// rejects unknown input keys held in variables, where excess-property checks do not apply
function _typecheckRejectsUnknownInputKeysHeldInVariables(cond: boolean) {
	const app = new Crust("cli").command("build", (command) =>
		command
			.args({ name: "entry", type: "string" })
			.flags({ minify: { type: "boolean" } })
			.action(() => {}),
	);
	const handle = at(app, ["build"]);

	const unknownFlag = { flags: { minify: true, nope: 1 } };
	// @ts-expect-error -- an unknown flag beside a known one
	void run(app, ["build"], unknownFlag);
	// @ts-expect-error -- the same input through a handle
	void handle.run(unknownFlag);

	const unknownArg = { args: { entry: "a", extra: "b" } };
	// @ts-expect-error -- an unknown argument beside a known one
	void run(app, ["build"], unknownArg);

	const unknownKey = { flags: { minify: true }, bogus: 1 };
	// @ts-expect-error -- an unknown top-level input key
	void run(app, ["build"], unknownKey);
	// @ts-expect-error -- the same input through a handle
	void handle.run(unknownKey);

	const valid = { args: { entry: "a" }, flags: { minify: true } };
	void run(app, ["build"], valid);
	void handle.run(valid, { stdout: () => {} });

	const mixed: { flags: { minify: boolean } } | { flags: { minify: boolean; nope: number } } = cond
		? { flags: { minify: true } }
		: { flags: { minify: false, nope: 1 } };
	// @ts-expect-error -- a valid first branch must not hide an extra flag
	void run(app, ["build"], mixed);
	// @ts-expect-error -- the same union through a handle
	void handle.run(mixed);

	const disjoint = cond
		? { flags: { minify: true, foo: 1 } }
		: { flags: { minify: false, bar: 1 } };
	// @ts-expect-error -- each branch supplies a different unknown flag
	void run(app, ["build"], disjoint);
	// @ts-expect-error -- the same union through a handle
	void handle.run(disjoint);

	const omitted = cond
		? { flags: { minify: true, foo: undefined } }
		: { flags: { minify: false, bar: undefined } };
	void run(app, ["build"], omitted);
	void handle.run(omitted);

	const nested: { flags: { minify: true } | { minify: false; nope: number } } = {
		flags: cond ? { minify: true } : { minify: false, nope: 1 },
	};
	// @ts-expect-error -- each flags branch must be closed independently
	void run(app, ["build"], nested);
	// @ts-expect-error -- the same flags union through a handle
	void handle.run(nested);

	const args: { entry: string } | { entry: string; extra: string } = cond
		? { entry: "a" }
		: { entry: "b", extra: "c" };
	// @ts-expect-error -- an extra argument in a structurally assignable branch
	void run(app, ["build"], { args });

	// Union inputs must not be rejected by closing only one member.
	for (const input of [{ flags: { minify: true } }, { args: { entry: "a" } }]) {
		void run(app, ["build"], input);
		void handle.run(input);
	}
	void run(app, ["build"], cond ? { flags: { minify: true } } : { args: { entry: "a" } });
	// @ts-expect-error -- a fresh union member keeps excess-property checks
	void run(app, ["build"], cond ? { flags: { minify: true } } : { flags: { nope: 1 } });
}

// omits input sections a command does not define, so editors do not offer them
function _typecheckOmitsUndefinedInputSections() {
	const app = new Crust("cli")
		.command("build", (command) => command.flags({ minify: { type: "boolean" } }))
		.command("bare", (command) => command);
	type Shape = (typeof app)["_types"]["shape"];
	type _build = Expect<Equal<keyof RunInput<CommandShapeAt<Shape, readonly ["build"]>>, "flags">>;
	type _bare = Expect<
		Equal<RunInput<CommandShapeAt<Shape, readonly ["bare"]>>, Record<string, undefined>>
	>;

	// @ts-expect-error -- no args section
	void run(app, ["build"], { args: {} });
	const withArgs = { args: { x: 1 }, flags: { minify: true } };
	// @ts-expect-error -- no args section, held in a variable
	void run(app, ["build"], withArgs);
	// @ts-expect-error -- no args section, through a handle
	void at(app, ["build"]).run(withArgs);
	// @ts-expect-error -- no flags section
	void run(app, ["bare"], { flags: { minify: true } });
	// @ts-expect-error -- no raw section: words after `--` are arguments
	void run(app, ["bare"], { raw: ["--"] });

	// A command without inputs takes nothing, `{}` or `undefined`, and no other value.
	void run(app, ["bare"]);
	void run(app, ["bare"], {});
	void run(app, ["bare"], undefined);
	// Keys set to `undefined` count as omitted.
	void run(app, ["bare"], { flags: undefined });
	const heldUndefined = { args: undefined, flags: undefined };
	void at(app, ["bare"]).run(heldUndefined);
	void run(new Crust("bare"), [], { flags: undefined });
	// @ts-expect-error -- a primitive is no input
	void run(app, ["bare"], 42);
	// @ts-expect-error -- a primitive is no input, through a handle
	void at(app, ["bare"]).run("text");
	// @ts-expect-error -- a primitive is no input, on a bare app
	void run(new Crust("bare"), [], 42);
}

function _typecheckKeepsRequiredInputIndependentOfInference(
	maybeInput: { flags: { mode: string } } | undefined,
	maybeOptional: { flags: { minify: boolean } } | undefined,
) {
	const app = new Crust("app")
		.flags({ mode: { type: "string", required: true } })
		.action(({ flags }) => flags.mode);
	const handle = at(app, []);

	// @ts-expect-error -- omitted required input
	void run(app, []);
	// @ts-expect-error -- explicit undefined for required input
	void run(app, [], undefined);
	// @ts-expect-error -- possibly undefined required input
	void run(app, [], maybeInput);
	// @ts-expect-error -- explicit undefined with options
	void run(app, [], undefined, { stdout: () => {} });
	// @ts-expect-error -- omitted through a handle
	void handle.run();
	// @ts-expect-error -- explicit undefined through a handle
	void handle.run(undefined);
	// @ts-expect-error -- possibly undefined through a handle
	void handle.run(maybeInput);
	// Takes `invoke` as a parameter: binding it would supply the receiver that an extracted function goes without.
	function _extracted(invoke: typeof handle.run) {
		// @ts-expect-error -- omitted through an extracted handle function
		void invoke();
		// @ts-expect-error -- explicit undefined through an extracted handle function
		void invoke(undefined);
		void invoke({ flags: { mode: "safe" } });
	}

	const optional = new Crust("opt").flags({ minify: { type: "boolean" } }).action(() => {});
	void run(optional, []);
	void run(optional, [], undefined);
	void run(optional, [], undefined, { stdout: () => {} });
	void run(optional, [], maybeOptional);
	void at(optional, []).run(undefined);
	void at(optional, []).run(maybeOptional);
}

function _typecheckTypesExtensionFlagsOnRootAndCommandInput() {
	const tools = defineExtension("tools")
		.globalFlags({ trace: { type: "boolean" } })
		.flags({ version: { type: "boolean" } })
		.add(
			defineCommand("inspect", { aliases: ["scan"] }, (command) =>
				command.action(() => ({ kind: "extension" as const })),
			),
		);
	const local = defineCommand("local", (command) => command.action(() => {}));
	const app = new Crust("cli").extend(tools).add(local);

	type RootInput = RunInput<(typeof app)["_types"]["shape"]>;
	type InspectInput = RunInput<
		CommandShapeAt<(typeof app)["_types"]["shape"], readonly ["inspect"]>
	>;
	type LocalInput = RunInput<CommandShapeAt<(typeof app)["_types"]["shape"], readonly ["local"]>>;
	const _rootFlags: RootInput = { flags: { trace: true, version: true } };
	const _commandFlags: InspectInput = { flags: { trace: true } };
	const _localFlags: LocalInput = { flags: { trace: true } };
	const _rootOnlyOnChild: LocalInput = {
		flags: {
			// @ts-expect-error -- local Extension flags stay on the root input
			version: true,
		},
	};
}

{
	// An Extension the types know nothing of adds no flag name to a command added after it.
	const erased = (source: AnyExtension<never>) =>
		new Crust("cli", { description: "", version: "1.0.0", usage: "", examples: [], sections: [] })
			.extend(source)
			.add(
				defineCommand("local", (command) =>
					command.flags({ port: { type: "number" } }).action(() => {}),
				),
			);
	type LocalInput = RunInput<
		CommandShapeAt<ReturnType<typeof erased>["_types"]["shape"], readonly ["local"]>
	>;
	const _known: LocalInput = { flags: { port: 1 } };
	const _typo: LocalInput = {
		flags: {
			port: 1,
			// @ts-expect-error -- `prot` is not a flag of `local`
			prot: 2,
		},
	};
}
