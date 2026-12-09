import { defineRule } from "vite-plus/lint/plugins";
import type { ESTree } from "vite-plus/lint/plugins";

import { exportName, extensionIds, importedModule } from "../define-extension.ts";
import type { Module } from "../define-extension.ts";

/** Whether `statement`, an export without a source, exports `name`. */
function exportsHere(statement: ESTree.ExportNamedDeclaration, name: string): boolean {
	const { declaration } = statement;
	if (declaration?.type === "VariableDeclaration") {
		return declaration.declarations.some(
			(declarator) => declarator.id.type === "Identifier" && declarator.id.name === name,
		);
	}
	if (declaration !== null) {
		return (
			"id" in declaration && declaration.id?.type === "Identifier" && declaration.id.name === name
		);
	}
	return statement.specifiers.some((specifier) => exportName(specifier.exported) === name);
}

/**
 * The ids of the Extensions defined in the module that declares `module`'s export `name`, followed
 * through `export { name } from` and `export * from` a relative module; `undefined` when `module`
 * has no such export.
 */
function idsBehind(
	module: Module,
	name: string,
	seen = new Set<string>(),
): Set<string> | undefined {
	if (seen.has(module.path)) {
		return undefined;
	}
	seen.add(module.path);
	for (const statement of module.program.body) {
		if (statement.type === "ExportNamedDeclaration") {
			if (statement.source === null) {
				if (exportsHere(statement, name)) {
					return extensionIds(module);
				}
				continue;
			}
			const specifier = statement.specifiers.find(
				(candidate) => exportName(candidate.exported) === name,
			);
			if (specifier !== undefined) {
				const from = importedModule(module, statement.source.value);
				return from && idsBehind(from, exportName(specifier.local), seen);
			}
		} else if (statement.type === "ExportAllDeclaration" && statement.exported === null) {
			const from = importedModule(module, statement.source.value);
			const ids = from && idsBehind(from, name, seen);
			if (ids !== undefined) {
				return ids;
			}
		} else if (statement.type === "ExportDefaultDeclaration" && name === "default") {
			return extensionIds(module);
		}
	}
	return undefined;
}

/** The export of its module that `reference`, to an import `binding`, reads; `undefined` for a whole namespace. */
function importedName(
	binding: ESTree.ImportDeclaration["specifiers"][number],
	reference: ESTree.Node,
): string | undefined {
	if (binding.type === "ImportSpecifier") {
		return exportName(binding.imported);
	}
	if (binding.type === "ImportDefaultSpecifier") {
		return "default";
	}
	const member = reference.parent;
	return member?.type === "MemberExpression" &&
		member.object === reference &&
		!member.computed &&
		member.property.type === "Identifier"
		? member.property.name
		: undefined;
}

/**
 * Whether `identifier` is an argument of a `.use()` or `.extend()` call: itself or its member
 * (`peer.help`), either one called or not (`.use(json())`).
 */
function passedToUseOrExtend(identifier: ESTree.Node): boolean {
	let value: ESTree.Node = identifier;
	if (
		value.parent?.type === "MemberExpression" &&
		value.parent.object === value &&
		!value.parent.computed
	) {
		value = value.parent;
	}
	if (value.parent?.type === "CallExpression" && value.parent.callee === value) {
		value = value.parent;
	}
	const call = value.parent;
	return (
		call?.type === "CallExpression" &&
		call.arguments.some((argument) => argument === value) &&
		call.callee.type === "MemberExpression" &&
		!call.callee.computed &&
		call.callee.property.type === "Identifier" &&
		(call.callee.property.name === "use" || call.callee.property.name === "extend")
	);
}

/**
 * An Extension reaches another only through Core: a command's `.use()` of it for its Contexts, or
 * an app's `.extend()`. A file that calls `defineExtension()` fails when it imports a value from a
 * relative module that defines an Extension with another id, and uses that value, or a member of
 * it, other than as an argument of `.use()` or `.extend()`, called or not. The same id is the same
 * Extension, as `skillFiles()` shares `skills()`'s. An import resolves through the re-exports of
 * relative modules (an `index.ts`) to the module that declares it. Each module is read as a syntax
 * tree: a `defineExtension()` call is one by its imported name or as a namespace's member
 * (`core.defineExtension()`), and an id is compared by its string, read from the literal or from a
 * top-level `const` the module declares or imports.
 *
 * Not checked: a package import (`@crustjs/extensions`), a dynamic `import()`, a specifier that
 * names no file (`./helpers` for `helpers/index.ts`), and a namespace import used whole rather than
 * through its members. An id held anywhere but a top-level `const` counts as its module's own.
 */
export const noOtherExtensionImport = defineRule({
	meta: {
		type: "problem",
		docs: { description: "Do not import another Extension's module from an Extension." },
	},
	create(context) {
		const own: Module = {
			path: context.filename,
			text: context.sourceCode.text,
			program: context.sourceCode.ast,
		};
		const ownIds = extensionIds(own);
		if (ownIds.size === 0) {
			return {};
		}
		return {
			ImportDeclaration(node) {
				const module =
					node.importKind === "type" ? undefined : importedModule(own, node.source.value);
				if (module === undefined) {
					return;
				}
				for (const binding of node.specifiers) {
					if (binding.type === "ImportSpecifier" && binding.importKind === "type") {
						continue;
					}
					const used = context.sourceCode.getDeclaredVariables(binding).some((variable) =>
						variable.references.some((reference) => {
							if (passedToUseOrExtend(reference.identifier)) {
								return false;
							}
							const name = importedName(binding, reference.identifier);
							const ids =
								(name === undefined ? undefined : idsBehind(module, name)) ?? extensionIds(module);
							return [...ids].some((id) => !ownIds.has(id));
						}),
					);
					if (used) {
						context.report({
							node: binding,
							message: `\`${binding.local.name}\` comes from \`${node.source.value}\`, which is or re-exports another Extension's module: reach an Extension through Core (\`.use()\` its Context, the Renderer), not its module.`,
						});
					}
				}
			},
		};
	},
});
