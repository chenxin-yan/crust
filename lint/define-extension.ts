import { readFileSync, statSync } from "node:fs";
import { dirname, resolve } from "node:path";

import { parseSync } from "vite-plus";
import type { ESTree } from "vite-plus/lint/plugins";

/** A source file and its syntax tree: the one the linter gives a rule, or one read from disk. */
export interface Module {
	readonly path: string;
	readonly text: string;
	readonly program: ESTree.Program;
}

/** Whether `value` is a syntax tree node: oxc's parser and the linter build one ESTree shape, which their types spell apart. */
function isNode(value: unknown): value is ESTree.Node {
	return (
		typeof value === "object" && value !== null && "type" in value && typeof value.type === "string"
	);
}

/** The module at `path`; `undefined` unless a file is there, as for a directory a bundler reads as its `index.ts`. */
export function readModule(path: string): Module | undefined {
	if (statSync(path, { throwIfNoEntry: false })?.isFile() !== true) {
		return undefined;
	}
	const text = readFileSync(path, "utf8");
	const { program } = parseSync(path, text);
	return isNode(program) && program.type === "Program" ? { path, text, program } : undefined;
}

/** The module a relative `specifier` in `module` names; `undefined` for a package or no file. */
export function importedModule(module: Module, specifier: string): Module | undefined {
	return specifier.startsWith(".")
		? readModule(resolve(dirname(module.path), specifier))
		: undefined;
}

/** The name an import or export specifier writes: `name` or `"name"`. */
export function exportName(node: ESTree.ModuleExportName): string {
	return node.type === "Literal" ? node.value : node.name;
}

/** A wrapper that leaves its expression's value unchanged: `x as T`, `x satisfies T`, `x!`, `<T>x`, `(x)`. */
export function isValueWrapper(
	node: ESTree.Node | null | undefined,
): node is
	| ESTree.TSAsExpression
	| ESTree.TSSatisfiesExpression
	| ESTree.TSNonNullExpression
	| ESTree.TSTypeAssertion
	| ESTree.ParenthesizedExpression {
	return (
		node?.type === "TSAsExpression" ||
		node?.type === "TSSatisfiesExpression" ||
		node?.type === "TSNonNullExpression" ||
		node?.type === "TSTypeAssertion" ||
		node?.type === "ParenthesizedExpression"
	);
}

/** `node` inside its value wrappers. */
export function unwrapped(node: ESTree.Node): ESTree.Node {
	let inner = node;
	while (isValueWrapper(inner)) {
		inner = inner.expression;
	}
	return inner;
}

/**
 * Where `module` imports its local `name` from: the module and the export read there, `"default"`
 * for a default import. `undefined` when `name` is not imported, comes from a package, or is a
 * namespace.
 */
export function importedBinding(
	module: Module,
	name: string,
): { readonly module: Module; readonly name: string } | undefined {
	for (const statement of module.program.body) {
		const binding =
			statement.type === "ImportDeclaration"
				? statement.specifiers.find((specifier) => specifier.local.name === name)
				: undefined;
		if (statement.type === "ImportDeclaration" && binding !== undefined) {
			const from =
				binding.type === "ImportNamespaceSpecifier"
					? undefined
					: importedModule(module, statement.source.value);
			return (
				from && {
					module: from,
					name: binding.type === "ImportSpecifier" ? exportName(binding.imported) : "default",
				}
			);
		}
	}
	return undefined;
}

/** Each node under `node`, depth first. */
function* nodes(node: unknown): Generator<ESTree.Node> {
	if (Array.isArray(node)) {
		for (const child of node) {
			yield* nodes(child);
		}
		return;
	}
	if (!isNode(node)) {
		return;
	}
	yield node;
	for (const [key, child] of Object.entries(node)) {
		if (key !== "parent" && key !== "tokens" && key !== "comments") {
			yield* nodes(child);
		}
	}
}

/** The names `defineExtension` has in `program`: its own, and the name an import gives it (`{ defineExtension as define }`). */
export function defineExtensionNames(program: ESTree.Program): Set<string> {
	const names = new Set(["defineExtension"]);
	for (const statement of program.body) {
		if (statement.type === "ImportDeclaration") {
			for (const specifier of statement.specifiers) {
				if (
					specifier.type === "ImportSpecifier" &&
					exportName(specifier.imported) === "defineExtension"
				) {
					names.add(specifier.local.name);
				}
			}
		}
	}
	return names;
}

/** Whether `callee` calls `defineExtension`: by one of its `names`, or as a namespace's member (`core.defineExtension`). */
export function isDefineExtension(callee: ESTree.Node, names: ReadonlySet<string>): boolean {
	return callee.type === "Identifier"
		? names.has(callee.name)
		: callee.type === "MemberExpression" &&
				!callee.computed &&
				callee.property.type === "Identifier" &&
				callee.property.name === "defineExtension";
}

/** The id argument of each `defineExtension()` call in `module`. */
export function defineExtensionArguments(module: Module): Array<ESTree.Node> {
	const names = defineExtensionNames(module.program);
	const ids: Array<ESTree.Node> = [];
	for (const node of nodes(module.program)) {
		const id = node.type === "CallExpression" ? node.arguments[0] : undefined;
		if (
			node.type === "CallExpression" &&
			id !== undefined &&
			isDefineExtension(node.callee, names)
		) {
			ids.push(id);
		}
	}
	return ids;
}

/** The string a top-level `const` named `name` holds in `module`, declared there or imported from a relative module. */
function constValue(module: Module, name: string): string | undefined {
	const imported = importedBinding(module, name);
	if (imported !== undefined) {
		return constValue(imported.module, imported.name);
	}
	for (const statement of module.program.body) {
		const declaration =
			statement.type === "ExportNamedDeclaration" ? statement.declaration : statement;
		if (declaration?.type === "VariableDeclaration" && declaration.kind === "const") {
			const declarator = declaration.declarations.find(
				(candidate) => candidate.id.type === "Identifier" && candidate.id.name === name,
			);
			if (declarator?.init) {
				return idValue(declarator.init, module);
			}
		}
	}
	return undefined;
}

/**
 * The id a `defineExtension()` argument in `module` stands for, inside any value wrappers: a string or template as written, or
 * the string a top-level `const` holds, declared in the module or imported from a relative module.
 * Else the argument qualified by the module's path, which matches no other module's id.
 */
function idValue(wrapped: ESTree.Node, module: Module): string {
	const argument = unwrapped(wrapped);
	if (argument.type === "Literal" && typeof argument.value === "string") {
		return argument.value;
	}
	if (argument.type === "TemplateLiteral") {
		return module.text.slice(argument.start + 1, argument.end - 1);
	}
	if (argument.type === "Identifier") {
		return constValue(module, argument.name) ?? `${module.path}#${argument.name}`;
	}
	return `${module.path}#${argument.start}`;
}

/** The ids of the Extensions `module` defines. */
export function extensionIds(module: Module): Set<string> {
	return new Set(defineExtensionArguments(module).map((argument) => idValue(argument, module)));
}
