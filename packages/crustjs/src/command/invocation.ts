import { contextRuntimeIn } from "../api/context-keys.ts";
import { extensionRuntimes } from "../api/extension-keys.ts";
import type { ExtensionData, OwnedKeyRegistration, OwnedKeyValidator } from "../api/extension.ts";
import { CrustError } from "../errors.ts";
import { rememberFlagEntries } from "../parsing/spellings.ts";
import type { ArgDef, CommandMeta, FlagDef } from "../types.ts";
import type { CrustCommandContext } from "./crust.ts";
import type { ExtensionPlan } from "./extension-runtime.ts";
import type { MaterializeCommandDefinition } from "./extensions-install.ts";
import { directOutput } from "./io.ts";
import {
	addedChildrenOf,
	checkReusedFlagShapes,
	childEntriesOf,
	cloneFlagRegistry,
	lazyChildRecord,
} from "./node.ts";
import type { ChildEntry, CommandNode, FlagShapes } from "./node.ts";
import {
	CORE_ARG_KEYS,
	CORE_COMMAND_KEYS,
	CORE_FLAG_KEYS,
	extraEntries,
	snapshotCommand,
} from "./snapshot.ts";
import type { CommandSnapshot } from "./snapshot.ts";

/**
 * Snapshot subprocess protocol used by first-party build tooling.
 *
 * When set to a non-empty file path, `execute(app)` prepares the command tree,
 * validates its documentation sections, optionally runs Extension build hooks when the
 * build output directory is set, writes its final JSON snapshot and Build Report, and exits
 * without dispatching a Command Action. In-process callers use `snapshot(app)`.
 *
 * Only source entries run by `crust build` honor it: finished Bun/Node bundles define
 * `__CRUST_BUILT__` and compile the protocol out.
 */
export const SNAPSHOT_PATH_ENV = "CRUST_INTERNAL_SNAPSHOT_PATH";

/** The original application, before Extensions and replacements are applied for a run. */
export interface Application {
	/** Only the app that produced the package snapshot owns the entry's files. */
	builtEntry?: string;
	readonly node: CommandNode;
	readonly materialize: MaterializeCommandDefinition;
}

// A spread loses both this protected member in TypeScript and the WeakMap registration at runtime.
export abstract class Builder {
	/** Clones share their original builder's lineage so a recipe cannot return a different builder. */
	protected lineage = {};
}

export interface RootBuilder extends Builder {
	readonly _types: { readonly caps: "app" };
}

export const applications: WeakMap<Builder | CrustCommandContext, Application> =
	/* @__PURE__ */ new WeakMap();

export function applicationOf(owner: Builder | CrustCommandContext): Application {
	const app = applications.get(owner);
	if (!app) {
		throw new TypeError("Expected an application or action context from this copy of crustjs");
	}
	return app;
}

/** Prepare a frozen Command Snapshot including all commands and Extension contributions without running actions. */
export async function snapshot(app: RootBuilder): Promise<CommandSnapshot> {
	const { node, materialize } = applicationOf(app);
	return snapshotCommand(prepareInvocation(node, materialize).rootNode);
}

/** One cloned, extension-applied, frozen command tree; children are prepared on first access. */
export interface PreparedInvocation {
	readonly rootNode: CommandNode;
	readonly extensions: ReadonlyArray<ExtensionData>;
	readonly plan: ExtensionPlan | undefined;
	readonly createOutput: typeof directOutput;
}

function freezeNode(node: CommandNode): void {
	rememberFlagEntries(node.effectiveFlags);
	if (typeof __CRUST_BUILT__ === "undefined") {
		Object.freeze(node);
		Object.freeze(node.localFlags);
		Object.freeze(node.ownedFlags);
		Object.freeze(node.effectiveFlags);
		// Section objects are already frozen during normalization.
		if (node.meta.sections) {
			Object.freeze(node.meta.sections);
		}
		Object.freeze(node.meta);
		Object.freeze(node.contexts);
		Object.freeze(node.extensions);
		Object.freeze(node.args);
	}
}

const preparedInvocations = /* @__PURE__ */ new WeakMap<CommandNode, PreparedInvocation>();

interface OwnedSurfaceEntry<Def> {
	readonly owners: Array<{ readonly extensionId: string; shared: boolean }>;
	readonly validators: Array<OwnedKeyValidator<Def>>;
}

