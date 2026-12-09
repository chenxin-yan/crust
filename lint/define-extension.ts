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

/** The module at `path`; `undefined` unless a file is there, as for a directory a bundler reads as its `index.ts`. */
export function readModule(path: string): Module | undefined {
	if (statSync(path, { throwIfNoEntry: false })?.isFile() !== true) {
		return undefined;
	}
	const text = readFileSync(path, "utf8");
	// oxc parses this tree and the linter's, so the two have one shape.
	return { path, text, program: parseSync(path, text).program as unknown as ESTree.Program };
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

/** Each node under `node`, depth first. */
function* nodes(node: unknown): Generator<ESTree.Node> {
	if (Array.isArray(node)) {
		for (const child of node) {
			yield* nodes(child);
		}
		return;
	}
	if (typeof node !== "object" || node === null || !("type" in node)) {
		return;
	}
	yield node as ESTree.Node;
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
export function defineExtensionArguments(module: Module): ESTree.Node[] {
	const names = defineExtensionNames(module.program);
	const ids: ESTree.Node[] = [];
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
	for (const statement of module.program.body) {
		if (statement.type === "ImportDeclaration") {
			const specifier = statement.specifiers.find(
				(binding) => binding.type === "ImportSpecifier" && binding.local.name === name,
			);
			if (specifier?.type === "ImportSpecifier") {
				const from = importedModule(module, statement.source.value);
				return from && constValue(from, exportName(specifier.imported));
			}
			continue;
		}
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
 * The id a `defineExtension()` argument in `module` stands for: a string or template as written, or
 * the string a top-level `const` holds, declared in the module or imported from a relative module.
 * Else the argument qualified by the module's path, which matches no other module's id.
 */
function idValue(argument: ESTree.Node, module: Module): string {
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
