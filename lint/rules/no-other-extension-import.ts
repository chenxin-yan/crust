import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";

import { defineRule } from "vite-plus/lint/plugins";
import type { ESTree } from "vite-plus/lint/plugins";

const DEFINE_EXTENSION_ID = /\bdefineExtension\(\s*([^\s,)]+)/g;

/** The source text of the id argument of each `defineExtension(id)` call in `text`. */
function extensionIds(text: string): Set<string | undefined> {
	return new Set(Array.from(text.matchAll(DEFINE_EXTENSION_ID), (match) => match[1]));
}

/** Whether `identifier` is an argument of a `.use()` or `.extend()` call, itself or called (`.use(json())`). */
function passedToUseOrExtend(identifier: ESTree.Node): boolean {
	const value =
		identifier.parent?.type === "CallExpression" && identifier.parent.callee === identifier
			? identifier.parent
			: identifier;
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
 * An Extension reaches another only through Core: `.use()` it for its Context, or `.extend()` an
 * app with it. A file that calls `defineExtension()` fails when it imports a value from a relative
 * module that defines an Extension with another id, and uses that value other than as an argument
 * of `.use()` or `.extend()`, called or not. The same id is the same Extension, as `skillFiles()`
 * shares `skills()`'s. Ids compare as written: the argument's source text, found in each file by a
 * pattern, not a parse, so a `defineExtension(` in a comment counts.
 *
 * Not checked: a package import (`@crustjs/extensions`), a dynamic `import()`, a re-export, a
 * specifier without the file's extension, and two spellings of one id (`"crust:help"` and `HELP`).
 */
export const noOtherExtensionImport = defineRule({
	meta: {
		type: "problem",
		docs: { description: "Do not import another Extension's module from an Extension." },
	},
	create(context) {
		const ownIds = extensionIds(context.sourceCode.text);
		if (ownIds.size === 0) {
			return {};
		}
		return {
			ImportDeclaration(node) {
				const specifier = node.source.value;
				const path = resolve(dirname(context.filename), specifier);
				if (node.importKind === "type" || !specifier.startsWith(".") || !existsSync(path)) {
					return;
				}
				if (![...extensionIds(readFileSync(path, "utf8"))].some((id) => !ownIds.has(id))) {
					return;
				}
				for (const binding of node.specifiers) {
					if (binding.type === "ImportSpecifier" && binding.importKind === "type") {
						continue;
					}
					const used = context.sourceCode
						.getDeclaredVariables(binding)
						.some((variable) =>
							variable.references.some((reference) => !passedToUseOrExtend(reference.identifier)),
						);
					if (used) {
						context.report({
							node: binding,
							message: `\`${binding.local.name}\` comes from \`${specifier}\`, which defines another Extension: reach an Extension through Core (\`.use()\` its Context, the Renderer), not its module.`,
						});
					}
				}
			},
		};
	},
});
