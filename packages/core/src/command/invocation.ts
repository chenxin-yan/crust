import { contextRuntimeIn } from "../api/context-keys.ts";
import type { AnyContextFactory, ContextMap } from "../api/context.ts";
import { extensionRuntimes } from "../api/extension-keys.ts";
import type {
	ExtensionData,
	ExtensionFlagsDef,
	ExtensionHandler,
	ExtensionHooks,
	OwnedKeyRegistration,
	OwnedKeyValidator,
} from "../api/extension.ts";
import { CrustError } from "../errors.ts";
import { rememberFlagEntries } from "../parsing/spellings.ts";
import type { ArgDef, CommandMeta, FlagDef, InvocationIO } from "../types.ts";
import type { AnyCrust } from "./crust.ts";
import type { extensionHooks } from "./dispatch.ts";
import type { MaterializeCommandDefinition } from "./extensions-install.ts";
import type { renderFailure } from "./failure.ts";
import type { applyDefaults, DefaultsHook } from "./input-binding.ts";
import { directOutput } from "./io.ts";
import type { InvocationOutput } from "./io.ts";
import {
	addedChildrenOf,
	checkReusedFlagShapes,
	childEntriesOf,
	cloneFlagRegistry,
	lazyChildRecord,
} from "./node.ts";
import type { ChildEntry, CommandNode, FlagShapes } from "./node.ts";
import { CORE_ARG_KEYS, CORE_COMMAND_KEYS, CORE_FLAG_KEYS, extraEntries } from "./snapshot.ts";

export const application: unique symbol = /* @__PURE__ */ Symbol("crust.application");

/** The original application, before Extensions and replacements are applied for a run. */
export interface Application {
	readonly node: CommandNode;
	readonly materialize: MaterializeCommandDefinition;
}

// Keep the original node private to Core, without making every builder import the runner.
export type Builder = Pick<AnyCrust, "snapshot">;
export const applications: WeakMap<Builder, Application> = /* @__PURE__ */ new WeakMap();

export function applicationOf(builder: Builder): Application {
	const app = applications.get(builder);
	if (!app) {
		throw new TypeError("Expected a Crust application from this copy of @crustjs/core");
	}
	return app;
}

/** A flag handler with the Extension that registered it. */
export interface BoundHandler extends ExtensionHandler<ExtensionFlagsDef, ContextMap> {
	readonly by: string;
	/** A `recursive: false` flag; a child may own an unrelated flag with the same name. */
	readonly rootOnly: boolean;
	/** Only a boolean can be negated; `false` or `[]` is a supplied value of any other type. */
	readonly boolean: boolean;
}

/** One cloned, extension-applied, frozen command tree; children are prepared on first access. */
export interface PreparedInvocation extends ExtendedInvocation {
	rootNode: CommandNode;
	extensions: ReadonlyArray<ExtensionData>;
}

/**
 * What an invocation of an application with Extensions does differently. The Extension runtime
 * sets each part; without an Extension the output is direct and there is nothing else.
 */
export interface ExtendedInvocation {
	/** Handlers by flag name; Extension flags never collide, so each flag has at most one. */
	handlers?: ReadonlyMap<string, BoundHandler>;
	noAction?:
		| {
				readonly by: string;
				readonly run: ExtensionHandler<ExtensionFlagsDef, ContextMap>["run"];
		  }
		| undefined;
	renderer?:
		| {
				readonly by: string;
				readonly select: NonNullable<ExtensionHooks<ExtensionFlagsDef, ContextMap>["renderer"]>;
		  }
		| undefined;
	/** Pre-filtered Extensions carrying each lifecycle hook, to avoid scanning every Extension per invocation. */
	setupExtensions?: ReadonlyArray<ExtensionData>;
	defaults?: { apply: typeof applyDefaults; hooks: Array<DefaultsHook> } | undefined;
	preRunExtensions?: ReadonlyArray<ExtensionData>;
	postRunExtensions?: ReadonlyArray<ExtensionData>;
	/** Contexts used by Extension hooks across the application, pre-flattened once at prepare time. */
	hookContexts?: ReadonlyArray<AnyContextFactory>;
	/** The output of one invocation: routed through the Renderer when an Extension selects one. */
	createOutput: (io: InvocationIO) => InvocationOutput;
	/** The Extension hooks around one invocation's action. */
	hooks?: typeof extensionHooks;
	/** Render a failure through the `onError` hooks and the Renderer. */
	renderFailure?: typeof renderFailure;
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
	// For the definition check: every command parses the flags of the Contexts the hooks use.
	const hookContexts =
		typeof __CRUST_BUILT__ === "undefined"
			? extensions.flatMap((extension) => extension.use)
			: undefined;
	const prepare = (
		source: CommandNode,
		path: string,
		isRoot: boolean,
		contributor?: string,
		ancestorFlagShapes?: FlagShapes,
	): CommandNode => {
		if (typeof __CRUST_BUILT__ === "undefined") {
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
		if (typeof __CRUST_BUILT__ === "undefined" && hookContexts) {
			contextRuntimeIn([
				...prepared.inheritedDemands,
				...prepared.demands,
				...hookContexts,
			])?.checkProvidedFlags(prepared, prepared.inheritedDemands, prepared.demands, hookContexts);
			flagShapes = checkReusedFlagShapes(prepared, path, ancestorFlagShapes ?? new Map());
			if (ownedKeys) {
				checkOwnedKeys(prepared, path, ownedKeys);
			}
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
		createOutput: directOutput,
		...tree?.invocation,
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
