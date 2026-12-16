import { defineRule } from "vite-plus/lint/plugins";

/** Keep optional commands separately importable and distinguish them from renaming a command. */
export const commandOptions = defineRule({
	meta: {
		type: "problem",
		docs: { description: "Use command for an imported contribution and commandName for a name." },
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
						message:
							"Pass an imported command to the base factory instead of exporting a WithCommand variant.",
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
				const type = node.typeAnnotation?.typeAnnotation;
				const types = type?.type === "TSUnionType" ? type.types : [type];
				if (types.some((t) => t?.type === "TSStringKeyword" || t?.type === "TSBooleanKeyword")) {
					context.report({
						node,
						message:
							"Use `commandName` to rename a command. Reserve `command` for an imported command contribution.",
					});
				}
			},
		};
	},
});
