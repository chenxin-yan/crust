import { contextRuntimeIn } from "../api/context-keys.ts";
import type { ExtensionRuntime } from "../api/extension-keys.ts";
import type { ExtensionData } from "../api/extension.ts";
import { CrustError } from "../errors.ts";
import { extensionHooks } from "./dispatch.ts";
import { applyExtensionSections } from "./extensions-install.ts";
import type { ExtensionProvider } from "./extensions-install.ts";
import { renderFailure } from "./failure.ts";
import type { BoundHandler, ExtendedInvocation, PreparedInvocation } from "./invocation.ts";
import { directOutput, routedOutput } from "./io.ts";
import { commandDefinitionInternal, registerFlag } from "./node.ts";
import type { AddedChild, ChildEntry, CommandNode, ExtensionRegistration } from "./node.ts";

// What Core does only for Extensions. `defineExtension()` gives it to every Extension it makes,
// and Core reaches it only through the Extensions an application extends (see
// `extensionRuntimes`), so a program that extends nothing is bundled without it.

/** One application's Extensions, as `buildExtensionTree` applies them to each command it prepares. */
export interface ExtensionTree {
	readonly invocation: ExtendedInvocation;
	/** The root with the Extensions' providers, once every Context they demand is available. */
	root(): CommandNode;
	/** A child the root `.add()`ed, materialized against the Extensions' providers. */
	rootChild(cell: AddedChild): CommandNode;
	/**
	 * Give `node`, as it is prepared, the Extension flags and sections, and the root the Extension
	 * commands in `entries`: returns the Extension of each of those.
	 */
	install(
		node: CommandNode,
		isRoot: boolean,
		entries: Map<string, ChildEntry>,
	): ReadonlyMap<string, string>;
}

/**
 * Root children materialized against Extension providers, by the builder's final
 * Extension registrations (each with its position), then `.add()` cell. Apps
 * derived from one builder that keep the list, such as `app.flags(...)` after
 * `.extend()`, run each recipe once.
 */
const providedChildren = /* @__PURE__ */ new WeakMap<
	ReadonlyArray<ExtensionRegistration>,
	WeakMap<AddedChild, CommandNode>
>();

function checkExtensionCommandNames(
	entries: ReadonlyMap<string, ChildEntry>,
	extensions: ReadonlyArray<ExtensionData>,
): void {
	const spellings = new Set<string>();
	for (const { meta } of entries.values()) {
		spellings.add(meta.name);
		for (const alias of meta.aliases ?? []) {
			spellings.add(alias);
		}
	}
	for (const extension of extensions) {
		for (const definition of extension.commands) {
			const own = [definition.name, ...(definition[commandDefinitionInternal].meta.aliases ?? [])];
			if (own.some((spelling) => spellings.has(spelling))) {
				throw new CrustError(
					"DEFINITION",
					`Extension "${extension.id}" command "${definition.name}" collides with an existing command`,
					{ subject: "command", name: definition.name, reason: "command-collision" },
				);
			}
			for (const spelling of own) {
				spellings.add(spelling);
			}
		}
	}
}