interface OwnedKeyRegistry {
	readonly commands: ReadonlyMap<string, OwnedSurfaceEntry<CommandMeta>>;
	readonly args: ReadonlyMap<string, OwnedSurfaceEntry<ArgDef>>;
	readonly flags: ReadonlyMap<string, OwnedSurfaceEntry<FlagDef>>;
}

function collectSurface<Def>(
	extensions: ReadonlyArray<ExtensionData>,
	surface: "command" | "argument" | "flag",
	entriesOf: (extension: ExtensionData) => ReadonlyArray<OwnedKeyRegistration<Def>>,
): ReadonlyMap<string, OwnedSurfaceEntry<Def>> {
	const map = new Map<string, OwnedSurfaceEntry<Def>>();
	for (const extension of extensions) {
		for (const registration of entriesOf(extension)) {
			const existing = map.get(registration.key);
			if (!existing) {
				map.set(registration.key, {
					owners: [{ extensionId: extension.id, shared: registration.shared }],
					validators: registration.validate ? [registration.validate] : [],
				});
				continue;
			}
			const other = existing.owners.find((owner) => owner.extensionId !== extension.id);
			if (other && !(other.shared && registration.shared)) {
				throw new CrustError(
					"DEFINITION",
					`Extensions "${other.extensionId}" and "${extension.id}" both own ${surface} key "${registration.key}"`,
					{ subject: "extension", name: extension.id, reason: "duplicate-owner" },
				);
			}
			const own = existing.owners.find((owner) => owner.extensionId === extension.id);
			if (own) {
				// One exclusive claim makes the Extension's ownership exclusive, in either order.
				own.shared &&= registration.shared;
			} else {
				existing.owners.push({ extensionId: extension.id, shared: registration.shared });
			}
			if (registration.validate) {
				existing.validators.push(registration.validate);
			}
		}
	}
	return map;
}

function collectOwnedKeys(extensions: ReadonlyArray<ExtensionData>): OwnedKeyRegistry {
	return {
		commands: collectSurface(extensions, "command", (ext) => ext.owns.commands),
		args: collectSurface(extensions, "argument", (ext) => ext.owns.args),
		flags: collectSurface(extensions, "flag", (ext) => ext.owns.flags),
	};
}

/**
 * Reject a definition key Core does not read that no installed Extension owns on that surface,
 * and run any Extension-registered validator for owned keys present on the definition.
 */
function checkOwnedKeys(node: CommandNode, path: string, owned: OwnedKeyRegistry): void {
	const check = <Def extends ArgDef | FlagDef | CommandMeta>(
		definition: Def,
		core: ReadonlySet<string>,
		surface: ReadonlyMap<string, OwnedSurfaceEntry<Def>>,
		subject: "command" | "argument" | "flag",
		name: string,
		label: string,
		exclusiveGroup?: string,
	) => {
		for (const [key, value] of extraEntries(definition, core)) {
			if (value === undefined) {
				continue;
			}
			const entry = surface.get(key);
			if (!entry) {
				throw new CrustError(
					"DEFINITION",
					`${label} sets "${key}", which no installed Extension owns`,
					{ subject, name, reason: "unowned-key" },
				);
			}
			for (const validate of entry.validators) {
				validate({
					definition,
					key,
					name,
					commandPath: path,
					...(exclusiveGroup !== undefined && { exclusiveGroup }),
				});
			}
		}
	};
	check(
		node.meta,
		CORE_COMMAND_KEYS,
		owned.commands,
		"command",
		node.meta.name,
		`Command "${path}"`,
	);
	for (const def of node.args) {
		check(
			def,
			CORE_ARG_KEYS,
			owned.args,
			"argument",
			def.name,
			`Argument "<${def.name}>" of command "${path}"`,
		);
	}
	for (const [name, def] of Object.entries(node.effectiveFlags)) {
		check(def, CORE_FLAG_KEYS, owned.flags, "flag", name, `Flag "--${name}" of command "${path}"`);
		if (def.type === "exclusive") {
			for (const [member, memberDef] of Object.entries(def.flags)) {
				check(
					memberDef,
					CORE_FLAG_KEYS,
					owned.flags,
					"flag",
					member,
					`Flag "--${member}" of command "${path}"`,
					name,
				);
			}
		}
	}
}

/**
 * Clone the builder tree and apply the final Extension list: providers, commands,
 * and flags reach every command alike, whenever it was added. Nodes are built on
 * first access (see `lazyChildRecord`): an invocation prepares only the path it
 * routes through, while whole-tree readers (snapshots, docs) still build every
 * node. Each node gets its Context sections and is frozen as it is built; the
 * Extensions' sections apply from source now, in a built CLI on the first read of
 * a command's documentation.
 */
