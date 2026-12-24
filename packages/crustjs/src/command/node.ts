import type { AnyContextFactory, AnyContextInstance } from "../api/context.ts";
import type { ExtensionData } from "../api/extension.ts";
import { CrustError } from "../errors.ts";
import type { OutputSchema } from "../parsing/schema.ts";
import {
	flagSpellings,
	isFlagNegatable,
	flagTakesValue,
	normalizeFlag,
} from "../parsing/spellings.ts";
import type { FlagSpelling } from "../parsing/spellings.ts";
import type { ArgsDef, Awaitable, CommandMeta, FlagDef, FlagsDef } from "../types.ts";
import type { AnyCommandDefinition, CrustCommandContext } from "./crust.ts";
import type { ExtensionPlan } from "./extension-runtime.ts";
import type { CommandGroup } from "./snapshot.ts";

export const commandDefinitionInternal: unique symbol = Symbol.for("crust.commandDefinition");

/** Runtime-erased Command Action; typed builders and run() own the specific result contract. */
// oxlint-disable-next-line quality/no-unknown-returns -- One node type stores actions for every command; an action can return any value, including a promise or an async generator, and only the typed builder retains its result type.
export type CommandAction = (ctx: CrustCommandContext) => unknown;

export type CommandPrinter<
	Result = unknown,
	A extends ArgsDef = ArgsDef,
	F extends FlagsDef = FlagsDef,
> = (
	result: Result,
	context: Pick<CrustCommandContext<A, F>, "args" | "flags" | "stdout" | "rootCommand">,
) => Awaitable<string | void>;

/**
 * Internal representation of a single node in the command tree.
 *
 * Created for one placement of a command declaration; not part of the public API.
 * Each node carries its own local flags, the pre-computed effective
 * (Context-owned + local merged) flags, positional args, subcommands,
 * extensions, and the Command Action.
 */
export interface CommandNode {
	meta: CommandMeta;
	/** Hook plan shared by all descendants until the next Extension boundary. */
	plan?: ExtensionPlan;
	/** Flags defined directly on this command via `.flags()` */
	localFlags: FlagsDef;
	/** Flags owned by the Contexts in {@link flagContexts}, plus Extension flags once prepared */
	ownedFlags: FlagsDef;
	/**
	 * The flag-owning Contexts whose owned flags this command parses, by name, with the flag names
	 * installed for each: declared with `.use()` by this command or by an Extension hook,
	 * including transitive dependencies.
	 */
	flagContexts: ReadonlyMap<string, ReadonlyArray<string>>;
	/** Context-owned and local flags merged for parsing */
	effectiveFlags: FlagsDef;
	/** Prepared nodes only: the Extension declaring each Extension flag in {@link effectiveFlags}. */
	extensionFlags?: ReadonlyMap<string, string>;
	/** Flags local to an Extension attachment, which documentation lists as its own. */
	localExtensionFlags?: ReadonlySet<string> | undefined;
	/** Prepared nodes only: the Extension that contributed this command or its top-level ancestor. */
	extension?: string | undefined;
	/**
	 * Prepared nodes only: adds the Extensions' sections to the tree, if a built CLI left that
	 * for the first read of a command's documentation. Shared until the next Extension attachment.
	 */
	applySections?: (() => void) | undefined;
	/** Cached canonical/short/alias table for the effective flags. */
	flagSpellings: Map<string, FlagSpelling>;
	args: ArgsDef;
	/** Prepared children by parent edge. Builders keep their declarations in `addedChildren`. */
	children: ChildRegistry;
	/** Builder-stage children from `.add()`, newest first; cleared on preparation. */
	addedChildren?: AddedChild | undefined;
	/** Prepared supply, after resolving each name against the completed scopes on this path. */
	contexts: ReadonlyArray<AnyContextInstance>;
	/** Which effective providers a nearer Extension default may replace. */
	contextDefaults?: ReadonlySet<string>;
	/** Explicit providers declared on this command alone. */
	providedContexts: ReadonlyArray<AnyContextInstance>;
	/** Only the Contexts the action reads, including used Extensions' providers once prepared. */
	demands: ReadonlyArray<AnyContextFactory | AnyContextInstance>;
	/** Prepared hook demands; invocation overrides must also satisfy these. */
	hookContexts?: ReadonlyArray<AnyContextFactory>;
	/** An instance declares its own providers; a factory uses those of the installed Extension. */
	usedExtensions: ReadonlyArray<{
		readonly id: string;
		readonly provide?: ReadonlyArray<AnyContextInstance>;
	}>;
	/** Extensions registered via `.extend()`, in local registration order */
	extensions: ReadonlyArray<ExtensionData>;
	run?: CommandAction | undefined;
	print?: CommandPrinter;
	/** Schema from `.result()` that validates and transforms the action result, or only declares its type */
	outputSchema?: OutputSchema;
	/** Documentation headings from `.group()`, in code order */
	groups?: ReadonlyArray<CommandGroup>;
}

