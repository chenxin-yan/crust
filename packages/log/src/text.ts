import { padEnd, stringWidth, wrap } from "@crustjs/format";
import { bold, createStyle, cyan, dim, red, yellow } from "@crustjs/style";
import { processStderr } from "@crustjs/utils/terminal";

import { entries } from "./logger.ts";
import type { LogSink } from "./logger.ts";
import { errorText, escapeControls, safeValue, writeLine } from "./sink.ts";
import type { SinkOptions } from "./sink.ts";

interface Field {
	key: string;
	value: string;
	scalar: boolean;
}

function field([name, raw]: [string, unknown]): Field {
	const value = safeValue(raw, (error) => errorText(error, "message"));
	return {
		key: escapeControls(name),
		value: escapeControls(typeof value === "string" ? value : JSON.stringify(value)),
		scalar: raw === null || (typeof raw !== "object" && typeof raw !== "function"),
	};
}

function lines(value: string, width: number): Array<string> {
	return wrap(value, width, { hard: true }).split("\n");
}

function rail(fields: ReadonlyArray<Field>, width: number, mute: (text: string) => string): string {
	let keys = 1;
	let values = 0;
	for (const { key, value } of fields) {
		keys = Math.max(keys, stringWidth(key));
		values = Math.max(values, stringWidth(value));
	}
	const gap = keys + values + 5 <= width ? "  " : " ";
	const prefix = mute("│") + gap;
	const room = width - 1 - 2 * gap.length;
	if (room < 4) {
		// Too little room for two columns that can each fit a wide grapheme.
		const mark = width < 4 ? "" : prefix;
		return fields
			.flatMap(({ key, value }) =>
				lines(mute(`${key}: `) + value, width - stringWidth(mark)).map((line) => mark + line),
			)
			.join("\n");
	}
	// A long key can use more than half the row only if the values still fit.
	const keyWidth = Math.min(keys, Math.max(Math.floor(room / 2), room - Math.max(2, values)));
	const rows: Array<string> = [];
	for (const { key, value } of fields) {
		const left = lines(key, keyWidth);
		const right = lines(value, room - keyWidth);
		for (let i = 0; i < Math.max(left.length, right.length); i++) {
			const label = left[i] ?? "";
			rows.push(prefix + (right[i] ? mute(padEnd(label, keyWidth)) + gap + right[i] : mute(label)));
		}
	}
	return rows.join("\n");
}

/** Adaptive terminal diagnostics, or one severity-prefixed line per event on a pipe. */
export function text({ output }: SinkOptions = {}): LogSink {
	const destination = output ?? processStderr;
	const paint = createStyle({ output: destination });
	const mute = paint(dim);
	const strong = paint(bold);
	const colors = {
		debug: (s: string) => s,
		info: paint(cyan),
		warn: paint(yellow),
		error: paint(red),
	};
	const symbols = { debug: "·", info: "•", warn: "▲", error: "✗" };
	return ({ level, message, fields }) => {
		const terminal = destination.isTTY === true;
		const width = terminal ? Math.max(1, Math.floor(destination.columns || 80)) : Infinity;
		const label = colors[level](terminal ? symbols[level] : padEnd(level, 5));
		const tiny = width < 4;
		const prefix = label + (tiny ? "\n" : terminal ? " " : "  ");
		const body = escapeControls(message);
		const content = terminal
			? lines(body, tiny ? width : width - 2).join(tiny ? "\n" : "\n  ")
			: body;
		let line = prefix + (level === "error" ? strong(content) : content);
		const data = entries(fields).map(field);
		if (data.length) {
			const inline = !terminal || (data.length <= 2 && data.every(({ scalar }) => scalar));
			const suffix = inline
				? "  " + data.map(({ key, value }) => mute(`${key}: `) + value).join(mute(" · "))
				: "";
			line +=
				!terminal || (inline && !line.includes("\n") && stringWidth(line + suffix) <= width)
					? suffix
					: `\n${rail(data, width, mute)}`;
		}
		writeLine(output, level === "debug" ? mute(line) : line);
	};
}
