import type { StandardSchema } from "@crustjs/utils/schema";

import { run, at } from "../src/command/run-invocation.ts";
import {
	defineCommand,
	defineFlag,
	defineArg,
	defineContext,
	defineExtension,
} from "../src/index.ts";
import type {
	AnyContextInstance,
	AnyCrust,
	ArgsDef,
	FlagsDef,
	CommandShape,
	ContextInstance,
	ExtensionFactory,
	InputArgs,
	InputFlags,
	RunInput,
	RunOutcome,
} from "../src/index.ts";
import type { CommandSectionInput } from "../src/types.ts";
import type { Equal, Expect, Repeat } from "./support/helpers.ts";

function _checkedInvocation(broad: AnyCrust, args: ArgsDef, path: ReadonlyArray<string>) {
	const root = defineCommand("root");
	void run(root, []);
	// @ts-expect-error -- a fresh root has no positional definitions
	void run(root, [], { args: { unknown: "value" } });
	void run(broad, []);
	void run(broad, [], {});
	const openArgs = defineCommand("open").args(...args);
	void run(openArgs, [], {});
	void run(broad, path, {});
	const app = root.action(() => "known" as const);
	const known = run(app, [], {});
	type _known = Expect<Equal<typeof known, Promise<RunOutcome<"known">>>>;
	interface Payload {
		ok: boolean;
	}
	const payload: Payload = { ok: true };
	const jsonApp = root.flags({ config: { type: "json" }, endpoint: { type: "url" } });
	void run(jsonApp, [], { flags: { config: payload, endpoint: new URL("https://example.com") } });
	void run(jsonApp, [], { flags: { config: payload } });
}

function _widenedArgumentName(name: string) {
	const app = defineCommand("open").args({ name, type: "string" });
	void run(app, [], { args: { arbitrary: "value" } });
	void run(app, [], { args: { [name]: "value" } });
}

function _checkedCommandNames(name: string) {
	defineCommand(name);
	defineCommand(name, { aliases: ["alternate"] });
	const app = defineCommand(name)
		.flags({ verbose: { type: "boolean" } })
		.args({ name: "file", type: "string", required: true })
		.action(({ args }) => args.file);
	const result = run(app, [], { args: { file: "input" }, flags: { verbose: true } });
	type _result = Expect<Equal<typeof result, Promise<RunOutcome<string>>>>;
	// @ts-expect-error -- a dynamic root name does not erase known required input
	void run(app, []);
	// @ts-expect-error -- independent known flags retain value types
	void run(app, [], { args: { file: "input" }, flags: { verbose: "true" } });
}

function _genericCommandName<Name extends string>(name: Name) {
	const command = defineCommand(name);
	const renamed = command.as(name);
	type _name = Expect<Equal<typeof renamed.name, Name>>;
	return command;
}

// A generic factory's result is typed by each literal name it is added under.
function _genericCommandFactory() {
	function deployTo<const N extends "staging" | "production">(name: N) {
		return defineCommand(name, { description: `Deploy to ${name}` })
			.flags({ force: { type: "boolean" } })
			.action(({ flags }) => ({ env: name, force: flags.force }));
	}
	const app = defineCommand("cli").add(deployTo("staging"), deployTo("production").as("prod"));
	const staging = run(app, ["staging"]);
	type _staging = Expect<
		Equal<typeof staging, Promise<RunOutcome<{ env: "staging"; force: boolean | undefined }>>>
	>;
	const prod = run(app, ["prod"]);
	type _prod = Expect<
		Equal<typeof prod, Promise<RunOutcome<{ env: "production"; force: boolean | undefined }>>>
	>;
}

// A generic name may carry literal aliases.
function _genericCommandNameWithLiteralAliases() {
	function deployTo<const N extends "staging" | "production">(name: N) {
		return defineCommand(name, { aliases: ["d"] });
	}
	function renameTo<const N extends "staging" | "production">(name: N) {
		return defineCommand("deploy", { aliases: ["d"] }).as(name);
	}
	void defineCommand("cli").add(deployTo("staging"));
	void defineCommand("cli").add(renameTo("production"));
}

function _localMetadata(
	title: string,
	aliases: Array<string>,
	only: [string, ...Array<string>],
	text: string,
) {
	// @ts-expect-error -- audiences are constructively nonempty
	const _empty: CommandSectionInput = { title: "Notes", body: "text", only: [] };
	defineCommand("cli", { sections: [{ title, body: "text" }] });
	defineCommand("child", { aliases });
	defineCommand("cli", { sections: [{ title, body: "text", only }] });
	defineCommand("child", { aliases, sections: [{ title, body: text }] });
}

