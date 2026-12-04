import { parse } from "acorn";
import type { AnyNode, Expression, VariableDeclaration } from "acorn";

/** What a command module's source allows for lazy loading ({@link commandModuleSource}). */
export type CommandModuleSource = {
	/** Export name to the local `const` it exports; empty when the module stays eager. */
	exports: Record<string, string>;
	/** Why the module stays eager; absent when its source allows a stub. */
	reason?: string;
	/** Whether it exports a `defineCommand()` result, so a kept module is worth a build line. */
	exportsDefinition: boolean;
};

export const isNode = (value: unknown): value is AnyNode =>
	typeof value === "object" &&
	value !== null &&
	"type" in value &&
	typeof value.type === "string" &&
	"start" in value;

// "ExpressionStatement" -> "an expression statement".
const describe = (node: AnyNode): string => {
	const words =
		node.type === "VariableDeclaration"
			? `${node.kind} declaration`
			: node.type.replaceAll(/(?<=[a-z])(?=[A-Z])/g, " ").toLowerCase();
	return `${/^[aeiou]/.test(words) ? "an" : "a"} ${words}`;
};

// Identifiers that name a property, label or specifier rather than read a binding.
const namesNoBinding = (parent: AnyNode | undefined, key: string): boolean => {
	switch (parent?.type) {
		case "MemberExpression":
			return key === "property" && !parent.computed;
		case "Property":
		case "MethodDefinition":
		case "PropertyDefinition":
			return key === "key" && !parent.computed;
		case "LabeledStatement":
		case "BreakStatement":
		case "ContinueStatement":
		case "MetaProperty":
		case "ImportSpecifier":
		case "ImportDefaultSpecifier":
		case "ImportNamespaceSpecifier":
		case "ExportSpecifier":
			return true;
		default:
			return false;
	}
};

/**
 * Whether the source of a command module, as `Bun.Transpiler` prints it (types stripped), allows
 * a stub to stand in for it, judged on its syntax tree:
 *
 * - Top-level statements: `ImportDeclaration` with a specifier, `const` `VariableDeclaration`,
 *   `FunctionDeclaration`, and `ExportNamedDeclaration` of such a `const` or of specifiers
 *   without `source`.
 * - A top-level `const` initializer runs nothing by its shape: literals, identifiers, arrow and
 *   function expressions, object and array literals and template literals of these, and a
 *   `defineCommand()` call (imported from `@crustjs/core`) with any chain of method calls after
 *   it, each with such arguments.
 * - No `import.meta`, and no read of `require`, `module`, `exports`, `__dirname` or
 *   `__filename`: those differ in the module a stub loads.
 * - The binding of an exported `const` is read nowhere but its declarator and export specifiers,
 *   so the real definition cannot leak from the module. Reads are counted on the tree, without
 *   scopes: a shorthand property is a read, a property key, member name or label is not, and a
 *   same-named inner binding counts, which only keeps a module eager.
 */
