import { isPlainObject } from "@crustjs/utils/json";
import type { JsonValue } from "@crustjs/utils/json";
import { writeProcessOutput } from "@crustjs/utils/terminal";
import type { TerminalOutput } from "@crustjs/utils/terminal";

import { readField } from "./logger.ts";

export interface SinkOptions {
	/** Destination for complete, newline-terminated events. Defaults to process stderr. */
	readonly output?: TerminalOutput;
}

export function writeLine(output: TerminalOutput | undefined, line: string): void {
	if (output === undefined || output === process.stderr) {
		writeProcessOutput(2, `${line}\n`);
	} else {
		output.write(`${line}\n`);
	}
}

/** JSON escapes C0, but leaves C1 terminal controls and Unicode line separators intact. */
export function escapeControls(text: string): string {
	return text.replaceAll(/[\p{Cc}\p{Bidi_Control}\u2028\u2029]/gu, (char) =>
		char < " "
			? JSON.stringify(char).slice(1, -1)
			: `\\u${char.charCodeAt(0).toString(16).padStart(4, "0")}`,
	);
}

/** Copy only data, never passing application objects or their serialization hooks to JSON.stringify. */
export function safeValue(value: unknown, error: (error: Error) => JsonValue): JsonValue {
	const path = new Set<object>();
	// A sparse array or a chain of shared subtrees can expand far beyond the input's size.
	let remaining = 10_000;
	function copy(item: unknown): JsonValue {
		if (item === null || typeof item === "string" || typeof item === "boolean") {
			return item;
		}
		if (typeof item === "number" || typeof item === "bigint") {
			return typeof item === "number" && Number.isFinite(item) ? item : String(item);
		}
		if (typeof item !== "object") {
			return "[Unsupported]";
		}
		if (path.has(item)) {
			return "[Circular]";
		}
		if (path.size >= 32) {
			return "[Limit]";
		}
		path.add(item);
		try {
			if (Error.isError(item) || item instanceof DOMException) {
				return error(item);
			}
			// Objects with custom serialization may depend on it for redaction.
			if ("toJSON" in item) {
				return "[Unsupported]";
			}
			if (Array.isArray(item)) {
				const { length } = item;
				if (length > remaining) {
					return "[Limit]";
				}
				remaining -= length;
				return Array.from({ length }, (_, index) => copy(readField(item, index)));
			}
			if (!isPlainObject(item)) {
				return "[Unsupported]";
			}
			const keys = Object.keys(item);
			if (keys.length > remaining) {
				return "[Limit]";
			}
			remaining -= keys.length;
			return Object.fromEntries(keys.map((key) => [key, copy(readField(item, key))]));
		} catch {
			return "[Unreadable]";
		} finally {
			path.delete(item);
		}
	}
	return copy(value);
}

export function errorText(error: Error, key: "name" | "message"): string {
	const value = readField(error, key);
	return typeof value === "string" ? value : "[Unreadable]";
}