function _localAliasProofIsNotDestinationProof(aliases: Array<string>) {
	const dynamic = defineCommand("child", { aliases });
	defineCommand("cli").add(dynamic);
	defineCommand("parent").add(dynamic);
	defineCommand("cli").add(defineCommand("child", { aliases: ["c", "c"] }));
}

function _runtimeAliasesKeepOtherPathsTyped(aliases: Array<string>) {
	const app = defineCommand("cli")
		.add(defineCommand("test", { aliases }).action(() => 1))
		.add(defineCommand("why").action(() => 2));
	const why = run(app, ["why"]);
	type _why = Expect<Equal<typeof why, Promise<RunOutcome<number>>>>;
	void run(app, ["test"]);
	// @ts-expect-error -- "why" has no children, whatever "test"'s aliases are
	at(app, ["why", "impossible"]);
	// @ts-expect-error -- a runtime alias is no typed path
	void run(app, ["t"]);
}

function _sectionShapesStayTyped() {
	// A section audience takes an Extension or its id, including on checked configs.
	const docs = defineExtension("acme:docs");
	defineCommand("cli", { sections: [{ title: "Notes", body: "text", only: [docs, "acme:man"] }] });
	// @ts-expect-error -- a consumer is an id or a value exposing one, not any value
	defineCommand("cli", { sections: [{ title: "Notes", body: "text", only: [42] }] });
	defineCommand("cli", {
		sections: [
			// @ts-expect-error -- section audiences cannot specify both only and except
			{
				title: "Notes",
				body: "text",
				only: ["a"],
				except: ["b"],
			},
		],
	});
}

function _overlappingFlagContributions(
	flag: { type: "string" } | { type: "string"; aliases: readonly ["m"] },
) {
	defineCommand("child").flags({ mode: flag });
	const checked = defineCommand("cli").flags({ mode: flag });
	checked.flags({ next: { type: "boolean" } });
}

type FlagBatch = {
	readonly [D in Repeat<100, "flag-", {}>[number] as D["name"]]: { readonly type: "boolean" };
};

function _largeFlagBatch(defs: FlagBatch) {
	defineCommand("cli")
		.flags(defs)
		.action(({ flags }) => {
			const _last: boolean | undefined = flags["flag-99"];
			// @ts-expect-error -- a large fixed batch remains closed
			const _flag100 = flags["flag-100"];
		});
}

function _contextBoundaries(name: string, openFlags: FlagsDef) {
	defineContext(name).setup(() => 1);
	defineContext("auth")
		.flags(openFlags)
		.setup(() => 1);
	const _auth = defineContext(name)
		.flags({ token: { type: "string" } })
		.setup(({ flags }) => flags.token);
}

function _providedContextCollections(instances: ReadonlyArray<ContextInstance>) {
	defineCommand("cli").provide(...instances);
}

function _broadProviderValueEvidence(name: string) {
	const text = defineContext("db").setup(() => "ok");
	const numeric = defineContext(name).setup(() => 42);
	const dependent = defineContext("consumer")
		.use(text)
		.setup(async ({ ctx }) => (await ctx.db).toUpperCase());
	// @ts-expect-error -- a broad-named number provider cannot satisfy the string dependency
	defineCommand("app").provide(numeric()).provide(dependent());
	defineCommand("app")
		.provide(defineContext(name).setup(() => "ok")())
		.provide(dependent());

	const unknownProvider = defineContext(name).setup((): unknown => null);
	const literalNumeric = defineContext("db").setup(() => 42);
	// @ts-expect-error -- the literal provider retains its number evidence beside the unknown provider
	defineCommand("app").provide(unknownProvider()).provide(literalNumeric()).provide(dependent());
	defineCommand("app").provide(unknownProvider()).provide(text()).provide(dependent());
}

function _commandCompositionBoundary(definitions: ReadonlyArray<ReturnType<typeof defineCommand>>) {
	defineCommand("cli").add(...definitions);
	const app = defineCommand("cli")
		.flags({ known: { type: "number" } })
		.add(...definitions);
	void run(app, [], { flags: { known: 1 } });
	// @ts-expect-error -- opening child paths does not erase root flag value types
	void run(app, [], { flags: { known: "wrong" } });
	const owner = defineContext("owner")
		.flags({ token: { type: "string" } })
		.setup(() => 1);
	const colliding = defineCommand("child").flags({ token: { type: "number" } });
	// Sealed declarations parse only the Context flags they use, so nothing is inherited to collide
	defineCommand("cli").provide(owner()).add(colliding);
	defineCommand("parent").provide(owner()).add(colliding);
}

