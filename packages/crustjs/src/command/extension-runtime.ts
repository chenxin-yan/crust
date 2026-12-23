import type { ContextMap } from "../api/context.ts";
import type { ExtensionRuntime } from "../api/extension-keys.ts";
import type { ExtensionData, ExtensionFlagsDef, ExtensionHandler } from "../api/extension.ts";
import { CrustError } from "../errors.ts";
import type { AnyCommandDefinition } from "./crust.ts";
import { extensionHooks } from "./dispatch.ts";
import { applyExtensionSections } from "./extensions-install.ts";
import { renderFailure } from "./failure.ts";
import { directOutput, routedOutput } from "./io.ts";
import { commandDefinitionInternal, registerFlag } from "./node.ts";
import type { ChildEntry, CommandNode } from "./node.ts";

// What Core does only for Extensions. `defineExtension()` gives it to every Extension it makes,
// and Core reaches it only through the Extensions an application extends (see
// `extensionRuntimes`), so a program that extends nothing is bundled without it.

/** A flag handler with the Extension that registered it. */
export interface BoundHandler extends ExtensionHandler<ExtensionFlagsDef, ContextMap> {
	readonly owner: ExtensionData;
	/** A local flag; a child may own an unrelated flag with the same name. */
	readonly local: boolean;
	/** Only a boolean can be negated; `false` or `[]` is a supplied value of any other type. */
	readonly boolean: boolean;
}

type Hooks = ExtensionData["hooks"];
type WithHook<K extends keyof Hooks> = ExtensionData & {
	readonly hooks: { readonly [P in K]: NonNullable<Hooks[P]> };
};

// Keep the frozen hooks object as the receiver, rather than extracting unbound functions.
function hasHook<K extends keyof Hooks>(
	extension: ExtensionData,
	key: K,
): extension is WithHook<K> {
	return Boolean(extension.hooks[key]);
}

/** The command extending this Extension and its depth on the matched path. */
interface Placement {
	readonly definition: AnyCommandDefinition | undefined;
	readonly command: CommandNode;
	readonly depth: number;
}

/** Shared by a subtree until the next attachment, with hook lists in execution order. */
export interface ExtensionPlan {
	readonly extensions: ReadonlyArray<ExtensionData>;
	readonly scopes: ReadonlyMap<ExtensionData, Placement> | undefined;
	readonly handlers: ReadonlyMap<string, BoundHandler>;
	readonly noAction: WithHook<"noAction"> | undefined;
	readonly renderer: WithHook<"renderer"> | undefined;
	readonly setup: ReadonlyArray<WithHook<"setup">>;
	readonly defaults: ReadonlyArray<WithHook<"defaults">>;
	readonly preRun: ReadonlyArray<WithHook<"preRun">>;
	readonly onResult: ReadonlyArray<WithHook<"onResult">>;
	readonly postRun: ReadonlyArray<WithHook<"postRun">>;
	readonly onError: ReadonlyArray<WithHook<"onError">>;
	readonly hookContexts: ExtensionData["use"];
	readonly createOutput: typeof directOutput;
	readonly hooks: typeof extensionHooks;
	readonly renderFailure: typeof renderFailure;
}

