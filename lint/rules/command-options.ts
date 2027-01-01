import { defineRule } from "vite-plus/lint/plugins";

/** Keep optional commands independently installable and command renaming consistent. */
export const commandOptions = defineRule({
	meta: {
		type: "problem",
		docs: {
			description: "Install optional commands as Extensions and rename them with commandName.",
		},
	},
	create(context) {
		return {
			Identifier(node) {
				if (!node.name.endsWith("WithCommand")) {
					return;
				}
				const parent = node.parent;
				if (
					(parent.type === "ExportSpecifier" && parent.exported === node) ||
					(parent.type === "VariableDeclarator" &&
						parent.id === node &&
						parent.parent.parent?.type === "ExportNamedDeclaration") ||
					(parent.type === "FunctionDeclaration" &&
						parent.id === node &&
						parent.parent.type === "ExportNamedDeclaration")
				) {
					context.report({
						node,
						message: "Export a separate Extension instead of a WithCommand variant.",
					});
				}
			},
			TSPropertySignature(node) {
				if (node.key.type !== "Identifier" || node.key.name !== "command") {
					return;
				}
				const owner = node.parent.parent;
				if (
					(owner?.type !== "TSInterfaceDeclaration" && owner?.type !== "TSTypeAliasDeclaration") ||
					!owner.id.name.endsWith("Options")
				) {
					return;
				}
				context.report({
					node,
					message:
						"Use `commandName` to rename a command. Install optional commands as separate Extensions.",
				});
			},
		};
	},
});