function _contextProofCannotBeForged() {
	const factory = defineContext("real").setup(() => 1);
	const instance = factory();
	const fake = {
		name: "real",
		factory,
		ownedFlags: {},
		sections: [],
		use: [],
		setup: () => 1,
	} as const;
	// @ts-expect-error -- a handwritten instance lacks the private definition
	defineCommand("cli").provide(fake);
	// @ts-expect-error -- public renaming cannot contradict the retained defining instance
	defineCommand("cli").provide({ ...instance, name: "fake" });
	defineCommand("cli")
		.provide({ ...instance, setup: () => "fake", ownedFlags: { fake: { type: "boolean" } } })
		.use(factory)
		.action(async ({ ctx, flags }) => {
			const _value: number = await ctx.real;
			// @ts-expect-error -- overridden public fields do not manufacture owned flags
			const _fake = flags.fake;
		});
}

function _uncertainContextIdentity(name: "a" | "b") {
	const factory = defineContext(name).setup(() => 1);
	defineCommand("cli")
		.provide(factory())
		.use(factory)
		.action(async ({ ctx }) => {
			// @ts-expect-error -- one dynamic provider does not promise every alternative name
			const _value: number = await ctx.a;
		});
}

function _uncertainRequiredFlags(defaultValue: string | undefined, required: true | undefined) {
	const absent = defineCommand("app").flags({
		token: {
			type: "string",
			required: true,
			default: undefined,
		},
	});
	// @ts-expect-error -- undefined is not a default that discharges requiredness
	void run(absent, []);
	// @ts-expect-error -- the compatibility overload must retain requiredness
	void run(absent, [], {});
	const maybeDefault = defineCommand("app").flags({
		token: {
			type: "string",
			required: true,
			default: defaultValue,
		},
	});
	// @ts-expect-error -- a possibly absent default cannot discharge requiredness
	void run(maybeDefault, []);
	const maybeRequired = defineCommand("app").flags({ token: { type: "string", required } });
	// @ts-expect-error -- a possibly required flag must be supplied
	void run(maybeRequired, [], {});
	void run(maybeRequired, [], { flags: { token: "value" } });
	type RequiredInput = InputFlags<{
		token: { type: "string"; required: true; default: string | undefined };
	}>;
	// @ts-expect-error -- exported input retains a possible requirement
	const _exported: RequiredInput = {};
	const assigned = {};
	// @ts-expect-error -- assigned values cannot omit a possible requirement
	void run(maybeRequired, [], assigned);
	void run(
		defineCommand("app").flags({ token: { type: "string", required: true, default: "safe" } }),
		[],
	);
}

function _localInputHolders() {
	const flag = defineCommand("app").flags({ optional: { type: "string" } });
	const arg = defineCommand("app").args({ name: "optional", type: "string" });
	const empty = defineCommand("app");
	const _broad: ReturnType<typeof defineCommand> = empty;
	const _anyCrust: AnyCrust = empty;
	// @ts-expect-error -- optional flag proof cannot erase to a fresh root
	const _erasedFlag: typeof empty = flag;
	// @ts-expect-error -- optional positional proof cannot erase to a fresh root
	const _erasedArg: typeof empty = arg;
	const broad: AnyCrust = flag;
	void run(broad, []);
	function identity<T extends AnyCrust>(app: T): T {
		return app;
	}
	void run(identity(flag), [], { flags: { optional: "ok" } });
	void run(identity(arg), [], { args: { optional: "ok" } });
}

function _widenedChoicesTypeInputAsTheirElement(
	choices: Array<string>,
	optional: readonly ["allowed"] | undefined,
	conditional: readonly ["allowed"] | readonly ["other"],
	templates: ReadonlyArray<"vue" | "react">,
) {
	const app = defineCommand("app").flags({
		mode: { type: "string", choices },
		safe: { type: "boolean" },
	});
	// A widened list types input as its element type; the runtime checks membership.
	void run(app, [], { flags: { mode: "any text" } });
	void run(app, [], { flags: { safe: true } });
	void run(defineCommand("app").flags({ mode: importFlag(choices) }), [], {
		flags: { mode: "any text" },
	});
	type Flags = InputFlags<{ mode: { type: "string"; choices: Array<string> } }>;
	type _flags = Expect<Equal<Flags["mode"], string | undefined>>;
	type Args = InputArgs<[{ name: "mode"; type: "string"; choices: Array<string> }]>;
	type _args = Expect<Equal<Args["mode"], string | undefined>>;
	const closed = defineCommand("app").flags({ template: { type: "string", choices: templates } });
	void run(closed, [], { flags: { template: "vue" } });
	// @ts-expect-error -- a closed element union still rejects other values
	void run(closed, [], { flags: { template: "svelte" } });
	void run(defineCommand("app").args({ name: "mode", type: "string", choices: optional }), [], {
		// @ts-expect-error -- optional choices can constrain a supplied value
		args: { mode: "forbidden" },
	});
	void run(defineCommand("app").flags({ mode: { type: "string", choices: conditional } }), [], {
		// @ts-expect-error -- one conditional set cannot prove the other set's members
		flags: { mode: "allowed" },
	});
	void run(defineCommand("app").flags({ mode: { type: "string", choices: ["allowed"] } }), [], {
		flags: { mode: "allowed" },
	});
}

