import { parseExpressionAt } from "acorn";

// The file is a local attribution input. Never serialize this frame into a report.
interface Frame {
	file: string;
	type: "TypeError" | "ReferenceError" | "RangeError";
	line: number;
	column: number;
}

export function firstFrame(error: unknown): Frame | undefined {
	if (
		!error ||
		typeof error !== "object" ||
		"code" in error ||
		"cause" in error ||
		!("message" in error && "stack" in error && "name" in error)
	) {
		return undefined;
	}
	const prototype: unknown = Object.getPrototypeOf(error);
	const type =
		prototype === TypeError.prototype
			? "TypeError"
			: prototype === ReferenceError.prototype
				? "ReferenceError"
				: prototype === RangeError.prototype
					? "RangeError"
					: undefined;
	if (!type || error.name !== type || typeof error.message !== "string") {
		return undefined;
	}
	const header = `${type}: ${error.message}\n`;
	const stack = error.stack;
	if (typeof stack !== "string" || !stack.startsWith(header)) {
		return undefined;
	}
	const frame = stack.slice(header.length).split("\n", 1)[0]?.trim();
	// V8 emits either "at name (file:line:column)" or "at file:line:column".
	const match = /^at (?:async )?(?:[^ (]+ \()?(.+):(\d+):(\d+)\)?$/.exec(frame ?? "");
	if (!match) {
		return undefined;
	}
	const [, file, row, col] = match;
	const line = Number(row);
	const column = Number(col);
	if (
		!file ||
		(file.startsWith("file:") && (file.includes("?") || file.includes("#"))) ||
		!Number.isSafeInteger(line) ||
		!Number.isSafeInteger(column) ||
		line < 1 ||
		column < 1
	) {
		return undefined;
	}
	return { file, type, line, column };
}

// Bun reformats Function#toString. Locate the registered module-level declarations
// by their bundled names, never by a function name supplied in the stack. Parse
// only the nearest candidate: parsing the entire CLI can exceed the send deadline.
export function owningSite(source: string, sites: Record<string, CallableFunction>, frame: Frame) {
	const lines = source.split("\n");
	const text = lines[frame.line - 1];
	if (!text || frame.column > text.length) {
		return undefined;
	}
	const offset =
		lines.slice(0, frame.line - 1).reduce((n, s) => n + s.length + 1, 0) + frame.column - 1;
	let start = -1;
	let site: string | undefined;
	for (const [code, fn] of Object.entries(sites)) {
		const marker = `function ${fn.name}(`;
		const index = source.indexOf(marker);
		if (index > start && index <= offset && index === source.lastIndexOf(marker)) {
			start = index;
			site = code;
		}
	}
	if (!site) {
		return undefined;
	}
	const from = source.slice(start - 6, start) === "async " ? start - 6 : start;
	const node = parseExpressionAt(source, from, { ecmaVersion: "latest", sourceType: "module" });
	return node.type === "FunctionExpression" && offset < node.end ? site : undefined;
}
