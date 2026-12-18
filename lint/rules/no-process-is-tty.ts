import { defineRule } from "vite-plus/lint/plugins";
import type { ESTree } from "vite-plus/lint/plugins";

const PROCESS_STREAMS = new Set(["stdin", "stdout", "stderr"]);

/** The process stream `node` reads, directly or as an operand of `??`, `||`, `&&` or `?:`. */
function processStream(node: ESTree.Node): string | undefined {
	if (node.type === "LogicalExpression") {
		return processStream(node.left) ?? processStream(node.right);
	}
	if (node.type === "ConditionalExpression") {
		return processStream(node.consequent) ?? processStream(node.alternate);
	}
	return node.type === "MemberExpression" &&
		node.object.type === "Identifier" &&
		node.object.name === "process" &&
		node.property.type === "Identifier" &&
		!node.computed &&
		PROCESS_STREAMS.has(node.property.name)
		? node.property.name
		: undefined;
}

/**
 * `process.stdin`, `process.stdout` and `process.stderr` are created on first read, which costs
 * start-up time; `isTerminal(fd)` answers from the descriptor.
 */
export const noProcessIsTty = defineRule({
	meta: {
		type: "problem",
		docs: { description: "Check a terminal through `isTerminal(fd)`, not a process stream." },
	},
	create(context) {
		return {
			MemberExpression(node) {
				if (
					node.property.type !== "Identifier" ||
					node.computed ||
					node.property.name !== "isTTY"
				) {
					return;
				}
				const stream = processStream(node.object);
				if (stream !== undefined) {
					context.report({
						node,
						message: `Check the terminal with \`isTerminal(fd)\` from \`@crustjs/utils/terminal\`: reading \`process.${stream}\` creates the stream, which costs start-up time.`,
					});
				}
			},
		};
	},
});