function importFlag(choices: Array<string>) {
	return defineFlag({ type: "string", choices });
}

function _conditionalValueContracts(
	multiple: true | undefined,
	parse: ((raw: string) => number) | undefined,
) {
	const schema: StandardSchema = {
		"~standard": { version: 1, vendor: "test", validate: (value) => ({ value }) },
	};
	const app = defineCommand("app").flags({ value: { type: "string", schema, multiple } });
	// @ts-expect-error -- a possible occurrence array cannot accept a scalar unchecked
	void run(app, [], { flags: { value: "text" } });
	void run(app, []);
	const arg = defineCommand("app").args({ name: "value", type: "string", variadic: multiple });
	// @ts-expect-error -- possible variadic input cannot accept an unchecked scalar
	void run(arg, [], { args: { value: "text" } });
	const parser = defineCommand("app").flags({ value: defineFlag({ type: "string", parse }) });
	// Safe in either parser branch: the input is always raw string.
	void run(parser, [], { flags: { value: "text" } });
	const definition =
		Math.random() > 0.5 ? { name: "value", type: "number" as const } : { name: "value", schema };
	const mixed = defineCommand("app").args(definition);
	void run(mixed, [], { args: { value: 42 } });
}

function _optionalParserOutput(parse: ((raw: string) => number) | undefined) {
	const definition = defineFlag({ type: "string", parse });
	defineCommand("app")
		.flags({ value: definition })
		.action(({ flags }) => {
			// @ts-expect-error -- absent parser yields string, present parser yields number
			const _wrong: string | undefined = flags.value;
			const _correct: string | number | undefined = flags.value;
		});
}
function _conditionalRequiredArg(required: true | undefined) {
	const app = defineCommand("app").args({ name: "token", type: "string", required });
	// @ts-expect-error -- possible positional requiredness cannot disappear
	void run(app, []);
}

function _conditionalOutputs(variadic: true | undefined, defaultValue: string | undefined) {
	defineCommand("app")
		.args({ name: "value", type: "string", variadic })
		.action(({ args }) => {
			// @ts-expect-error -- checked optional variadic may produce an array
			const _scalar: string | undefined = args.value;
			const _correct: string | Array<string> | undefined = args.value;
		});
	defineCommand("app")
		.flags({ value: { type: "string", default: defaultValue } })
		.action(({ flags }) => {
			// @ts-expect-error -- an optional absent default does not guarantee presence
			const _present: string = flags.value;
		});
}

function _conditionalDefinitions(toggle: boolean) {
	const value = toggle ? { type: "string" as const } : { type: "number" as const };
	const app = defineCommand("app").flags({ value });
	// @ts-expect-error -- possible primitive kinds do not certify one supplied kind
	void run(app, [], { flags: { value: 42 } });
	const choices = toggle
		? { type: "string" as const, choices: ["one"] as const }
		: { type: "string" as const, choices: ["two"] as const };
	const selected = defineCommand("app").flags({ value: choices });
	// @ts-expect-error -- a union of definitions cannot prove one choice member
	void run(selected, [], { flags: { value: "one" } });
}

function _possiblyRequiredVariadic(required: true | undefined, defaultValue: string | undefined) {
	const app = defineCommand("app").args({
		name: "values",
		type: "string",
		variadic: true,
		required,
	});
	// @ts-expect-error -- possible required variadic must supply an occurrence
	void run(app, [], { args: { values: [] } });
	const maybeDefault = defineCommand("app").args({
		name: "values",
		type: "string",
		variadic: true,
		required: true,
		default: defaultValue,
	});
	// @ts-expect-error -- a possibly absent variadic default cannot establish an occurrence
	void run(maybeDefault, [], { args: { values: [] } });
}

