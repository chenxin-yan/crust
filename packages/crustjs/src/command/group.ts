import type { FlagRecordErrors, FlagsInput, DefinedFlags } from "../validation/flags.brands.ts";
import type {
	AnyBuilder,
	AfterFlags,
	AfterAdd,
	DefinitionDescendantValuesBrand,
	ValidateAddedDeps,
	BuilderState,
	StateReceiver,
	ExplicitTypeArgumentsError,
} from "./crust-types.ts";
import type { AnyCommandDefinition, ChildCommandDefinition } from "./crust.ts";
import type { CommandGroup } from "./snapshot.ts";

/** What a `.group()` block receives: its first call makes it a command group or a flag group. */
export interface GroupBuilder<State> extends CommandGroupBuilder<State> {
	/** Define local flags listed under this group's heading; see `.flags()`. */
	flags<const F extends FlagsInput, S extends BuilderState = ExplicitTypeArgumentsError>(
		this: StateReceiver<S>,
		flags: F & FlagRecordErrors<F>,
	): FlagGroupBuilder<AfterFlags<S, DefinedFlags<F>>["_state"]>;
}

// A builder has `_state`, `add` and `flags` too; the brand keeps a block from returning one.
declare const groupHandleBrand: unique symbol;

/** A `.group()` block that registers commands; it takes no flags. */
export interface CommandGroupBuilder<State> {
	/** @internal */
	readonly [groupHandleBrand]: true;
	/** @internal */
	readonly _state: State;
	/** @internal */
	readonly _stateIn: (state: State) => void;
	/** Register command definitions listed under this group's heading; see `.add()`. */
	add<
		const Ds extends ReadonlyArray<ChildCommandDefinition> = never,
		S extends BuilderState = ExplicitTypeArgumentsError,
	>(
		this: StateReceiver<S>,
		...definitions: Ds &
			ValidateAddedDeps<S, Ds> &
			DefinitionDescendantValuesBrand<Ds, S["facts"]["demands"]>
	): CommandGroupBuilder<AfterAdd<S, Ds>["_state"]>;
}

/** A `.group()` block that defines flags; it takes no commands. */
export interface FlagGroupBuilder<State> {
	/** @internal */
	readonly [groupHandleBrand]: true;
	/** @internal */
	readonly _state: State;
	/** @internal */
	readonly _stateIn: (state: State) => void;
	/** Define more local flags listed under this group's heading; see `.flags()`. */
	flags<const F extends FlagsInput, S extends BuilderState = ExplicitTypeArgumentsError>(
		this: StateReceiver<S>,
		flags: F & FlagRecordErrors<F>,
	): FlagGroupBuilder<AfterFlags<S, DefinedFlags<F>>["_state"]>;
}

/**
 * The handles one `.group()` call created, each with its builder and what its block registered so
 * far; handles stay immutable, like builders. One table per call, so a handle from another block
 * is no key in it.
 */
export type GroupHandles = WeakMap<
	object,
	{ readonly builder: AnyBuilder; readonly group: CommandGroup }
>;

/** The runtime handle a `.group()` block receives; `GroupBuilder` adds the types. */
interface ErasedGroupHandle {
	add(...definitions: ReadonlyArray<AnyCommandDefinition>): ErasedGroupHandle;
	flags(record: FlagsInput): ErasedGroupHandle;
}

export function groupHandle(
	handles: GroupHandles,
	builder: AnyBuilder,
	group: CommandGroup,
): ErasedGroupHandle {
	const { title } = group;
	const commands = (next: AnyBuilder, names: ReadonlyArray<string>) =>
		groupHandle(
			handles,
			next,
			Object.freeze({
				title,
				commands: Object.freeze([...("commands" in group ? group.commands : []), ...names]),
			}),
		);
	const handle: ErasedGroupHandle = {
		add: (...definitions: ReadonlyArray<AnyCommandDefinition>) =>
			commands(
				builder.add(...definitions),
				definitions.map(({ name }) => name),
			),
		flags: (record: FlagsInput) =>
			groupHandle(
				handles,
				builder.flags(record),
				Object.freeze({
					title,
					flags: Object.freeze([...("flags" in group ? group.flags : []), ...Object.keys(record)]),
				}),
			),
	};
	handles.set(handle, { builder, group });
	return handle;
}
