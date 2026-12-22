import type { ContextMap } from "../api/context.ts";
import type { ExtensionRuntime } from "../api/extension-keys.ts";
import type { ExtensionData, ExtensionFlagsDef, ExtensionHandler } from "../api/extension.ts";
import { CrustError } from "../errors.ts";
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
	/** A root-only flag; a child may own an unrelated flag with the same name. */
	readonly rootOnly: boolean;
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

/** Prepared once per application, with each hook list in invocation order. */
export interface ExtensionPlan {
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

/** One application's Extensions, as `buildExtensionTree` applies them to each command it prepares. */
export interface ExtensionTree {
	readonly plan: ExtensionPlan;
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
export const applyExtensions: ExtensionRuntime = (_node, extensions) => {
	// By name, not `.extend()` order, so help lists Extension flags the same for every order.
	const extensionFlags = extensions.flatMap((extension) =>
		Object.entries(extension.flags).map(([name, def]) => ({
			name,
			def,
			global: Object.hasOwn(extension.globalFlags, name),
			by: extension.id,
		})),
	);
	extensionFlags.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
	const flagOwners = (isRoot: boolean): ReadonlyMap<string, string> =>
		new Map(
			extensionFlags.flatMap(({ name, by, global }) =>
				isRoot || global ? [[name, by] as const] : [],
			),
		);
	const rootFlagOwners = flagOwners(true);
	const childFlagOwners = flagOwners(false);
	const handlers = new Map<string, BoundHandler>();
	const setup = [];
	const defaults = [];
	const preRun = [];
	const onResult = [];
	const postRun = [];
	const onError = [];
	let noAction: ExtensionPlan["noAction"];
	let renderer: ExtensionPlan["renderer"];
	for (const extension of extensions) {
		for (const [flag, handler] of Object.entries(extension.handlers)) {
			const def = extension.flags[flag];
			handlers.set(flag, {
				...handler,
				owner: extension,
				rootOnly: !Object.hasOwn(extension.globalFlags, flag),
				boolean: def?.type === "boolean",
			});
		}
		if (hasHook(extension, "setup")) {
			setup.push(extension);
		}
		if (hasHook(extension, "defaults")) {
			defaults.push(extension);
		}
		if (hasHook(extension, "preRun")) {
			preRun.push(extension);
		}
		if (hasHook(extension, "onResult")) {
			onResult.push(extension);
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
				`Extensions "${noAction.id}" and "${extension.id}" both set noAction; an application can have one`,
				{ subject: "extension", name: extension.id, reason: "duplicate-no-action" },
			);
		}
		noAction = extension;
	}
	const hookContexts = extensions.flatMap((extension) => extension.use);
	let pendingSections: (() => void) | undefined;
	// Stays pending when it throws, so the next read of the documentation tries again.
	const applySections = (): void => {
		if (pendingSections) {
			pendingSections();
			pendingSections = undefined;
		}
	};
	return {
		plan: {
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
		install: (prepared, isRoot, entries) => {
			const contributedBy = new Map<string, string>();
			if (isRoot) {
				// A collision would silently replace or shadow a command. Deferred bodies stay unevaluated.
				if (typeof __CRUST_BUILT__ === "undefined") {
					checkExtensionCommandNames(entries, extensions);
				}
				for (const extension of extensions) {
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
				prepared.rootOnlyFlags = new Set(
					extensionFlags.flatMap(({ name, global }) => (global ? [] : [name])),
				);
				pendingSections = () => applyExtensionSections(prepared, extensions);
			}
			prepared.extensionFlags = isRoot ? rootFlagOwners : childFlagOwners;
			prepared.applySections = applySections;
			for (const { name, def, global } of extensionFlags) {
				if (isRoot || global) {
					registerFlag(prepared, name, def, "owned");
				}
			}
			return contributedBy;
		},
	};
};
