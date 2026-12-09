import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";

import { defineRule } from "vite-plus/lint/plugins";
import type { ESTree } from "vite-plus/lint/plugins";

import { DEFINE_EXTENSION_CALL, isFile } from "../define-extension.ts";

const DEFINE_EXTENSION_ID = new RegExp(String.raw`${DEFINE_EXTENSION_CALL}([^\s,)]+)`, "g");
const IDENTIFIER = /^[A-Za-z_]\w*$/;

/**
 * The id that `argument`, a `defineExtension()` argument in the module at `path`, stands for: a
 * string or template as written, or the string a `const` of that name holds, declared in the module
 * or imported by name from a relative module. Else `argument` qualified by `path`, which matches no
 * other module's id.
 */
function idValue(argument: string, path: string, text: string): string {
	if (/^["'`]/.test(argument)) {
		return argument.slice(1, -1);
	}
	if (IDENTIFIER.test(argument)) {
		const declared = new RegExp(String.raw`\bconst\s+${argument}\s*=\s*(["'\x60])(.*?)\1`).exec(
			text,
		)?.[2];
		if (declared !== undefined) {
			return declared;
		}
		const imported = new RegExp(
			String.raw`\bimport\s*\{[^}]*\b${argument}\b[^}]*\}\s*from\s*["'](\.[^"']+)["']`,
		).exec(text)?.[1];
		const from = imported === undefined ? undefined : resolve(dirname(path), imported);
		if (from !== undefined && isFile(from)) {
			return idValue(argument, from, readFileSync(from, "utf8"));
		}
	}
	return `${path}#${argument}`;
}

/** The ids of the `defineExtension()` calls in `text`, the module at `path`. */
function extensionIds(path: string, text: string): Set<string> {
	return new Set(
		Array.from(text.matchAll(DEFINE_EXTENSION_ID), (match) => idValue(match[1] ?? "", path, text)),
	);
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
 * Extension, as `skillFiles()` shares `skills()`'s. Calls and ids are found in each file by a
 * pattern, not a parse, so a `defineExtension(` in a comment counts; an id is compared by its
 * string, read from the literal or from a `const` the module declares or imports by name.
 *
 * Not checked: a package import (`@crustjs/extensions`), a dynamic `import()`, a re-export, and a
 * specifier that names no file (`./helpers` for `helpers/index.ts`). An id held in a `const`
 * imported under another name (`{ SKILLS as ID }`) counts as another Extension.
 */
export const noOtherExtensionImport = defineRule({
	meta: {
		type: "problem",
		docs: { description: "Do not import another Extension's module from an Extension." },
	},
	create(context) {
		const ownIds = extensionIds(context.filename, context.sourceCode.text);
		if (ownIds.size === 0) {
			return {};
		}
		return {
			ImportDeclaration(node) {
				const specifier = node.source.value;
				const path = resolve(dirname(context.filename), specifier);
				if (node.importKind === "type" || !specifier.startsWith(".") || !isFile(path)) {
					return;
				}
				if (![...extensionIds(path, readFileSync(path, "utf8"))].some((id) => !ownIds.has(id))) {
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
