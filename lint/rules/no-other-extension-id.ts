import { readdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

import { defineRule } from "vite-plus/lint/plugins";
import type { ESTree } from "vite-plus/lint/plugins";

import {
	defineExtensionArguments,
	defineExtensionNames,
	exportName,
	isDefineExtension,
	isValueWrapper,
	readModule,
	unwrapped,
} from "../define-extension.ts";

const ID_PREFIX = "crust:";
const SOURCE_FILE = /\.[cm]?[jt]sx?$/;

/** Whether a module beside `filename` imports its export `name` and passes it to `defineExtension()`. */
function definedBeside(filename: string, name: string): boolean {
	const dir = dirname(filename);
	return readdirSync(dir).some((entry) => {
		const path = join(dir, entry);
		const sibling = path !== filename && SOURCE_FILE.test(entry) ? readModule(path) : undefined;
		if (sibling === undefined) {
			return false;
		}
		const locals = new Set(
			sibling.program.body.flatMap((statement) =>
				statement.type === "ImportDeclaration" && resolve(dir, statement.source.value) === filename
					? statement.specifiers.flatMap((specifier) =>
							specifier.type === "ImportSpecifier" && exportName(specifier.imported) === name
								? [specifier.local.name]
								: [],
						)
					: [],
			),
		);
		return defineExtensionArguments(sibling).some((argument) => {
			const id = unwrapped(argument);
			return id.type === "Identifier" && locals.has(id.name);
		});
	});
}

/** `node` with the value wrappers around it (`as const`, `satisfies`, `!`, parentheses): the expression its parent reads. */
function wrapped(node: ESTree.Node): ESTree.Node {
	let outer = node;
	while (isValueWrapper(outer.parent) && outer.parent.expression === outer) {
		outer = outer.parent;
	}
	return outer;
}

/** Whether `node` is the id argument of a `defineExtension(id)` call, `defineExtension` going by one of `names`. */
function definesExtension(node: ESTree.Node, names: ReadonlySet<string>): boolean {
	const value = wrapped(node);
	const call = value.parent;
	return (
		call?.type === "CallExpression" &&
		call.arguments[0] === value &&
		isDefineExtension(call.callee, names)
	);
}

/**
 * An Extension's `"crust:<id>"` is written only where the Extension is defined, so no other code
 * depends on it by name. A string or template that starts with `crust:` passes as the argument of
 * `defineExtension()`, or as the initializer of a `const` that is passed to `defineExtension()` in
 * the same file, or that is exported and passed to `defineExtension()` by a module in the same
 * directory that imports it by name (a package-local `id.ts`). `defineExtension` is recognized by
 * its imported name or as a namespace's member (`core.defineExtension()`), and an id or a constant
 * passes inside `as`, `satisfies`, `!` and parentheses. Not checked: a string built at runtime.
 */
export const noOtherExtensionId = defineRule({
	meta: {
		type: "problem",
		docs: { description: "Write an Extension's id only where the Extension is defined." },
	},
	create(context) {
		const names = defineExtensionNames(context.sourceCode.ast);
		function check(node: ESTree.StringLiteral | ESTree.TemplateLiteral, id: string): void {
			if (definesExtension(node, names)) {
				return;
			}
			const value = wrapped(node);
			const declarator = value.parent;
			if (
				declarator?.type === "VariableDeclarator" &&
				declarator.init === value &&
				declarator.parent.type === "VariableDeclaration" &&
				declarator.parent.kind === "const" &&
				(context.sourceCode
					.getDeclaredVariables(declarator)
					.some((variable) =>
						variable.references.some((reference) => definesExtension(reference.identifier, names)),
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