/** One subtree’s Extensions, as `buildExtensionTree` applies them to each command it prepares. */
export interface ExtensionTree {
	readonly plan: ExtensionPlan;
	/**
	 * Give `node` its Extension flags and sections, and the attachment command the Extension
	 * commands in `entries`: returns the Extension of each of those.
	 */
	install(
		node: CommandNode,
		atAttachment: boolean,
		entries: Map<string, ChildEntry>,
	): ReadonlyMap<string, string>;
}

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
export const applyExtensions: ExtensionRuntime = (node, local, parent, depth) => {
	// The root is implicit. Only a nested attachment needs a placement map.
	let scopes: Map<ExtensionData, Placement> | undefined;
	if (parent) {
		scopes = new Map(parent.plan?.scopes);
		const placement = {
			command: node,
			depth,
			definition: parent.children.byName.get(node.meta.name)?.definition,
		};
		for (const extension of local) {
			if (typeof __CRUST_BUILT__ === "undefined") {
				const { id } = extension;
				if (extension.rootOnly || extension.hooks.renderer) {
					throw new CrustError(
						"DEFINITION",
						`Extension "${id}" on "${node.meta.name}" must be registered at the application root`,
						{
							subject: "extension",
							name: id,
							reason: "root-only-extension",
						},
					);
				}
				if (parent.plan?.extensions.some((ancestor) => ancestor.id === id)) {
					throw new CrustError(
						"DEFINITION",
						`Extension id "${id}" is already registered on an ancestor of "${node.meta.name}"`,
						{
							subject: "extension",
							name: id,
							reason: "duplicate-id",
						},
					);
				}
			}
			scopes.set(extension, placement);
		}
	}
	const extensions = parent?.plan ? [...parent.plan.extensions, ...local] : local;
	// Only global flags cross an attachment boundary.
	const extensionFlags = extensions.flatMap((extension) =>
		Object.entries(
			!scopes || scopes.get(extension)?.command === node ? extension.flags : extension.globalFlags,
		).map(([name, def]) => ({
			name,
			def,
			global: Object.hasOwn(extension.globalFlags, name),
			by: extension.id,
		})),
	);
	extensionFlags.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
	const flagOwners = (atAttachment: boolean): ReadonlyMap<string, string> =>
		new Map(
			extensionFlags.flatMap(({ name, by, global }) =>
				atAttachment || global ? [[name, by] as const] : [],
			),
		);
	const localFlagOwners = flagOwners(true);
	const childFlagOwners = flagOwners(false);
	const handlers = new Map<string, BoundHandler>();
	const setup = [];
	const preRun = [];
	// A scope gets first choice of defaults and result decisions. Keep its registration
	// order, then fall back to the parent's already ordered plan.
	const defaults = local.filter((extension) => hasHook(extension, "defaults"));
	const onResult = local.filter((extension) => hasHook(extension, "onResult"));
	if (parent?.plan) {
		defaults.push(...parent.plan.defaults);
		onResult.push(...parent.plan.onResult);
	}
	const postRun = [];
	const onError = [];
	let noAction: ExtensionPlan["noAction"];
	let renderer: ExtensionPlan["renderer"];
	for (const extension of extensions) {
		for (const [flag, handler] of Object.entries(extension.handlers)) {
			const def = extension.flags[flag];
			if (
				scopes &&
				scopes.get(extension)?.command !== node &&
				!Object.hasOwn(extension.globalFlags, flag)
			) {
				continue;
			}
			handlers.set(flag, {
				...handler,
				owner: extension,
				local: !Object.hasOwn(extension.globalFlags, flag),
				boolean: def?.type === "boolean",
			});
		}
		if (hasHook(extension, "setup")) {
			setup.push(extension);
		}
		if (hasHook(extension, "preRun")) {
			preRun.push(extension);
		}
		if (hasHook(extension, "postRun")) {
			postRun.push(extension);
		}
		if (hasHook(extension, "onError")) {
			onError.push(extension);
		}
		if (hasHook(extension, "renderer")) {
			// Two renderers could only be ranked by `.extend()` order.
			if (typeof __CRUST_BUILT__ === "undefined" && renderer) {
				throw new CrustError(
					"DEFINITION",
					`Extensions "${renderer.id}" and "${extension.id}" both set renderer; an application can have one`,
					{ subject: "extension", name: extension.id, reason: "duplicate-renderer" },
				);
			}
			renderer = extension;
		}
		if (!hasHook(extension, "noAction")) {
			continue;
		}
		// Two fallbacks could only be ranked by `.extend()` order.
		if (typeof __CRUST_BUILT__ === "undefined" && noAction) {
			throw new CrustError(
				"DEFINITION",
				`Extensions "${noAction.id}" and "${extension.id}" both set noAction; a command path can have one`,
				{ subject: "extension", name: extension.id, reason: "duplicate-no-action" },
			);
		}
		noAction = extension;
	}
	const hookContexts = extensions.flatMap((extension) => extension.use);
	let pendingSections: (() => void) | undefined;
	// Stays pending when it throws, so the next read of the documentation tries again.
	const applySections = (): void => {
		parent?.applySections?.();
		if (pendingSections) {
			pendingSections();
			pendingSections = undefined;
		}
	};
	return {
		plan: {
			extensions,
			scopes,
			handlers,
			noAction,
			renderer,
			setup,
			defaults,
			preRun,
			onResult,
			postRun: postRun.toReversed(),
			onError,
			hookContexts,
			createOutput: renderer ? routedOutput : directOutput,
			hooks: extensionHooks,
			renderFailure,
		},
		install: (prepared, atAttachment, entries) => {
			const contributedBy = new Map<string, string>();
			if (atAttachment) {
				// A collision would silently replace or shadow a command. Deferred bodies stay unevaluated.
				if (typeof __CRUST_BUILT__ === "undefined") {
					checkExtensionCommandNames(entries, local);
				}
				for (const extension of local) {
					for (const definition of extension.commands) {
						const { meta } = definition[commandDefinitionInternal];
						contributedBy.set(definition.name, extension.id);
						entries.set(definition.name, {
							name: definition.name,
							meta,
							definition,
						});
					}
				}
				prepared.localExtensionFlags = new Set(
					extensionFlags.flatMap(({ name, global }) => (global ? [] : [name])),
				);
				pendingSections = () => applyExtensionSections(prepared, local);
			}
			prepared.extensionFlags = atAttachment ? localFlagOwners : childFlagOwners;
			prepared.applySections = applySections;
			for (const { name, def, global } of extensionFlags) {
				if (atAttachment || global) {
					registerFlag(prepared, name, def, "owned");
				}
			}
			return contributedBy;
		},
	};
};