function _openInheritedFlags(global: boolean) {
	const owner = defineContext("owner")
		.flags({ token: { type: "string", required: true } })
		.setup(() => 1);
	const providers = [owner()];
	const child = defineCommand("child").add(defineCommand("leaf").action(() => 1));
	const inherited = defineCommand("app")
		.provide(...providers)
		.add(child);
	void run(inherited, ["child"]);
	void run(inherited, ["child", "leaf"]);
	// @ts-expect-error -- reusable commands that do not use the Context do not parse its flags
	void run(inherited, ["child", "leaf"], { flags: { token: "ok" } });
	// Late providers likewise do not add flags to a command without a read.
	void run(
		defineCommand("app")
			.add(child)
			.provide(...providers),
		["child", "leaf"],
	);
	const scope = defineExtension("scope");
	const flags = { token: { type: "string", required: true } } as const;
	const ext = global ? scope.globalFlags(flags) : scope.flags(flags);
	const after = defineCommand("app").add(child).extend(ext);
	const before = defineCommand("app").extend(ext).add(child);
	void run(after, ["child", "leaf"]);
	void run(before, ["child", "leaf"]);
	void run(after, [], { flags: { token: "ok" } });
	void run(before, [], { flags: { token: "ok" } });
	void run(after, ["child", "leaf"], { flags: { token: "ok" } });
}

function _infiniteNames(
	name: `mode-${string}`,
	numeric: `${number}`,
	blank: `${string} `,
	mixed: "fixed" | `mode-${string}`,
	branded: string & { readonly brand: unique symbol },
) {
	defineCommand("app").flags({ [name]: { type: "string", required: true } });
	defineCommand(blank);
	defineCommand(name);
	defineCommand("app").flags({ [mixed]: { type: "string" } });
	defineCommand("app").flags({ [branded]: { type: "string" } });
	const flag = defineFlag({ type: "string", required: true });
	const flags = defineCommand("app").flags({ [name]: flag });
	void run(flags, []);
	void run(flags, [], { flags: { [name]: "ok" } });
	const args = defineCommand("app").args(defineArg(numeric, { type: "string", required: true }));
	void run(args, []);
	const command = defineCommand(name).args({ name: "value", type: "string", required: true });
	const tree = defineCommand("app").add(command);
	void run(tree, [name]);
	void run(tree, []);
	void run(tree, [name], { args: { value: "ok" } });
	const provider = defineContext(name).setup(() => 1);
	defineCommand("consumer").use(provider);
	const provided = defineCommand("app").provide(provider());
	provided.provide(defineContext("other").setup(() => 1)());
	void run(provided, []);
	const alias = defineFlag({ type: "string", aliases: [name] as const });
	const aliased = defineCommand("app").flags({ safe: alias });
	void run(aliased, [], { flags: { safe: "ok" } });
	aliased.flags({ other: { type: "boolean" } });
	const ext = defineExtension("infinite-global").globalFlags({ [name]: flag });
	const extended = defineCommand("app").add(defineCommand("child")).extend(ext);
	void run(extended, ["child"]);
	const replacement = defineCommand("app")
		.add(defineCommand("known"))
		.extend(defineExtension("open-replacement").add(command));
	void run(replacement, [name]);
}

function _finiteAndConditionalNames(name: `mode-${"a" | "b"}`) {
	const flag = defineFlag({ type: "string", required: true });
	const arg = defineArg(name, { type: "string", required: true });
	const command = defineCommand(name);
	const provider = defineContext(name).setup(() => 1);
	void run(defineCommand("app").flags({ [name]: flag }), []);
	void run(defineCommand("app").args(arg), []);
	void run(defineCommand("app").add(command), [name]);
	void run(defineCommand("app").add(command), ["mode-a"]);
	defineCommand("app")
		.provide(provider())
		.provide(defineContext("other").setup(() => 1)());
	void run(defineCommand("app").flags({ "mode-a": defineFlag({ type: "string" }) }), []);
	void run(
		defineCommand("app").flags({
			mode: defineFlag({ type: "string", choices: ["mode-a", "mode-b"] }),
		}),
		[],
		{ flags: { mode: name } },
	);
	// Fixed finite spellings retain ordinary proof.
	const alias = "mode-a";
	void defineCommand("app").flags({ safe: defineFlag({ type: "boolean", aliases: [alias] }) });
}

function _conditionalArgumentTuples(condition: boolean) {
	const a = defineArg("a", { type: "string", required: true });
	const b = defineArg("b", { type: "string", required: true });
	const definitions = condition ? ([a] as const) : ([b] as const);
	const app = defineCommand("app").args(...definitions);
	void run(app, []);
	void run(app, [], { args: { a: "ok" } });
	type Input = RunInput<CommandShape<typeof definitions>>;
	// @ts-expect-error -- exported input types must not collapse disjoint required keys to empty
	const _input: Input = {};
	type Args = InputArgs<typeof definitions>;
	// @ts-expect-error -- the public positional input contract retains conditional uncertainty
	const _args: Args = {};
	void run(app, [], { args: condition ? { a: "ok" } : { b: "ok" } });
	const tree = defineCommand("app")
		.flags({ root: { type: "string", required: true } })
		.add(defineCommand("safe").action(() => "safe" as const))
		.add(defineCommand("conditional").args(...definitions));
	void run(tree, [], { flags: { root: "ok" } });
	// @ts-expect-error -- independent root requiredness survives the conditional child
	void run(tree, []);
	const safe = run(tree, ["safe"]);
	type _safe = Expect<Equal<typeof safe, Promise<RunOutcome<"safe">>>>;
	void run(tree, ["conditional"]);
	void run(tree, ["conditional"], { args: condition ? { a: "ok" } : { b: "ok" } });
}

