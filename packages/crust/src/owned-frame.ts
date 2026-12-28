// Shared only by the official CLI and its docs. The file and function name
// are local attribution inputs. Never serialize this frame into a report.
interface Frame {
	file: string;
	name: string | undefined;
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
	const match = /^at (?:async )?(?:([^ (]+) \()?(.+):(\d+):(\d+)\)?$/.exec(frame ?? "");
	if (!match) {
		return undefined;
	}
	const [, name, file, row, col] = match;
	const line = Number(row);
	const column = Number(col);
	if (
		!file ||
		file.includes("?") ||
		file.includes("#") ||
		!Number.isSafeInteger(line) ||
		!Number.isSafeInteger(column) ||
		line < 1 ||
		column < 1
	) {
		return undefined;
	}
	return { file, name, type, line, column };
}

// A single bundle can contain first-party and vendor code. Require a unique
// copy of the registered function's source enclosing the throwing position.
export function containsFrame(source: string, owner: CallableFunction, frame: Frame): boolean {
	const lines = source.split("\n");
	const text = lines[frame.line - 1];
	if (!text || frame.column > text.length) {
		return false;
	}
	const offset =
		lines.slice(0, frame.line - 1).reduce((n, s) => n + s.length + 1, 0) + frame.column - 1;
	const body = Function.prototype.toString.call(owner);
	const start = source.indexOf(body);
	return (
		start >= 0 &&
		offset >= start &&
		offset < start + body.length &&
		source.lastIndexOf(body) === start
	);
}
