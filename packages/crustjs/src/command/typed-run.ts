import type { JsonCompatible, JsonValue } from "@crustjs/utils/json";

import type { ContextValue } from "../api/context.ts";
import type { Diagnostic } from "../diagnostic.ts";
import type {
	ArgsDef,
	FlagsDef,
	InputArgs,
	InputFlags,
	InvocationOptions,
	RunInputPayload,
	NoKeys,
} from "../types.ts";
import type { IsStaticTuple, KeysOfAnyBranch } from "../validation/shared.ts";

export declare const commandProviders: unique symbol;
declare const commandEvents: unique symbol;
export declare const commandNeeds: unique symbol;
export declare const commandScope: unique symbol;
export declare const commandMetadata: unique symbol;

/** Compile-time description of one command's programmatic input and action result. */
export interface CommandShape<
	A extends ArgsDef = ArgsDef,
	F extends FlagsDef = FlagsDef,
	Children extends object = NoKeys,
	Result = unknown,
	Providers extends Record<string, ContextValue> = Record<string, ContextValue>,
	Events extends ReadonlyArray<unknown> | undefined = ReadonlyArray<unknown> | undefined,
	Needs extends object = NoKeys,
	Scope extends object = NoKeys,
	Meta = unknown,
> {
	readonly [commandProviders]?: Providers;
	// Optional so hand-written shapes stay valid. A method parameter is compared bivariantly, so
	// an annotated shape that leaves Events open still matches a definition's exact Events.
	[commandEvents]?(events: Events): void;
	/** Unsatisfied Contexts carried up to the nearest provider, for entry diagnostics. */
	readonly [commandNeeds]?: Needs;
	/** Context reads and setup dependencies that depend on the command's placement. */
	readonly [commandScope]?: Scope;
	/** Command metadata retained for definition key checks at entry. */
	readonly [commandMetadata]?: Meta;
	readonly args: A;
	readonly flags: F;
	readonly children: Children;
	readonly result: Result;
}

/**
 * The values a command's async generator action yields, or `undefined` for any other command
 * (and for shapes that do not declare them).
 */
type ShapeEvents<Shape> = typeof commandEvents extends keyof Shape
	? Shape extends {
			[commandEvents]?(events: infer Events extends ReadonlyArray<unknown> | undefined): void;
		}
		? Events
		: undefined
	: undefined;

/** One value a command's async generator action yields; `unknown` for any other command. */
export type ShapeEvent<Shape> = [Exclude<ShapeEvents<Shape>, undefined>] extends [
	ReadonlyArray<infer Event>,
]
	? Event
	: unknown;

// A generator action always reports `events` on completion; an unknown command may or may not.
type CompletedEvents<Events extends ReadonlyArray<unknown> | undefined> = [Events] extends [
	undefined,
]
	? unknown
	: undefined extends Events
		? { readonly events?: Exclude<Events, undefined> }
		: // `Exclude` changes nothing here, but lets a generic outcome's `events` (as in an overload
			// of `run()`) match an open one's `events?` under `exactOptionalPropertyTypes`.
			{ readonly events: Exclude<Events, undefined> };

type FailedEvents<Events extends ReadonlyArray<unknown> | undefined> = [Events] extends [undefined]
	? unknown
	: { readonly events?: Exclude<Events, undefined> };

/**
 * Captured invocation after lifecycle cleanup. `Events` types the values an async generator
 * action yields (`undefined`, the default, for any other command): `completed` always carries
 * them as `events`, and `failed` does once the generator started.
 */
