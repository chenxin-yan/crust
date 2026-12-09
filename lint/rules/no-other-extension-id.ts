import { defineRule } from "vite-plus/lint/plugins";
import type { ESTree } from "vite-plus/lint/plugins";

const ID_PREFIX = "crust:";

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
 * An Extension's `"crust:<id>"` is written only where the Extension is defined; another Extension
 * or a section names it through the Extension's value (`only: [help]`). A string or template that
 * starts with `crust:` passes as the argument of `defineExtension()`, or as the initializer of a
 * `const` that is passed to `defineExtension()` in the same file or is exported (a package-local
 * `id.ts`). Not checked: which package an exported constant sits in, or a string built at runtime.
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
				(declarator.parent.parent?.type === "ExportNamedDeclaration" ||
					context.sourceCode
						.getDeclaredVariables(declarator)
						.some((variable) =>
							variable.references.some((reference) => definesExtension(reference.identifier)),
						))
			) {
				return;
			}
			context.report({
				node,
				message: `\`${id}\` names an Extension outside its definition: name it through the Extension's value (\`only: [help]\`), and write the id only as the \`defineExtension()\` argument or a constant beside it.`,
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