function _templateChoiceMembers(choice: `mode-${string}`, numeric: `${number}`) {
	const choices = [choice] as const;
	const flag = defineFlag({ type: "string", choices });
	const app = defineCommand("app").flags({ mode: flag });
	// A template choice types input as its template; the runtime checks the actual member.
	void run(app, [], { flags: { mode: "mode-other" } });
	void run(app, [], { flags: { mode: choice } });
	void run(app, []);
	// @ts-expect-error -- outside the template
	void run(app, [], { flags: { mode: "other" } });
	type Input = InputFlags<{
		mode: { type: "string"; choices: typeof choices };
	}>;
	type _input = Expect<Equal<Input["mode"], `mode-${string}` | undefined>>;
	defineFlag({ type: "string", choices, default: "mode-other" });
	defineArg("mode", { type: "string", choices, default: "mode-other" });
	const args = defineCommand("app").args(defineArg("mode", { type: "string", choices: [numeric] }));
	void run(args, [], { args: { mode: "123" } });
	// @ts-expect-error -- not a numeric string
	void run(args, [], { args: { mode: "abc" } });
	void run(
		defineCommand("app").flags({
			mode: defineFlag({ type: "string", choices: ["mode-a", "mode-b"] }),
		}),
		[],
		{ flags: { mode: "mode-b" } },
	);
}

function _disjointOpenProviderFlags(condition: boolean) {
	const a = defineContext("a")
		.flags({ a: { type: "string", required: true } })
		.setup(() => 1);
	const b = defineContext("b")
		.flags({ b: { type: "string", required: true } })
		.setup(() => 1);
	const providers = condition ? [a()] : [b()];
	const child = defineCommand("child");
	const app = defineCommand("app")
		.provide(...providers)
		.add(child);
	void run(app, ["child"]);
	void run(app, []);
	const ext = defineExtension("disjoint-owned").provide(...providers);
	void run(defineCommand("app").add(child).extend(ext), ["child"]);
}

function _localTemplateFlags(name: `mode-${string}`) {
	const ext = defineExtension("local-template").flags({
		[name]: { type: "string", required: true },
	});
	const child = defineCommand("child").action(() => "safe" as const);
	// A local contribution cannot affect either child attachment order.
	void run(defineCommand("app").add(child).extend(ext), ["child"]);
	void run(defineCommand("app").extend(ext).add(child), ["child"]);
}

function _templateSpellingEntryPoints(
	name: `mode-${string}`,
	numeric: `${number}`,
	branded: "mode-known" & { readonly brand: unique symbol },
) {
	defineCommand("app").flags({ [name]: { type: "string" } });
	defineCommand("app").args({ name: numeric, type: "string" });
	defineArg(branded, { type: "string" });
	defineFlag({ type: "string", aliases: [name] });
	defineCommand("safe", { aliases: [name] });
	const command = defineCommand("safe", { aliases: [name] as const }).args({
		name: "value",
		type: "string",
		required: true,
	});
	const app = defineCommand("app").add(command);
	void run(app, ["safe"], { args: { value: "ok" } });
	// @ts-expect-error -- known canonical requirements remain known despite open aliases
	void run(app, ["safe"]);
	// @ts-expect-error -- an alias known only by its template is no typed path; the name is
	void run(app, ["mode-other"]);
	const inline = defineCommand("app").add(defineCommand(name));
	void run(inline, ["mode-other"]);
	type Flags = InputFlags<Record<`mode-${string}`, { type: "string"; required: true }>>;
	const _flags: Flags = {};
	type Args = InputArgs<readonly [{ name: `${number}`; type: "string"; required: true }]>;
	// @ts-expect-error -- exported positional inputs also need finite identities
	const _args: Args = {};
}

