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

// `-1`, `+1`, `!0` or `~1`: a literal with a sign, which is as much a literal as one without.
const signed = (node: AnyNode | null | undefined): boolean =>
	node?.type === "UnaryExpression" &&
	["-", "+", "!", "~"].includes(node.operator) &&
	node.argument.type === "Literal" &&
	!("regex" in node.argument && node.argument.regex);

/**
 * Whether the source of a command module, as `Bun.Transpiler` prints it (types stripped), allows
 * a stub to stand in for it, judged on its syntax tree:
 *
 * - Top-level statements: `ImportDeclaration` with a specifier, `const` `VariableDeclaration`,
 *   `FunctionDeclaration`, and `ExportNamedDeclaration` of such a `const` or of specifiers
 *   without `source`.
 * - A top-level `const` initializer runs nothing by its shape: literals (with a sign: `-1`, `!0`), identifiers, arrow and
 *   function expressions, object (without getters or setters) and array literals of these, and a
 *   `defineCommand()` call (imported from `@crustjs/core`, by name or on its namespace) with any chain of method calls after
 *   it, each with such arguments. A template literal's substitutions and a computed key hold only what becomes text
 *   without running code (literals, templates of them, and `const`s of those): converting an
 *   object would call its `toString`.
 * - No `import.meta`, and no read of `require`, `module`, `exports`, `__dirname` or
 *   `__filename`: those differ in the module a stub loads.
 * - A name a top-level initializer reads as the module loads is the module's own, a function or a
 *   `const` in it: an import or a global may have another value by the time a stub loads the
 *   module (`export let` reassigned before `execute()`). A name inside a function body is not read
 *   at load.
 * - Each exported `const` is initialized by a `defineCommand()` call chain, not a name: a name
 *   (`export const run = shared`) holds a definition the module does not own, imported or local.
 * - The binding of an exported `const` is read nowhere but its declarator and export specifiers,
 *   so the real definition cannot leak from the module. Reads are counted on the tree, without
 *   scopes: a shorthand property is a read, a property key, member name or label is not, and a
 *   same-named inner binding counts, which only keeps a module eager.
 * - A stub copies each command's name and metadata at build time, so they must be the same on
 *   every machine by their shape: the name and metadata arguments of `defineCommand()`, and the
 *   arguments of the method calls after it, hold only literals, `undefined`, object, array and
 *   template literals of these, and names of top-level `const`s whose initializers follow the
 *   same rule. An import, a global, a member expression or any other expression keeps the
 *   module eager.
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
	const coreNamespaces = new Set<string>();
	for (const node of program.body) {
		if (node.type === "ImportDeclaration" && node.source.value === "@crustjs/core") {
			for (const specifier of node.specifiers) {
				if (specifier.type === "ImportNamespaceSpecifier") {
					coreNamespaces.add(specifier.local.name);
				}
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
	// `defineCommand`, or `core.defineCommand` on a namespace import: Core's own function either way.
	const namesDefineCommand = (callee: AnyNode): boolean =>
		callee.type === "Identifier"
			? defineCommandNames.has(callee.name)
			: callee.type === "MemberExpression" &&
				!callee.computed &&
				!callee.optional &&
				callee.object.type === "Identifier" &&
				coreNamespaces.has(callee.object.name) &&
				callee.property.type === "Identifier" &&
				callee.property.name === "defineCommand";
	const definesCommand = (node: AnyNode | null | undefined): boolean =>
		node?.type === "CallExpression" &&
		(namesDefineCommand(node.callee) ||
			(node.callee.type === "MemberExpression" && definesCommand(node.callee.object)));
	const ownFunctions = new Set(
		program.body.flatMap((node) => {
			const declaration = node.type === "ExportNamedDeclaration" ? node.declaration : node;
			return declaration?.type === "FunctionDeclaration" ? [declaration.id.name] : [];
		}),
	);
	// A value that becomes text without running code: a template substitution or a computed key
	// converts its value, which calls an object's `toString` or `Symbol.toPrimitive`.
	const primitive = (
		node: AnyNode | null | undefined,
		seen: ReadonlySet<string> = new Set(),
	): boolean => {
		switch (node?.type) {
			case "Literal":
				return !("regex" in node && node.regex);
			case "UnaryExpression":
				return signed(node);
			case "TemplateLiteral":
				return node.expressions.every((expression) => primitive(expression, seen));
			case "Identifier":
				// One of this module's consts must itself be such a value, and not through itself.
				if (initializers.has(node.name)) {
					return (
						!seen.has(node.name) &&
						primitive(initializers.get(node.name), new Set([...seen, node.name]))
					);
				}
				// Any other name is an import or a global, which the check of names read at load
				// refuses with its own reason; `defineCommand` passes that check, and is a function.
				return !ownFunctions.has(node.name) && !defineCommandNames.has(node.name);
			default:
				return false;
		}
	};
	const pure = (node: AnyNode | null): boolean => {
		switch (node?.type) {
			case "Literal":
			case "Identifier":
			case "ArrowFunctionExpression":
			case "FunctionExpression":
				return true;
			case "UnaryExpression":
				return signed(node);
			case "TemplateLiteral":
				return node.expressions.every((expression) => primitive(expression));
			case "ArrayExpression":
				return node.elements.every(
					(element) => element === null || (element.type !== "SpreadElement" && pure(element)),
				);
			case "ObjectExpression":
				return node.properties.every(
					(property) =>
						property.type === "Property" &&
						// A getter or setter runs when whoever receives the object reads or copies it.
						property.kind === "init" &&
						(!property.computed || primitive(property.key)) &&
						pure(property.value),
				);
			case "CallExpression": {
				const callee = node.callee;
				const chained =
					namesDefineCommand(callee) ||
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
				return `runs code as it loads (const ${name})`;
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
			reason: `reads ${ambient}`,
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
		// A stub copies the definition a name evaluates to at build time; only one declared here by a
		// defineCommand() call is the module's own, which nothing else holds.
		if (!definesCommand(initializers.get(local))) {
			return {
				exports: {},
				exportsDefinition,
				reason: `exports ${local}, whose value is not a defineCommand() call in it`,
			};
		}
		if ((reads.get(local) ?? 0) > 0) {
			return {
				exports: {},
				exportsDefinition,
				reason: `refers to its own export ${local}`,
			};
		}
	}
	const constant = new Map(
		[...declared].flatMap(([name, count]) =>
			count === 1 ? [[name, initializers.get(name)] as const] : [],
		),
	);
	const imported = new Set(
		program.body.flatMap((node) =>
			node.type === "ImportDeclaration"
				? node.specifiers.map((specifier) => specifier.local.name)
				: [],
		),
	);
	const functions = new Set(
		program.body.flatMap((node) => (node.type === "FunctionDeclaration" ? [node.id.name] : [])),
	);
	const followed = (node: AnyNode | null | undefined, seen: ReadonlySet<string>) =>
		node?.type === "Identifier" && constant.has(node.name) && !seen.has(node.name)
			? { node: constant.get(node.name), seen: new Set(seen).add(node.name) }
			: { node, seen };
	// What a command's name or metadata reads that may differ between machines, or nothing.
	const variable = (
		start: AnyNode | null | undefined,
		from: ReadonlySet<string>,
	): string | undefined => {
		const { node, seen } = followed(start, from);
		if (node === null || node === undefined) {
			return undefined;
		}
		switch (node.type) {
			case "Literal":
				return "regex" in node || "bigint" in node ? `the literal ${node.raw}` : undefined;
			case "UnaryExpression":
				return signed(node)
					? variable(node.argument, seen)
					: js.slice(node.start, node.end).split("\n")[0];
			case "TemplateLiteral":
				return node.expressions.map((expression) => variable(expression, seen)).find(Boolean);
			case "ArrayExpression":
				return node.elements.map((element) => variable(element, seen)).find(Boolean);
			case "ObjectExpression":
				return node.properties
					.map((property) =>
						property.type === "Property" && property.kind === "init" && !property.method
							? ((property.computed ? variable(property.key, seen) : undefined) ??
								variable(property.value, seen))
							: js.slice(property.start, property.end).split("\n")[0],
					)
					.find(Boolean);
			case "Identifier":
				if (imported.has(node.name)) {
					return `the import ${node.name}`;
				}
				if (functions.has(node.name)) {
					return `the function ${node.name}`;
				}
				return node.name === "undefined" ? undefined : `the global ${node.name}`;
			default:
				return js.slice(node.start, node.end).split("\n")[0];
		}
	};
	const recipe = (node: AnyNode | undefined) => {
		const resolved = followed(node, new Set()).node;
		return (
			resolved?.type === "ArrowFunctionExpression" ||
			resolved?.type === "FunctionExpression" ||
			(resolved?.type === "Identifier" && functions.has(resolved.name))
		);
	};
	// The name and metadata of `defineCommand(name, metadata, recipe)` or `defineCommand(name,
	// recipe)`, then every argument of a method called on the definition, such as `.as(name)`.
	const definitionReads = (
		start: AnyNode | null | undefined,
		from: ReadonlySet<string>,
	): string | undefined => {
		const { node, seen } = followed(start, from);
		if (node?.type !== "CallExpression") {
			return undefined;
		}
		const [name, metadata] = node.arguments;
		return node.callee.type === "MemberExpression" && !namesDefineCommand(node.callee)
			? (node.arguments.map((argument) => variable(argument, seen)).find(Boolean) ??
					definitionReads(node.callee.object, seen))
			: (variable(name, seen) ?? (recipe(metadata) ? undefined : variable(metadata, seen)));
	};
	for (const local of new Set(Object.values(exported))) {
		const read = definitionReads(initializers.get(local), new Set([local]));
		if (read !== undefined) {
			return {
				exports: {},
				exportsDefinition,
				reason: `the name or metadata of ${local} reads ${read}`,
			};
		}
	}
	// A name a top-level initializer reads as the module loads must be the module's own (a function
	// or a `const` in it): an import or a global may have another value by the time a stand-in
	// loads the module, such as an `export let` the entry reassigns before `execute()`.
	// The globals no code can reassign, unless an import takes the name.
	const ownNames = new Set([
		...["undefined", "NaN", "Infinity"].filter((name) => !imported.has(name)),
		...declared.keys(),
		...ownFunctions,
		...defineCommandNames,
	]);
	// Walks what `pure` accepts, which is what runs at load: never into a function's body.
	const foreignName = (node: AnyNode | null | undefined): string | undefined => {
		switch (node?.type) {
			case "Identifier":
				return ownNames.has(node.name) ? undefined : node.name;
			case "TemplateLiteral":
				return node.expressions.map(foreignName).find(Boolean);
			case "ArrayExpression":
				return node.elements.map(foreignName).find(Boolean);
			case "ObjectExpression":
				return node.properties
					.flatMap((property) =>
						property.type === "Property"
							? [
									property.computed ? foreignName(property.key) : undefined,
									foreignName(property.value),
								]
							: [],
					)
					.find(Boolean);
			case "CallExpression":
				return [...(namesDefineCommand(node.callee) ? [] : [node.callee]), ...node.arguments]
					.map(foreignName)
					.find(Boolean);
			case "MemberExpression":
				return foreignName(node.object);
			default:
				return undefined;
		}
	};
	for (const [name, initializer] of initializers) {
		const foreign = foreignName(initializer);
		if (foreign !== undefined) {
			return {
				exports: {},
				exportsDefinition,
				reason: `const ${name} reads ${foreign} as the module loads`,
			};
		}
	}
	return { exports: exported, exportsDefinition };
}