export function commandModuleSource(js: string): CommandModuleSource {
	let program;
	try {
		program = parse(js, { ecmaVersion: "latest", sourceType: "module" });
	} catch (error) {
		return {
			exports: {},
			exportsDefinition: false,
			reason: `its source could not be parsed (${error instanceof Error ? error.message : String(error)})`,
		};
	}
	const defineCommandNames = new Set<string>();
	for (const node of program.body) {
		if (node.type === "ImportDeclaration" && node.source.value === "@crustjs/core") {
			for (const specifier of node.specifiers) {
				if (
					specifier.type === "ImportSpecifier" &&
					specifier.imported.type === "Identifier" &&
					specifier.imported.name === "defineCommand"
				) {
					defineCommandNames.add(specifier.local.name);
				}
			}
		}
	}
	const definesCommand = (node: AnyNode | null | undefined): boolean =>
		node?.type === "CallExpression" &&
		((node.callee.type === "Identifier" && defineCommandNames.has(node.callee.name)) ||
			(node.callee.type === "MemberExpression" && definesCommand(node.callee.object)));
	const pure = (node: AnyNode | null): boolean => {
		switch (node?.type) {
			case "Literal":
			case "Identifier":
			case "ArrowFunctionExpression":
			case "FunctionExpression":
				return true;
			case "TemplateLiteral":
				return node.expressions.every(pure);
			case "ArrayExpression":
				return node.elements.every(
					(element) => element === null || (element.type !== "SpreadElement" && pure(element)),
				);
			case "ObjectExpression":
				return node.properties.every(
					(property) =>
						property.type === "Property" &&
						(!property.computed || pure(property.key)) &&
						pure(property.value),
				);
			case "CallExpression": {
				const callee = node.callee;
				const chained =
					(callee.type === "Identifier" && defineCommandNames.has(callee.name)) ||
					(callee.type === "MemberExpression" &&
						!callee.computed &&
						!callee.optional &&
						callee.object.type === "CallExpression" &&
						pure(callee.object));
				return (
					chained &&
					!node.optional &&
					node.arguments.every((argument) => argument.type !== "SpreadElement" && pure(argument))
				);
			}
			default:
				return false;
		}
	};

	const exported: Record<string, string> = {};
	const declared = new Map<string, number>();
	const initializers = new Map<string, Expression | null | undefined>();
	// The declarator ids of top-level consts: declaring a binding is not reading it.
	const declarators = new Set<AnyNode>();
	let exportsDefinition = false;
	let reason: string | undefined;
	const constDeclaration = (declaration: VariableDeclaration, exporting: boolean) => {
		if (declaration.kind !== "const") {
			return `has a top-level ${declaration.kind} declaration`;
		}
		for (const declarator of declaration.declarations) {
			if (declarator.id.type !== "Identifier") {
				return `declares a top-level ${describe(declarator.id).replace(/^an? /, "")} const`;
			}
			const name = declarator.id.name;
			declarators.add(declarator.id);
			declared.set(name, (declared.get(name) ?? 0) + 1);
			initializers.set(name, declarator.init);
			if (exporting) {
				exported[name] = name;
				exportsDefinition ||= definesCommand(declarator.init);
			}
			if (!pure(declarator.init ?? null)) {
				return `runs code as it loads: the initializer of const ${name} is not plain data, a function or a defineCommand() call`;
			}
		}
		return undefined;
	};
	for (const node of program.body) {
		let found: string | undefined;
		switch (node.type) {
			case "ImportDeclaration":
				if (node.specifiers.length === 0) {
					found = `has a side-effect-only import of ${node.source.raw ?? String(node.source.value)}`;
				}
				break;
			case "FunctionDeclaration":
				break;
			case "VariableDeclaration":
				found = constDeclaration(node, false);
				break;
			case "ExportNamedDeclaration":
				if (node.source) {
					found = `re-exports from ${node.source.raw ?? String(node.source.value)}`;
				} else if (node.declaration?.type === "VariableDeclaration") {
					found = constDeclaration(node.declaration, true);
				} else if (node.declaration) {
					found = `exports ${describe(node.declaration)}${"id" in node.declaration && node.declaration.id ? ` ${node.declaration.id.name}` : ""}, which is not a command definition`;
				} else {
					for (const specifier of node.specifiers) {
						if (specifier.local.type === "Identifier") {
							const name =
								specifier.exported.type === "Identifier"
									? specifier.exported.name
									: String(specifier.exported.value);
							exported[name] = specifier.local.name;
						}
					}
				}
				break;
			case "ExportDefaultDeclaration":
				exportsDefinition ||= definesCommand(node.declaration);
				found = "has a default export";
				break;
			case "ExportAllDeclaration":
				found = `re-exports from ${node.source.raw ?? String(node.source.value)}`;
				break;
			default:
				found = `has ${describe(node).replace(/^an? /, "a top-level ")}`;
		}
		reason ??= found;
	}
	for (const local of Object.values(exported)) {
		exportsDefinition ||= declared.get(local) === 1 && definesCommand(initializers.get(local));
	}
	if (reason !== undefined) {
		return { exports: {}, exportsDefinition, reason };
	}

	const reads = new Map<string, number>();
	let ambient: string | undefined;
	const visit = (node: AnyNode, parent: AnyNode | undefined, key: string) => {
		if (node.type === "MetaProperty" && node.meta.name === "import") {
			ambient ??= "import.meta";
		}
		if (node.type === "Identifier") {
			if (!declarators.has(node) && !namesNoBinding(parent, key)) {
				reads.set(node.name, (reads.get(node.name) ?? 0) + 1);
			}
			return;
		}
		const children: Array<[string, unknown]> = Object.entries(node);
		for (const [childKey, value] of children) {
			for (const child of Array.isArray(value) ? value : [value]) {
				if (isNode(child)) {
					visit(child, node, childKey);
				}
			}
		}
	};
	visit(program, undefined, "");
	ambient ??= ["require", "module", "exports", "__dirname", "__filename"].find((name) =>
		reads.has(name),
	);
	if (ambient !== undefined) {
		return {
			exports: {},
			exportsDefinition,
			reason: `reads ${ambient}, which differs in the module a stub loads`,
		};
	}
	for (const local of new Set(Object.values(exported))) {
		if (declared.get(local) !== 1) {
			return {
				exports: {},
				exportsDefinition,
				reason: `exports ${local}, which is not a const declared in it`,
			};
		}
		if ((reads.get(local) ?? 0) > 0) {
			return {
				exports: {},
				exportsDefinition,
				reason: `refers to its own export ${local} besides declaring and exporting it`,
			};
		}
	}
	return { exports: exported, exportsDefinition };
}