/**
 * Creates a new `CommandNode` with all fields initialized to defaults.
 *
 * @param name - The command name.
 * @returns A fresh `CommandNode` with empty flags, no args, no subcommands,
 *          no extensions, and no action.
 */
export function createCommandNode(name: string): CommandNode {
	return {
		meta: { name },
		localFlags: {},
		ownedFlags: {},
		flagContexts: new Map(),
		effectiveFlags: {},
		flagSpellings: new Map(),
		args: [],
		children: noChildren,
		contexts: [],
		providedContexts: [],
		demands: [],
		usedExtensions: [],
		extensions: [],
		run: undefined,
	};
}

function ownerSuffix(by: string | undefined): string {
	return by === undefined ? "" : ` of ${by}`;
}

/** Who declares the existing flag `name` on `node`, for collision messages; `undefined` for the command. */
function existingFlagOwner(node: CommandNode, name: string): string | undefined {
	const group = node.flagSpellings.get(name)?.group;
	if (group !== undefined) {
		return `exclusive group "${group}"${ownerSuffix(existingFlagOwner(node, group))}`;
	}
	if (Object.hasOwn(node.localFlags, name)) {
		return undefined;
	}
	for (const [context, flags] of node.flagContexts) {
		if (flags.includes(name)) {
			return `Context "${context}"`;
		}
	}
	const extension = node.extensionFlags?.get(name);
	return extension === undefined ? "a Context" : `Extension "${extension}"`;
}

/**
 * Register one effective flag and its source-owned state with a single collision policy.
 * `owner` names a Context that owns the flag, for the collision message.
 */
export function registerFlag(
	node: CommandNode,
	name: string,
	def: FlagDef,
	source: "local" | "owned",
	owner?: string,
	path: string = node.meta.name,
): void {
	// Shipped commands capture local flag definitions in .flags().
	const captured = typeof __CRUST_BUILT__ !== "undefined" ? source === "local" : false;
	if (!captured) {
		def = normalizeFlag(name, def);
	}

	if (typeof __CRUST_BUILT__ === "undefined") {
		// A group's name is no spelling, so effective flag names are checked too.
		const existingName = flagSpellings(name, def)
			.map((spelling) =>
				Object.hasOwn(node.effectiveFlags, spelling)
					? spelling
					: node.flagSpellings.get(spelling)?.canonicalName,
			)
			.find((existing) => existing !== undefined);
		if (existingName !== undefined) {
			const extension = node.extensionFlags?.get(name);
			const newOwner =
				source === "local"
					? undefined
					: (owner ?? (extension === undefined ? "a Context" : `Extension "${extension}"`));
			throw new CrustError(
				"DEFINITION",
				`Flag "${name}"${ownerSuffix(newOwner)} collides with existing flag "${existingName}"${ownerSuffix(existingFlagOwner(node, existingName))} on command "${path}"`,
				{ subject: "flag", name, reason: "flag-collision" },
			);
		}
	}

	(source === "local" ? node.localFlags : node.ownedFlags)[name] = def;
	node.effectiveFlags[name] = def;
	if (def.flags) {
		for (const [member, memberDef] of Object.entries(def.flags)) {
			registerSpellings(node, member, memberDef, name);
		}
	} else {
		registerSpellings(node, name, def);
	}
}

function registerSpellings(node: CommandNode, name: string, def: FlagDef, group?: string): void {
	const entry = {
		canonicalName: name,
		def,
		negatable: isFlagNegatable(def),
		...(group !== undefined && { group }),
	} as const;
	node.flagSpellings.set(name, { ...entry, kind: "canonical" });
	if (def.short !== undefined) {
		node.flagSpellings.set(def.short, { ...entry, kind: "short" });
	}
	for (const alias of def.aliases ?? []) {
		node.flagSpellings.set(alias, { ...entry, kind: "alias" });
	}
}

function describeTakesValue(takesValue: boolean): string {
	return takesValue ? "takes a value" : "takes no value";
}

/** Each flag spelling a command or its ancestors parse: whether it takes a value, and the nearest command path that parses it. */
export type FlagShapes = ReadonlyMap<
	string,
	{ readonly takesValue: boolean; readonly path: string }
>;

/**
 * Routing splits a flag typed before a subcommand name the way the command it was typed after
 * reads it, and hands it to the subcommand: a spelling reused below must take a value at both
 * levels or at neither. Returns the shapes `node`'s subcommands are checked against.
 */