function _uncertainPositionalKind(type: "string" | "number", condition: boolean) {
	const root = defineCommand("app").args({ name: "value", type, required: true });
	// @ts-expect-error -- either actual kind can reject a number
	void run(root, [], { args: { value: 42 } });
	// @ts-expect-error -- either actual kind can reject a string
	void run(root, [], { args: { value: "text" } });
	const child = defineCommand("child").args({ name: "value", type, required: true });
	// @ts-expect-error -- descendants retain the same uncertain input kind
	void run(defineCommand("app").add(child), ["child"], { args: { value: 42 } });
	const arg = defineArg("value", { type, required: true });
	// @ts-expect-error -- checked local definitions do not prove a future supplied kind
	void run(defineCommand("app").args(arg), [], { args: { value: 42 } });
	const conditional = defineArg(
		"value",
		condition ? { type: "string", required: true } : { type: "number", required: true },
	);
	// @ts-expect-error -- definition unions cannot distribute into permissive value unions
	void run(defineCommand("app").args(conditional), [], { args: { value: 42 } });
	const _input: InputArgs<readonly [{ name: "value"; type: typeof type; required: true }]> = {
		// @ts-expect-error -- exported inputs retain discriminator uncertainty
		value: 42,
	};
	void run(defineCommand("optional").args({ name: "value", type }), []);
	void run(defineCommand("stable").args({ name: "value", type: "number", required: true }), [], {
		args: { value: 42 },
	});
}

function _conditionalExportedFlags() {
	type Flags =
		| { a: { type: "string"; required: true } }
		| { b: { type: "string"; required: true } };
	// @ts-expect-error -- no actual branch has an empty required flag record
	const _flags: InputFlags<Flags> = {};
	// @ts-expect-error -- a conditional record cannot certify either supplied branch
	const _partial: InputFlags<Flags> = { a: "value" };
	// @ts-expect-error -- exported run inputs must not turn disjoint keys into empty proof
	const _input: RunInput<CommandShape<[], Flags, {}, void>> = {};
	// oxlint-disable-next-line typescript/no-generated-empty-object-type -- an empty flags definition takes an empty input
	const _empty: InputFlags<{}> = {};
	const _optional: InputFlags<{ a: { type: "string" } }> = {};
	const _required: InputFlags<{ a: { type: "string"; required: true } }> = { a: "value" };
}

function _conditionalDefinitionKinds() {
	type Definition =
		| { name: "value"; type: "string"; required: true }
		| { name: "value"; type: "number"; required: true };
	// @ts-expect-error -- a definition union cannot distribute before input-kind proof
	const _args: InputArgs<readonly [Definition]> = { value: 42 };
	// @ts-expect-error -- the same uncertainty applies within one known flag key
	const _flags: InputFlags<{ value: Definition }> = { value: 42 };
}

function _conditionalLocalHelperProof(condition: boolean) {
	const required: { type: "string"; required: true } | { type: "string" } = condition
		? { type: "string", required: true }
		: { type: "string" };
	const flag = defineFlag(required);
	const app = defineCommand("app").flags({ mode: flag });
	// @ts-expect-error A conditional helper cannot erase a possible requirement.
	void run(app, []);
	// @ts-expect-error -- a conditional helper does not prove supplied value compatibility
	void run(app, [], { flags: { mode: "value" } });
	const arg = defineArg("mode", required);
	// @ts-expect-error The same proof must survive argument normalization.
	void run(defineCommand("app").args(arg), []);
	const child = defineCommand("child").flags({ mode: flag });
	// @ts-expect-error Checked descendants retain conditional helper uncertainty.
	void run(defineCommand("app").add(child), ["child"]);

	const boolean: { type: "boolean"; negatable: true } | { type: "boolean" } = condition
		? { type: "boolean", negatable: true }
		: { type: "boolean" };
	const toggle = defineFlag(boolean);
	// @ts-expect-error A conditional helper does not prove supplied value compatibility.
	void run(defineCommand("app").flags({ toggle }), [], { flags: { toggle: false } });

	const parsed: { type: "string"; parse: (raw: string) => number } | { type: "string" } = condition
		? { type: "string", parse: Number }
		: { type: "string" };
	const value = defineFlag(parsed);
	const argument = defineArg("value", parsed);
	type ParsedDefinition =
		| Readonly<{ name: "value"; type: "string"; parse: (raw: string) => number }>
		| Readonly<{ name: "value"; type: "string" }>;
	type _parsedFlag = Expect<
		Equal<
			typeof value,
			Readonly<{ type: "string"; parse: (raw: string) => number }> | Readonly<{ type: "string" }>
		>
	>;
	type _parsedArg = Expect<Equal<typeof argument, ParsedDefinition>>;
	defineCommand("app")
		.flags({ value })
		.action(({ flags }) => {
			// @ts-expect-error A conditional parser may return a number.
			flags.value?.toUpperCase();
		});
	defineCommand("app")
		.args(argument)
		.action(({ args }) => {
			// @ts-expect-error An open argument attachment cannot promise a string output.
			args.value?.toUpperCase();
		});
	type _flag = Expect<
		Equal<typeof flag, Readonly<{ type: "string"; required: true }> | Readonly<{ type: "string" }>>
	>;
	const defaults: { type: "string"; default: "a" } | { type: "string"; default: "b" } = condition
		? { type: "string", default: "a" }
		: { type: "string", default: "b" };
	const defaulted = defineFlag(defaults);
	type _defaults = Expect<Equal<typeof defaulted.default, "a" | "b">>;
	// @ts-expect-error Normalized helper fields remain readonly in every branch.
	defaulted.default = "a";
}