export type RunOutcome<Result, Events extends ReadonlyArray<unknown> | undefined = undefined> = {
	readonly stdout: string;
	readonly stderr: string;
	/** Advisories in reporting order, including those reported during cleanup. */
	readonly diagnostics: ReadonlyArray<Diagnostic>;
	/**
	 * The exit code `execute()` would end with. A completed action's explicit code wins over
	 * an `onResult` default, otherwise `0`. A handled invocation exits `0`. A failure uses the
	 * thrown value's integer `exitCode` from 1 to 255, `2` for a `PARSE`, `VALIDATION`, or
	 * `COMMAND_NOT_FOUND` error, `130` for cancellation, else `1`.
	 */
	readonly exitCode: number;
} & (
	| ({ readonly status: "completed"; readonly result: Result } & CompletedEvents<Events>)
	| { readonly status: "handled"; readonly by: string }
	| ({ readonly status: "failed"; readonly error: unknown } & FailedEvents<Events>)
);

/** The {@link RunOutcome} of a command shape. */
// A resolved conditional shows in hovers as the `RunOutcome<…>` it resolves to; a plain alias
// would show as `ShapeRunOutcome<…>` with the whole command shape spelled out.
export type ShapeRunOutcome<Shape extends CommandShape> = [Shape] extends [CommandShape]
	? RunOutcome<Shape["result"], ShapeEvents<Shape>>
	: never;

/** Compile-time command tree accumulated by `.add()`. */
export type CommandTree = Record<string, CommandShape>;

/** Every valid path through a command tree, including the root path (`[]`). */
export type CommandPath<
	Tree extends object,
	Depth extends ReadonlyArray<unknown> = readonly [],
	// TypeScript's instantiation limit is lower than the runtime tree limit; paths deeper than
	// 15 remain callable as strings rather than making otherwise valid large applications fail TS2589.
> = Depth["length"] extends 15
	? ReadonlyArray<string>
	: string extends keyof Tree
		? ReadonlyArray<string>
		: | readonly []
			| {
					[K in keyof Tree & string]: Tree[K] extends CommandShape
						? readonly [K, ...CommandPath<Tree[K]["children"], readonly [...Depth, unknown]>]
						: never;
			  }[keyof Tree & string];

// Editors complete path elements from this type instantiated with the partial literal being
// typed (e.g. `["remote", ""]`), so an unknown literal path must resolve to the commands under
// its longest valid prefix rather than `never` or the whole union.
// Walks the tree by key: relating each prefix against the whole CommandPath union fails TS2590
// on large applications.
type CommandPathContinuations<
	Path extends ReadonlyArray<string>,
	Tree extends object,
> = Path extends readonly [infer Head extends string, ...infer Tail extends ReadonlyArray<string>]
	? Head extends keyof Tree
		? Tree[Head] extends CommandShape
			? readonly [Head, ...CommandPathContinuations<Tail, Tree[Head]["children"]>]
			: never
		: CommandPath<Tree>
	: CommandPath<Tree>;

// Whether `Path` is one of `CommandPath<Tree>`, answered by stepping through the tree: building
// that union to relate one path against it costs every path of the application on each call.
// `Child` is inferred because a second `Tree[Head]` costs one instantiation per sibling command on
// each path.
type PathInTree<
	Path extends ReadonlyArray<string>,
	Tree extends object,
	Depth extends ReadonlyArray<unknown> = readonly [],
> = Depth["length"] extends 15
	? true
	: string extends keyof Tree
		? true
		: Path extends readonly [infer Head extends string, ...infer Tail extends ReadonlyArray<string>]
			? Head extends keyof Tree
				? Tree[Head] extends infer Child extends CommandShape
					? PathInTree<Tail, Child["children"], readonly [...Depth, unknown]>
					: false
				: false
			: true;

export type KnownCommandPath<
	Path extends ReadonlyArray<string>,
	Tree extends object,
> = string extends keyof Tree
	? Path
	: IsStaticTuple<Path> extends true
		? string extends Path[number]
			? never
			: PathInTree<Path, Tree> extends true
				? Path
				: CommandPathContinuations<Path, Tree>
		: // An uninferred path (`at(|)`) shows every command; union paths stay rejected.
			number extends Path["length"]
			? CommandPath<Tree>
			: never;