export function buildExtensionTree(
	node: CommandNode,
	materializeCommandDefinition: MaterializeCommandDefinition,
): PreparedInvocation {
	const extensions = Object.freeze(node.extensions.map(({ extension }) => extension));
	// Every Extension carries the runtime: the first one reaches it.
	const [first] = extensions;
	const tree =
		first && extensionRuntimes.get(first)?.(node, extensions, materializeCommandDefinition);

	const ownedKeys =
		typeof __CRUST_BUILT__ === "undefined" ? collectOwnedKeys(extensions) : undefined;
	const prepare = (
		source: CommandNode,
		path: string,
		isRoot: boolean,
		contributor?: string,
		ancestorFlagShapes?: FlagShapes,
	): CommandNode => {
		// Extension providers are application-wide, so an extended Extension's Contexts reach every command.
		for (const id of source.usedExtensions) {
			if (!extensions.some((extension) => extension.id === id)) {
				throw new CrustError(
					"DEFINITION",
					`Command "${path}" uses Extension "${id}", which the application does not extend`,
					{ subject: "extension", name: id, reason: "missing-extension" },
				);
			}
		}
		const entries = new Map<string, ChildEntry>(
			isRoot
				? addedChildrenOf(source).map((cell) => [
						cell.name,
						{
							name: cell.name,
							meta: cell.meta,
							resolve: () => (tree ? tree.rootChild(cell) : cell.resolve()),
							definition: cell.definition,
						},
					])
				: childEntriesOf(source).map((entry) => [entry.name, entry]),
		);
		const prepared: CommandNode = {
			...source,
			meta: { ...source.meta },
			...cloneFlagRegistry(source),
			args: [...source.args],
			addedChildren: undefined,
			contexts: source.contexts.map((context) => ({ ...context })),
			providedContexts: [...source.providedContexts],
			demands: [...source.demands],
			extensions: [...source.extensions],
			extension: contributor,
		};
		const contributedBy = tree?.install(prepared, isRoot, entries);
		// Set by the definition check once this node's flags are final; children build later.
		let flagShapes: FlagShapes | undefined;
		prepared.subCommands = lazyChildRecord(entries.values(), (entry) =>
			prepare(
				entry.resolve(),
				`${path} ${entry.name}`,
				false,
				contributor ?? contributedBy?.get(entry.name),
				flagShapes,
			),
		);
		// Its providers and flags are final only now: the recipe may `.provide()` after `.use()`,
		// and hook-used Contexts' flags are parsed by every command.
		if (typeof __CRUST_BUILT__ === "undefined" && ownedKeys) {
			const hookContexts = tree?.plan.hookContexts ?? [];
			contextRuntimeIn([
				...prepared.inheritedDemands,
				...prepared.demands,
				...hookContexts,
			])?.checkProvidedFlags(prepared, prepared.inheritedDemands, prepared.demands, hookContexts);
			flagShapes = checkReusedFlagShapes(prepared, path, ancestorFlagShapes ?? new Map());
			checkOwnedKeys(prepared, path, ownedKeys);
		}
		contextRuntimeIn(
			isRoot ? prepared.contexts.map(({ instance }) => instance) : prepared.providedContexts,
		)?.applyNodeContextSections(prepared, path, isRoot);
		freezeNode(prepared);
		return prepared;
	};

	const rootNode = prepare(tree ? tree.root() : node, node.meta.name, true);
	// A section is documentation, and a callback may read files to write it: a built CLI
	// evaluates them when a command's documentation is first read. From source they run now,
	// so a mistake in one shows on any run.
	if (typeof __CRUST_BUILT__ === "undefined") {
		rootNode.applySections?.();
	}
	return {
		plan: tree?.plan,
		createOutput: tree?.plan.createOutput ?? directOutput,
		rootNode,
		extensions,
	};
}

/** Clone, apply Extensions and sections, freeze, and cache ordinary invocation preparation. */
export function prepareInvocation(
	node: CommandNode,
	materializeCommandDefinition: MaterializeCommandDefinition,
): PreparedInvocation {
	const cached = preparedInvocations.get(node);
	if (cached) {
		return cached;
	}

	const prepared = buildExtensionTree(node, materializeCommandDefinition);
	preparedInvocations.set(node, prepared);
	return prepared;
}