function _conditionalExportedDefinitionProof() {
	type Choice =
		| { type: "string"; choices: readonly ["a"]; required: true }
		| { type: "string"; choices: readonly ["b"]; required: true };
	// @ts-expect-error Same-kind alternatives do not prove membership in the actual choices.
	const _flags: InputFlags<{ mode: Choice }> = { mode: "a" };
	// @ts-expect-error Exported arguments preserve the same membership obligation.
	const _args: InputArgs<readonly [Choice & { name: "mode" }]> = { mode: "a" };
	type Required = { type: "string"; required: true } | { type: "string" };
	// @ts-expect-error One alternative requires supplied input.
	const _missing: InputFlags<{ mode: Required }> = {};
	// @ts-expect-error Optional metadata must not turn a possibly-required key into an optional never field.
	const _optionalMetadata: InputFlags<{
		mode: { type: "string"; required?: true } | { type: "string" };
	}> = {};
	// @ts-expect-error A possibly absent default cannot discharge the required branch.
	const _absentDefault: InputFlags<{
		mode: { type: "string"; required: true; default?: string } | { type: "string" };
	}> = {};
	type Boolean = { type: "boolean"; negatable: true } | { type: "boolean" };
	// @ts-expect-error Same-kind definition alternatives prove no supplied value.
	const _toggle: InputFlags<{ toggle: Boolean }> = { toggle: false };
	const _omitted: InputFlags<{ toggle: Boolean; stable: { type: "number" } }> = { stable: 1 };
	type Defaulted = { type: "string"; required: true; default: string } | { type: "string" };
	const _defaults: InputFlags<{ mode: Defaulted }> = {};
	const _defaultArgs: InputArgs<readonly [Defaulted & { name: "mode" }]> = {};
	const _allDefaults: InputFlags<{
		mode:
			| { type: "string"; required: true; default: "a" }
			| { type: "string"; required: true; default: "b" };
	}> = {};
	const _optionalArgs: InputArgs<
		readonly [
			| { name: "mode"; type: "string"; choices: readonly ["a"] }
			| { name: "mode"; type: "string"; choices: readonly ["b"] },
		]
	> = {};
}

function _conditionalOccurrenceDoesNotWrapMissingProof() {
	type Flag = { type: "string"; multiple: true } | { type: "string" };
	// @ts-expect-error Empty arrays are not accepted by the scalar alternative.
	const _flag: InputFlags<{ value: Flag }> = { value: [] };
	type Arg = { name: "value"; type: "string"; variadic: true } | { name: "value"; type: "string" };
	// @ts-expect-error Occurrence wrapping cannot turn missing value proof into never[].
	const _arg: InputArgs<readonly [Arg]> = { value: [] };
	const _omittedFlag: InputFlags<{ value: Flag; stable: { type: "boolean" } }> = { stable: true };
	const _omittedArg: InputArgs<readonly [Arg]> = {};
}

function _conditionalHelperReadonlyCollections(condition: boolean) {
	const definition:
		| { type: "string"; multiple: true; aliases: ["m"]; choices: ["a"]; default: ["a"] }
		| { type: "string" } = condition
		? { type: "string", multiple: true, aliases: ["m"], choices: ["a"], default: ["a"] }
		: { type: "string" };
	const flag = defineFlag(definition);
	type _normalized = Expect<
		Equal<
			typeof flag,
			| Readonly<{
					type: "string";
					multiple: true;
					aliases: readonly ["m"];
					choices: readonly ["a"];
					default: readonly ["a"];
			  }>
			| Readonly<{ type: "string" }>
		>
	>;
	const payload = { value: 1 };
	const json: { type: "json"; default: typeof payload } | { type: "json" } = condition
		? { type: "json", default: payload }
		: { type: "json" };
	const data = defineFlag(json);
	if ("default" in data) {
		data.default.value = 2;
	} // Payload mutability is not definition proof.
}

function _openProviderNamespace() {
	// The `ExtensionFactory` JSDoc's open provider form is writable from the package entry.
	const logger = defineContext("logger").setup(() => "logger");
	const _optionalLogger: ExtensionFactory<
		[enabled: boolean],
		{},
		ReadonlyArray<AnyContextInstance>
	> = defineExtension("test:open-providers").factory((extension, enabled: boolean) =>
		enabled ? extension.provide(logger()) : extension,
	);
}
