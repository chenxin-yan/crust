/**
 * What the source of a command module allows for lazy loading: the local name of each export
 * when every top-level statement is one a stub can stand in for, or why the module stays eager.
 *
 * `js` is the module as `Bun.Transpiler` prints it: types stripped, comments dropped, one
 * statement per `;` except function declarations. Allowed: imports with bindings, `const`
 * declarations, function declarations, `export const` and `export { local as name }`. A module
 * that mentions an exported definition anywhere but its declaration and its export could hold
 * the real object where its importers hold the stub, so it stays eager; mentions are counted
 * as identifiers outside strings, so a false match only keeps a module eager.
 *
 * Self-contained, without imports or outer references: the build driver, run by Bun, embeds
 * its source with `Function.prototype.toString`.
 */
export function commandModuleSource(
	js: string,
): { exports: Record<string, string> } | { reason: string } {
	type Token = { kind: "name" | "punct" | "string" | "other"; text: string };
	const tokens: Array<Token> = [];
	// After these a `/` divides; after anything else it starts a regular expression.
	const divides = (token: Token | undefined) =>
		token !== undefined &&
		(token.kind === "string" ||
			token.kind === "other" ||
			(token.kind === "name" &&
				!/^(?:return|typeof|instanceof|in|of|new|delete|void|throw|case|do|else|yield|await)$/.test(
					token.text,
				)) ||
			(token.kind === "punct" && /^[)\]]$/.test(token.text)));
	// Each open bracket; "`" marks a template literal's `${` waiting for its `}`.
	const open: Array<string> = [];
	let i = 0;
	const templateRest = (): boolean => {
		for (; i < js.length; i++) {
			if (js[i] === "\\") {
				i++;
			} else if (js[i] === "`") {
				i++;
				return true;
			} else if (js.startsWith("${", i)) {
				i += 2;
				open.push("`");
				return true;
			}
		}
		return false;
	};
	while (i < js.length) {
		const c = js[i] ?? "";
		if (/\s/.test(c)) {
			i++;
		} else if (js.startsWith("//", i)) {
			const end = js.indexOf("\n", i);
			i = end === -1 ? js.length : end;
		} else if (js.startsWith("/*", i)) {
			const end = js.indexOf("*/", i + 2);
			if (end === -1) {
				return { reason: "its source could not be analysed" };
			}
			i = end + 2;
		} else if (/[\w$]/.test(c)) {
			const match = /^[\w$]+/.exec(js.slice(i))?.[0] ?? c;
			tokens.push({ kind: /^\d/.test(match) ? "other" : "name", text: match });
			i += match.length;
		} else if (c === '"' || c === "'") {
			let end = i + 1;
			while (end < js.length && js[end] !== c) {
				end += js[end] === "\\" ? 2 : 1;
			}
			tokens.push({ kind: "string", text: js.slice(i, end + 1) });
			i = end + 1;
		} else if (c === "`") {
			i++;
			tokens.push({ kind: "string", text: "`" });
			if (!templateRest()) {
				return { reason: "its source could not be analysed" };
			}
		} else if (c === "/" && !divides(tokens.at(-1))) {
			let end = i + 1;
			let inClass = false;
			while (end < js.length && (inClass || js[end] !== "/")) {
				if (js[end] === "\\") {
					end++;
				} else if (js[end] === "[") {
					inClass = true;
				} else if (js[end] === "]") {
					inClass = false;
				} else if (js[end] === "\n") {
					return { reason: "its source could not be analysed" };
				}
				end++;
			}
			end++;
			while (end < js.length && /\w/.test(js[end] ?? "")) {
				end++;
			}
			tokens.push({ kind: "other", text: js.slice(i, end) });
			i = end;
		} else {
			if (c === "(" || c === "[" || c === "{") {
				open.push(c);
			} else if (c === ")" || c === "]" || c === "}") {
				const last = open.pop();
				if (last === "`" && c === "}") {
					i++;
					if (!templateRest()) {
						return { reason: "its source could not be analysed" };
					}
					continue;
				}
				if (last !== { ")": "(", "]": "[", "}": "{" }[c]) {
					return { reason: "its source could not be analysed" };
				}
			}
			const punct = js.startsWith("?.", i) ? "?." : js.startsWith("...", i) ? "..." : c;
			tokens.push({ kind: "punct", text: punct });
			i += punct.length;
		}
	}
	if (open.length > 0) {
		return { reason: "its source could not be analysed" };
	}

	// Top-level statements, each with its depth-0 token positions.
	const statements: Array<Array<{ token: Token; depth: number }>> = [];
	let current: Array<{ token: Token; depth: number }> = [];
	let depth = 0;
	for (const token of tokens) {
		if (token.kind === "punct" && /^[)\]}]$/.test(token.text)) {
			depth--;
		}
		if (depth === 0 && token.kind === "punct" && token.text === ";") {
			if (current.length > 0) {
				statements.push(current);
			}
			current = [];
			continue;
		}
		current.push({ token, depth });
		if (token.kind === "punct" && /^[([{]$/.test(token.text)) {
			depth++;
		}
		const first = current[0]?.token.text;
		const isFunction =
			first === "function" || (first === "async" && current[1]?.token.text === "function");
		if (isFunction && depth === 0 && token.text === "}") {
			statements.push(current);
			current = [];
		}
	}
	if (current.length > 0) {
		statements.push(current);
	}

	const exported: Record<string, string> = {};
	const declarations = new Map<string, number>();
	const listed = new Map<string, number>();
	const snippet = (statement: Array<{ token: Token }>) =>
		statement
			.slice(0, 6)
			.map(({ token }) => token.text)
			.join(" ");
	for (const statement of statements) {
		const words = statement.map(({ token }) => token.text);
		const [first, second] = words;
		if (first === "import") {
			if (statement[1]?.token.kind === "string") {
				return { reason: `has a side-effect-only import of ${words[1]}` };
			}
			continue;
		}
		if (first === "function" || (first === "async" && second === "function")) {
			continue;
		}
		let declaration = statement;
		if (first === "export") {
			if (second === "default") {
				return { reason: "has a default export" };
			}
			if (words.includes("from")) {
				return { reason: `re-exports from ${words.at(-1)}` };
			}
			if (second === "{") {
				const list = statement.slice(2, -1).map(({ token }) => token.text);
				for (let k = 0; k < list.length; k++) {
					const local = list[k] ?? "";
					listed.set(local, (listed.get(local) ?? 0) + 1);
					if (list[k + 1] === "as") {
						exported[(list[k + 2] ?? "").replaceAll(/^["']|["']$/g, "")] = local;
						k += 2;
					} else {
						exported[local] = local;
					}
					if (list[k + 1] === ",") {
						k++;
					}
				}
				continue;
			}
			if (second !== "const") {
				return {
					reason: `exports ${snippet(statement.slice(1))}, which is not a command definition`,
				};
			}
			declaration = statement.slice(1);
		}
		if (declaration[0]?.token.text !== "const") {
			return {
				reason: `has top-level code other than imports, declarations and exports (${snippet(statement)} …)`,
			};
		}
		// Declarators start after `const` and after each depth-0 comma.
		for (let k = 1; k < declaration.length; k++) {
			const name = declaration[k];
			if (name?.token.kind !== "name" || declaration[k + 1]?.token.text !== "=") {
				return {
					reason: `has a top-level declaration other than a plain const (${snippet(statement)} …)`,
				};
			}
			declarations.set(name.token.text, (declarations.get(name.token.text) ?? 0) + 1);
			if (first === "export") {
				exported[name.token.text] = name.token.text;
			}
			while (
				k < declaration.length &&
				!(declaration[k]?.depth === 0 && declaration[k]?.token.text === ",")
			) {
				k++;
			}
		}
	}

	const mentions = new Map<string, number>();
	tokens.forEach((token, index) => {
		const before = tokens[index - 1]?.text;
		// An object key or a label (`{ deploy: … }`) names no binding.
		const key = (before === "{" || before === ",") && tokens[index + 1]?.text === ":";
		if (token.kind === "name" && before !== "." && before !== "?." && !key) {
			mentions.set(token.text, (mentions.get(token.text) ?? 0) + 1);
		}
	});
	for (const local of new Set(Object.values(exported))) {
		const declared = declarations.get(local);
		if (declared !== 1) {
			return { reason: `exports ${local}, which is not a const declared in it` };
		}
		// Its declaration, plus one per `export { local }` naming it.
		const expected = 1 + (listed.get(local) ?? 0);
		if ((mentions.get(local) ?? 0) > expected) {
			return { reason: `refers to its own export ${local} besides declaring and exporting it` };
		}
	}
	return { exports: exported };
}