/** The Extension runtime `defineExtension()` attaches to every Extension: see {@link ExtensionRuntime}. */
export const applyExtensions: ExtensionRuntime = (
	node,
	extensions,
	materializeCommandDefinition,
) => {
	// By name, not `.extend()` order, so help lists Extension flags the same for every order.
	const extensionFlags = extensions.flatMap((extension) =>
		Object.entries(extension.flags).map(([name, { recursive = true, ...def }]) => ({
			name,
			def,
			recursive,
			by: extension.id,
		})),
	);
	extensionFlags.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
	const flagOwners = (isRoot: boolean): ReadonlyMap<string, string> =>
		new Map(
			extensionFlags.flatMap(({ name, by, recursive }) =>
				isRoot || recursive ? [[name, by] as const] : [],
			),
		);
	const rootFlagOwners = flagOwners(true);
	const childFlagOwners = flagOwners(false);
	const handlers = new Map<string, BoundHandler>();
	const setupExtensions: Array<ExtensionData> = [];
	let defaults: PreparedInvocation["defaults"];
	const preRunExtensions: Array<ExtensionData> = [];
	const postRunExtensions: Array<ExtensionData> = [];
	let noAction: PreparedInvocation["noAction"];
	let renderer: PreparedInvocation["renderer"];
	for (const extension of extensions) {
		for (const [flag, handler] of Object.entries(extension.handlers)) {
			const def = extension.flags[flag];
			handlers.set(flag, {
				...handler,
				by: extension.id,
				rootOnly: def?.recursive === false,
				boolean: def?.type === "boolean",
			});
		}
		if (extension.hooks.setup) {
			setupExtensions.push(extension);
		}
		if (extension.hooks.defaults && extension.hooks.applyDefaults) {
			defaults ??= { apply: extension.hooks.applyDefaults, hooks: [] };
			defaults.hooks.push(extension.hooks.defaults);
		}
		if (extension.hooks.preRun) {
			preRunExtensions.push(extension);
		}
		if (extension.hooks.postRun) {
			postRunExtensions.push(extension);
		}
		if (extension.hooks.renderer) {
			// Two renderers could only be ranked by `.extend()` order.
			if (typeof __CRUST_BUILT__ === "undefined" && renderer) {
				throw new CrustError(
					"DEFINITION",
					`Extensions "${renderer.by}" and "${extension.id}" both set renderer; an application can have one`,
					{ subject: "extension", name: extension.id, reason: "duplicate-renderer" },
				);
			}
			renderer = { by: extension.id, select: extension.hooks.renderer };
		}
		if (!extension.hooks.noAction) {
			continue;
		}
		// Two fallbacks could only be ranked by `.extend()` order.
		if (typeof __CRUST_BUILT__ === "undefined" && noAction) {
			throw new CrustError(
				"DEFINITION",
				`Extensions "${noAction.by}" and "${extension.id}" both set noAction; an application can have one`,
				{ subject: "extension", name: extension.id, reason: "duplicate-no-action" },
			);
		}
		noAction = { by: extension.id, run: extension.hooks.noAction };
	}
	const providers: Array<ExtensionProvider> = node.extensions.flatMap(({ extension, position }) =>
		extension.provide.map((instance) => ({ instance, position, extension: extension.id })),
	);
	const hookContexts = extensions.flatMap((extension) => extension.use);
	// The definitions of one `.add()` call share its parent.
	const installed = new Map<CommandNode, CommandNode>();
	const providerRuntime = contextRuntimeIn(providers.map(({ instance }) => instance));
	const withProviders = (parent: CommandNode): CommandNode => {
		if (!providerRuntime) {
			return parent;
		}
		let seeded = installed.get(parent);
		if (!seeded) {
			installed.set(
				parent,
				(seeded = providerRuntime.installExtensionProviders(parent, providers)),
			);
		}
		return seeded;
	};

	// The root the Extension commands are materialized against.
	let root = node;
	let pendingSections: (() => void) | undefined;
	// Stays pending when it throws, so the next read of the documentation tries again.
	const applySections = (): void => {
		if (pendingSections) {
			pendingSections();
			pendingSections = undefined;
		}
	};
	return {
		invocation: {
			handlers,
			noAction,
			renderer,
			setupExtensions,
			defaults,
			preRunExtensions,
			postRunExtensions,
			hookContexts,
			createOutput: renderer ? routedOutput : directOutput,
			hooks: extensionHooks,
			renderFailure,
		},
		root: () => {
			root = withProviders(node);
			const extensionDemands = extensions.flatMap((extension) => [
				...extension.use,
				...extension.provide,
			]);
			contextRuntimeIn(extensionDemands)?.validateAvailability(
				root.contexts.map(({ instance }) => instance),
				extensionDemands,
			);
			return root;
		},
		// A root child's recipe runs against its `.add()`-time parent plus the providers;
		// descendants inherit them from it.
		rootChild: (cell) => {
			// Without providers, the builder's own once-per-`.add()` materialization applies.
			if (providers.length === 0) {
				return cell.resolve();
			}
			let built = providedChildren.get(node.extensions);
			if (!built) {
				providedChildren.set(node.extensions, (built = new WeakMap()));
			}
			let child = built.get(cell);
			if (!child) {
				child = materializeCommandDefinition(cell.definition, withProviders(cell.parent));
				built.set(cell, child);
			}
			return child;
		},
		install: (prepared, isRoot, entries) => {
			const contributedBy = new Map<string, string>();
			if (isRoot) {
				// A collision would silently replace or shadow a command. Recipes stay unevaluated.
				if (typeof __CRUST_BUILT__ === "undefined") {
					checkExtensionCommandNames(entries, extensions);
				}
				for (const extension of extensions) {
					for (const definition of extension.commands) {
						const meta = { name: definition.name, ...definition[commandDefinitionInternal].meta };
						contributedBy.set(definition.name, extension.id);
						let child: CommandNode | undefined;
						entries.set(definition.name, {
							name: definition.name,
							meta,
							resolve: () =>
								(child ??= materializeCommandDefinition(definition, root, extension.id)),
							definition,
						});
					}
				}
				prepared.rootOnlyFlags = new Set(
					extensionFlags.flatMap(({ name, recursive }) => (recursive ? [] : [name])),
				);
				pendingSections = () => applyExtensionSections(prepared, extensions);
			}
			prepared.extensionFlags = isRoot ? rootFlagOwners : childFlagOwners;
			prepared.applySections = applySections;
			for (const { name, def, recursive } of extensionFlags) {
				if (isRoot || recursive) {
					registerFlag(prepared, name, def, "owned");
				}
			}
			// Extension hooks run on every command, so the Contexts they use parse their flags everywhere.
			contextRuntimeIn(hookContexts)?.installFlags(prepared, hookContexts);
			return contributedBy;
		},
	};
};
