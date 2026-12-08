import { defineRule } from "vite-plus/lint/plugins";
import type { ESTree } from "vite-plus/lint/plugins";

const BUILD_MARKER = "__CRUST_BUILT__";

function exits(statement: ESTree.Statement): boolean {
	const last = statement.type === "BlockStatement" ? statement.body.at(-1) : statement;
	return last?.type === "ReturnStatement" || last?.type === "ThrowStatement";
}

/**
 * `crust build` defines `__CRUST_BUILT__`; Bun's bundler folds `typeof __CRUST_BUILT__ === "undefined"`
 * and drops the branch it decides only where the test is the condition of an `if` or a conditional,
 * alone or first in a chain it folds whole (`false && x`, `true || x`). Through a variable, a
 * function, or the code after an early return, the guarded code stays in the bundle (after an early
 * return, when the bundle is not minified); an operand before the test in its chain still runs.
 */
export const droppableBuildMarker = defineRule({
	meta: {
		type: "problem",
		docs: { description: "Test the build marker only in a form the bundler drops." },
	},
	create(context) {
		return {
			Identifier(node) {
				if (node.name !== BUILD_MARKER) {
					return;
				}
				const unary = node.parent;
				const test = unary.parent;
				if (
					unary.type !== "UnaryExpression" ||
					unary.operator !== "typeof" ||
					test?.type !== "BinaryExpression" ||
					(test.operator !== "===" && test.operator !== "!==") ||
					test.left !== unary ||
					test.right.type !== "Literal" ||
					test.right.value !== "undefined"
				) {
					context.report({
						node,
						message:
							'Test the build marker as `typeof __CRUST_BUILT__ === "undefined"` (or `!==`), the form a bundler replaces.',
					});
					return;
				}
				const built = test.operator === "!==";
				let condition: ESTree.Node = test;
				while (
					condition.parent.type === "LogicalExpression" &&
					condition.parent.operator === (built ? "||" : "&&")
				) {
					if (condition.parent.left !== condition) {
						context.report({
							node: test,
							message:
								"Put the build-marker test first in its `&&` or `||` chain: a build still evaluates the operands before it.",
						});
						return;
					}
					condition = condition.parent;
				}
				const branch = condition.parent;
				if (branch.type === "ConditionalExpression" && branch.test === condition) {
					return;
				}
				if (branch.type === "IfStatement" && branch.test === condition) {
					if (built && branch.alternate === null && exits(branch.consequent)) {
						context.report({
							node: branch,
							message:
								'Put the source-only code inside `if (typeof __CRUST_BUILT__ === "undefined") { … }`: a bundle that is not minified keeps the code after an early return.',
						});
					}
					return;
				}
				context.report({
					node: test,
					message:
						"Make the build-marker test the condition of an `if` or a `?:`, alone, first in an `&&` chain (`===`) or first in an `||` chain (`!==`): a bundler drops a branch only there, not through a variable, a function or a return.",
				});
			},
			MemberExpression(node) {
				const name =
					node.property.type === "Identifier" && !node.computed
						? node.property.name
						: node.property.type === "Literal"
							? node.property.value
							: undefined;
				if (name === "CRUST_INTERNAL_BUILD") {
					context.report({
						node,
						message:
							'`CRUST_INTERNAL_BUILD` is retired: test `typeof __CRUST_BUILT__ === "undefined"`, which `crust build` defines.',
					});
				}
			},
		};
	},
});
