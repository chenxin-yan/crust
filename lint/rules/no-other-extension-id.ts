import { readdirSync, readFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";

import { defineRule } from "vite-plus/lint/plugins";
import type { ESTree } from "vite-plus/lint/plugins";

import { DEFINE_EXTENSION_CALL, isFile } from "../define-extension.ts";

const ID_PREFIX = "crust:";

/** Whether a module beside `filename` imports `name` from it and passes it to `defineExtension()`. */
function definedBeside(filename: string, name: string): boolean {
	const dir = dirname(filename);
	const importsIt = new RegExp(
		String.raw`\bfrom\s*["']\./${basename(filename).replaceAll(".", String.raw`\.`)}["']`,
	);
	const definesWithIt = new RegExp(
		String.raw`${DEFINE_EXTENSION_CALL}${name.replaceAll("$", String.raw`\$`)}\b`,
	);
	return readdirSync(dir).some((entry) => {
		const path = join(dir, entry);
		if (path === filename || !isFile(path)) {
			return false;
		}
		const text = readFileSync(path, "utf8");
		return importsIt.test(text) && definesWithIt.test(text);
	});
}

/** Whether `node` is the id argument of a `defineExtension(id)` call. */
function definesExtension(node: ESTree.Node): boolean {
	const call = node.parent;
	return (
		call?.type === "CallExpression" &&
		call.callee.type === "Identifier" &&
		call.callee.name === "defineExtension" &&
		call.arguments[0] === node
	);
}

/**
 * An Extension's `"crust:<id>"` is written only where the Extension is defined, so no other code
 * depends on it by name. A string or template that starts with `crust:` passes as the argument of
 * `defineExtension()`, or as the initializer of a `const` that is passed to `defineExtension()` in
 * the same file, or that is exported and passed to `defineExtension()` by a module in the same
 * directory that imports it by name (a package-local `id.ts`). Not checked: a string built at runtime.
 */
export const noOtherExtensionId = defineRule({
	meta: {
		type: "problem",
		docs: { description: "Write an Extension's id only where the Extension is defined." },
	},
	create(context) {
		function check(node: ESTree.StringLiteral | ESTree.TemplateLiteral, id: string): void {
			if (definesExtension(node)) {
				return;
			}
			const declarator = node.parent;
			if (
				declarator?.type === "VariableDeclarator" &&
				declarator.init === node &&
				declarator.parent.type === "VariableDeclaration" &&
				declarator.parent.kind === "const" &&
				(context.sourceCode
					.getDeclaredVariables(declarator)
					.some((variable) =>
						variable.references.some((reference) => definesExtension(reference.identifier)),
					) ||
					(declarator.parent.parent?.type === "ExportNamedDeclaration" &&
						declarator.id.type === "Identifier" &&
						definedBeside(context.filename, declarator.id.name)))
			) {
				return;
			}
			context.report({
				node,
				message: `\`${id}\` is written outside its Extension's definition: write an Extension's id only as its \`defineExtension()\` argument or in a constant passed to it.`,
			});
		}
		return {
			Literal(node) {
				if (typeof node.value === "string" && node.value.startsWith(ID_PREFIX)) {
					check(node, node.value);
				}
			},
			TemplateLiteral(node) {
				const head = node.quasis[0]?.value.cooked;
				if (head?.startsWith(ID_PREFIX)) {
					check(node, head);
				}
			},
		};
	},
});