/** Resolve the command shape at a typed path. */
export type CommandShapeAt<
	Shape extends CommandShape,
	Path extends ReadonlyArray<string>,
> = Path extends readonly [infer Head, ...infer Tail extends ReadonlyArray<string>]
	? Head extends keyof Shape["children"]
		? Shape["children"][Head] extends infer Child extends CommandShape
			? CommandShapeAt<Child, Tail>
			: never
		: // A non-literal segment (e.g. a hand-annotated `[string, ...string[]]`
			// tuple) selects a statically unknowable command, not no command. So does any
			// segment below an open entry (plain `CommandShape`, e.g. widened by a runtime-only
			// Extension command name): its `children` has no keys only because the types can't see them.
			// Matched on args and result because global flags rewrite its `flags`.
			string extends Head
			? CommandShape
			: [ArgsDef, unknown] extends [Shape["args"], Shape["result"]]
				? CommandShape
				: never
	: Path extends readonly []
		? Shape
		: // A tail widened past the CommandPath depth cap selects a statically
			// unknowable command, so the shape (and its result) widens too.
			CommandShape;

type RunSection<Name extends string, Values> = keyof Values extends never
	? NoKeys
	: NoKeys extends Values
		? { [K in Name]?: Values | undefined }
		: { [K in Name]: Values };

/** Structured values bound directly against the selected command's definitions; no argv is produced. */
export type RunInput<Shape extends CommandShape> = [keyof RunSections<Shape>] extends [never]
	? // A bare `NoKeys` would accept any value, primitives included.
		Record<string, undefined>
	: RunSections<Shape>;

type RunSections<Shape extends CommandShape> = RunSection<
	"args",
	ArgsDef extends Shape["args"] ? NonNullable<RunInputPayload["args"]> : InputArgs<Shape["args"]>
> &
	RunSection<
		"flags",
		// A closed set of conditional flags can also accept FlagsDef.
		[FlagsDef, string] extends [Shape["flags"], keyof Shape["flags"]]
			? NonNullable<RunInputPayload["flags"]>
			: InputFlags<Shape["flags"]>
	>;

// Check each prefix separately so JSON compatibility cannot recombine positional branches.
type CompatibleRunValue<Expected, Actual> = Actual extends Expected
	? Actual extends object
		? Expected extends unknown
			? Actual extends Expected
				? Actual & { [K in Exclude<keyof Actual, keyof Expected>]: never } & {
						[K in keyof Actual & keyof Expected]: CompatibleRunValue<Expected[K], Actual[K]>;
					}
				: never
			: never
		: Actual
	: JsonValue extends Expected
		? Actual extends JsonCompatible<Actual>
			? Actual
			: never
		: Expected extends unknown
			? CompatibleRunBranch<Expected, Actual>
			: never;

type CompatibleRunBranch<Expected, Actual> = Actual extends Expected
	? Actual
	: Expected extends ReadonlyArray<infer Item>
		? JsonValue extends Item
			? Actual extends (
					Expected extends readonly [unknown, ...Array<unknown>]
						? readonly [unknown, ...Array<unknown>]
						: ReadonlyArray<unknown>
				)
				? Actual extends JsonCompatible<Actual>
					? Actual
					: never
				: never
			: never
		: Actual extends object
			? string extends keyof Expected
				? {
						[K in keyof Actual]: CompatibleRunValue<
							Exclude<Expected[K & keyof Expected], undefined>,
							Actual[K]
						>;
					}
				: {
						[K in keyof Expected]: K extends keyof Actual
							? CompatibleRunValue<Exclude<Expected[K], undefined>, Actual[K]>
							: Expected[K];
					} & { [K in Exclude<keyof Actual, keyof Expected>]: never }
			: never;

export type CompatibleRunInput<Shape extends CommandShape, Input> = [
	InvalidRunInput<Shape, Input>,
] extends [never]
	? CompatibleRunValue<RunInput<Shape>, Input>
	: never;