export function checkReusedFlagShapes(
	node: CommandNode,
	path: string,
	ancestors: FlagShapes,
): FlagShapes {
	const shapes = new Map(ancestors);
	for (const [spelling, { canonicalName, def }] of node.flagSpellings) {
		const takesValue = flagTakesValue(def);
		const ancestor = ancestors.get(spelling);
		if (ancestor && ancestor.takesValue !== takesValue) {
			const flag = Array.from(spelling).length === 1 ? `-${spelling}` : `--${spelling}`;
			throw new CrustError(
				"DEFINITION",
				`Flag "${flag}" ${describeTakesValue(takesValue)} on command "${path}" but ${describeTakesValue(ancestor.takesValue)} on "${ancestor.path}"; a subcommand may reuse a parent's flag spelling only if both take a value or neither does`,
				{ subject: "flag", name: canonicalName, reason: "flag-shape-mismatch" },
			);
		}
		shapes.set(spelling, { takesValue, path });
	}
	return shapes;
}

/**
 * A persistent list cell: `.add()` prepends one per child instead of copying the
 * whole record, which made long `.add()` chains quadratic. Builders sharing a tail
 * stay independent because cells are never mutated.
 */
export interface AddedChild extends ChildEntry {
	readonly next: AddedChild | undefined;
}

/**
 * A child known by name and metadata before its node exists. `.add()` records
 * definitions this way so deferred bodies expand only when an invocation, snapshot, or
 * documentation pass first needs that command.
 */
export interface ChildEntry {
	readonly name: string;
	readonly meta: CommandMeta;
	/** The definition `.add()` or an Extension contributed the child from. */
	readonly definition: AnyCommandDefinition;
}

/** Definitions in insertion order, without expanding deferred bodies. */
export function childEntriesOf(node: Pick<CommandNode, "addedChildren">): Array<AddedChild> {
	const newestFirst: Array<AddedChild> = [];
	for (let cell = node.addedChildren; cell; cell = cell.next) {
		newestFirst.push(cell);
	}
	return newestFirst.toReversed();
}

/** One prepared parent's children. Only canonical names participate in ordered walks. */
interface ChildRegistry {
	readonly byName: ReadonlyMap<string, ChildEntry>;
	readonly byAlias: ReadonlyMap<string, ChildEntry> | undefined;
	readonly built: ReadonlyMap<ChildEntry, CommandNode>;
	readonly resolve: (entry: ChildEntry) => CommandNode;
}

/**
 * Reuse the declarations collected during installation. A single resolver and cache per
 * parent keep aliases on the same edge and the same definition under two parents distinct.
 */
export function childRegistry(
	byName: ReadonlyMap<string, ChildEntry>,
	prepare: (entry: ChildEntry) => CommandNode,
): ChildRegistry {
	let byAlias: Map<string, ChildEntry> | undefined;
	for (const entry of byName.values()) {
		for (const alias of entry.meta.aliases ?? []) {
			byAlias ??= new Map();
			if (!byAlias.has(alias)) {
				byAlias.set(alias, entry);
			}
		}
	}
	const built = new Map<ChildEntry, CommandNode>();
	return {
		byName,
		byAlias,
		built,
		resolve(entry) {
			let child = built.get(entry);
			if (!child) {
				child = prepare(entry);
				built.set(entry, child);
			}
			return child;
		},
	};
}

const noChildren = /* @__PURE__ */ childRegistry(new Map(), () => {
	throw new TypeError("Command has no children");
});

/**
 * Canonical names from `root` through the command added from `definition` (by identity),
 * shallowest first, then in insertion order; `undefined` when no command was added from it.
 * Check each parent as soon as it resolves so later siblings stay deferred.
 */
export function commandPathOf(
	root: CommandNode,
	definition: AnyCommandDefinition,
): readonly [string, ...Array<string>] | undefined {
	const { name } = definition;
	const hasTarget = (node: CommandNode) =>
		node.children.byName.get(name)?.definition === definition;
	if (hasTarget(root)) {
		return Object.freeze([root.meta.name, name]);
	}

	let level: Array<{ node: CommandNode; path: readonly [string, ...Array<string>] }> = [
		{ node: root, path: [root.meta.name] },
	];
	while (level.length > 0) {
		const next: typeof level = [];
		for (const { node, path } of level) {
			for (const entry of node.children.byName.values()) {
				const child = node.children.resolve(entry);
				if (child.children.byName.size === 0) {
					continue;
				}
				if (hasTarget(child)) {
					return Object.freeze([...path, entry.name, name]);
				}
				next.push({ node: child, path: [...path, entry.name] });
			}
		}
		level = next;
	}
	return undefined;
}