export type RunInputArguments<Shape extends CommandShape> =
	NoKeys extends RunInput<Shape>
		? readonly [input?: RunInput<Shape>]
		: readonly [input: RunInput<Shape>];

export type RunArguments<Shape extends CommandShape> = readonly [
	...RunInputArguments<Shape>,
	options?: InvocationOptions<ShapeEvent<Shape>>,
];

// Distribute before collecting keys: keyof a union hides keys unique to one branch.
// Dynamic keys are checked at runtime; undefined values count as omitted.
type ExtraRunKeys<Actual, Known> = Actual extends unknown
	? keyof {
			[
				K in keyof Actual as string extends K
					? never
					: number extends K
						? never
						: K extends Known
							? never
							: Actual[K] extends undefined
								? never
								: K
			]: never;
		}
	: never;

type UnknownRunKeys<Actual, Known> = { [K in ExtraRunKeys<Actual, Known>]?: never };

// Excess-property checks only reach fresh object literals. Closing the keys of the inferred
// input, per union member, also rejects unknown keys in inputs held in variables.
type ClosedRunInput<Shape extends CommandShape, Input> = Input extends unknown
	? UnknownRunKeys<Input, keyof RunInput<Shape>> & {
			[K in keyof Input as K extends ("args" | "flags") & keyof RunInput<Shape> ? K : never]:
				| UnknownRunKeys<
						NonNullable<Input[K]>,
						KeysOfAnyBranch<NonNullable<RunInput<Shape>[K & keyof RunInput<Shape>]>>
				  >
				// An optional section may hold `undefined`, which `RunInput` accepts.
				| undefined;
		}
	: never;

// Check each member separately: structural assignability to a valid sibling can hide extra keys.
type InvalidRunInput<Shape extends CommandShape, Input> = Input extends undefined
	? never
	: Input extends ClosedRunInput<Shape, Input>
		? never
		: Input;

// Keep Input inferable on failure. A union of per-branch errors can match a different branch.
export type CheckedRunInput<Shape extends CommandShape, Input> = [
	InvalidRunInput<Shape, Input>,
] extends [never]
	? RunInputArguments<Shape>[0]
	: Input & { readonly FIX_UNKNOWN_INPUT: never };

// `undefined` input stands for omitted input, so only a command that requires nothing accepts it.
export type OmittableRunInput<Shape extends CommandShape> =
	NoKeys extends RunInput<Shape> ? undefined : never;

// A path-only call has no input to infer from, so requiredness is checked on the command itself.
// An unknown path selects no command (`never`); leave that error to the path parameter.
export type RunWithoutInputThis<Shape extends CommandShape, This> = [Shape] extends [never]
	? This
	: NoKeys extends RunInput<Shape>
		? This
		: This & { readonly FIX_MISSING_INPUT: "Pass the command's required arguments or flags" };

/**
 * Typed invoker bound to one command in an app, returned by {@link at}.
 *
 * `run` accepts the same structured input and options as `run` with the
 * path already applied, so a handle can be re-exported as a plain typed function.
 */
export interface CommandHandle<Shape extends CommandShape> {
	/** The typed path this handle was created with (`[]` selects the root). */
	readonly path: ReadonlyArray<string>;
	run(this: RunWithoutInputThis<Shape, unknown>): Promise<ShapeRunOutcome<Shape>>;
	run<const Input extends RunInput<Shape> | OmittableRunInput<Shape> = RunInput<Shape>>(
		input: CheckedRunInput<Shape, Input>,
		options?: InvocationOptions<ShapeEvent<Shape>>,
	): Promise<ShapeRunOutcome<Shape>>;
	run<const Input>(
		input: Input,
		...validation: [Input] extends [CompatibleRunInput<Shape, Input>]
			? readonly [options?: InvocationOptions<ShapeEvent<Shape>>]
			: readonly [invalidInput: never]
	): Promise<ShapeRunOutcome<Shape>>;
}
