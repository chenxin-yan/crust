import { PassThrough, Writable } from "node:stream";
import { stripVTControlCharacters } from "node:util";

import { stringWidth } from "@crustjs/format";
import type { TerminalInput, TerminalIO, TerminalOutput } from "@crustjs/utils/terminal";

const namedKeys = {
	return: "\r",
	enter: "\r",
	backspace: "\u007f",
	delete: "\u001B[3~",
	up: "\u001B[A",
	down: "\u001B[B",
	right: "\u001B[C",
	left: "\u001B[D",
	home: "\u001B[H",
	end: "\u001B[F",
	tab: "\t",
	space: " ",
	escape: "\u001B",
} as const;

export type NamedKey = keyof typeof namedKeys;

/**
 * Key argument for `keys()` / {@link encodeKey}: named keys get editor
 * autocomplete; `ctrl+<letter>` and single printable characters stay legal.
 */
export type Key = NamedKey | `ctrl+${string}` | (string & {});

function isNamedKey(key: Key): key is NamedKey {
	return Object.hasOwn(namedKeys, key);
}

/**
 * Encode a named terminal key as its raw input sequence.
 *
 * Accepts names from the key table, `ctrl+<letter>` combinations, and single
 * printable characters. Anything else throws — silently typing a misspelled
 * key name (e.g. `"pageup"`) into the prompt would corrupt the test input.
 */
export function encodeKey(key: Key): string {
	if (isNamedKey(key)) {
		return namedKeys[key];
	}

	const ctrl = /^ctrl\+([a-z])$/i.exec(key);
	if (ctrl?.[1]) {
		return String.fromCharCode(ctrl[1].toUpperCase().charCodeAt(0) & 0x1f);
	}

	if (key.length === 1) {
		return key;
	}

	throw new Error(
		`Unsupported key name: ${JSON.stringify(key)}. Use one of ${Object.keys(namedKeys).join(", ")}, ctrl+<letter>, a single character, or type() for literal text.`,
	);
}

class FakeTerminal {
	// One cell per column; a wide character's second column holds "".
	private lines: Array<Array<string>> = [[]];
	// Whether each row continues the row above it: the text wrapped there rather than broke at a newline.
	private continued: Array<boolean> = [false];
	private row = 0;
	// Equal to `columns` after the last column is written: the wrap waits for the next character.
	private column = 0;
	private readonly graphemes = new Intl.Segmenter();
	// An escape sequence cut off at the end of a write, completed by the next one.
	private pending = "";

	constructor(public columns: number) {}

	write(chunk: string): void {
		const text = this.pending + chunk;
		this.pending = "";
		let index = 0;
		while (index < text.length) {
			const rest = text.slice(index);
			// oxlint-disable-next-line eslint/no-control-regex -- an ANSI CSI sequence starts with ESC, a control character the pattern must match.
			const escape = /^\u001B\[([0-?]*)([ -/]*)([@-~])/.exec(rest);
			if (escape) {
				this.handleEscape(escape[1] ?? "", escape[3] ?? "");
				index += escape[0].length;
				continue;
			}
			// oxlint-disable-next-line eslint/no-control-regex -- An OSC sequence starts with ESC and terminates with BEL or ESC followed by backslash.
			const osc = /^\u001B\][^\u0007\u001B]*(?:\u0007|\u001B\\)/.exec(rest);
			if (osc) {
				index += osc[0].length;
				continue;
			}

			// oxlint-disable-next-line eslint/no-control-regex -- an unterminated CSI or OSC prefix starts with ESC, a control character the pattern must match.
			if (/^\u001B(?:\[[0-?]*[ -/]*|\][^\u0007\u001B]*\u001B?)?$/.test(rest)) {
				this.pending = rest;
				return;
			}

			const char = text[index] ?? "";
			if (char === "\r") {
				this.column = 0;
				index++;
			} else if (char === "\n") {
				this.row++;
				this.column = 0;
				this.ensureLine();
				// An explicit line break ends the wrapped line, also in a row written before.
				this.continued[this.row] = false;
				index++;
			} else {
				// Segment the printable run so wide and combined characters land in whole cells.
				// oxlint-disable-next-line eslint/no-control-regex -- the printable run ends at ESC, CR or LF, control characters the pattern must name.
				const run = /^[^\u001B\r\n]+/.exec(rest)?.[0] ?? char;
				for (const { segment } of this.graphemes.segment(run)) {
					this.writeChar(segment);
				}
				index += run.length;
			}
		}
	}

	/** Rejoin wrapped rows and wrap them again at `columns`, as most terminal emulators do on a resize. */
	resize(columns: number): void {
		const logicalLines: Array<{ cells: Array<string>; cursor?: number }> = [];
		for (const [index, cells] of this.lines.entries()) {
			let line = logicalLines.at(-1);
			if (!line || !this.continued[index]) {
				line = { cells: [] };
				logicalLines.push(line);
			}
			if (index === this.row) {
				line.cursor = line.cells.length + this.column;
			}
			line.cells.push(...cells);
		}

		this.columns = columns;
		this.lines = [];
		this.continued = [];
		for (const { cells, cursor } of logicalLines) {
			let row: Array<string> = [];
			this.lines.push(row);
			this.continued.push(false);
			for (const [index, cell] of cells.entries()) {
				// A wide character's second cell ("") never starts a row of its own.
				const width = cell === "" ? 0 : cells[index + 1] === "" ? 2 : 1;
				if (row.length + width > columns) {
					row = [];
					this.lines.push(row);
					this.continued.push(true);
				}
				if (index === cursor) {
					this.row = this.lines.length - 1;
					this.column = row.length;
				}
				row.push(cell);
			}
			if (cursor !== undefined && cursor >= cells.length) {
				this.row = this.lines.length - 1;
				this.column = Math.min(columns, row.length + cursor - cells.length);
			}
		}
	}

	screen(): string {
		let last = this.lines.length - 1;
		while (last > 0 && this.lines[last]?.length === 0) {
			last--;
		}
		return this.lines
			.slice(0, last + 1)
			.map((cells) => cells.join(""))
			.join("\n");
	}

	private handleEscape(parameters: string, command: string): void {
		const count = Number(parameters.replaceAll(/[^0-9]/g, "")) || 1;
		if (command === "A") {
			this.row = Math.max(0, this.row - count);
		} else if (command === "B") {
			this.row += count;
			this.ensureLine();
		} else if (command === "G") {
			this.column = count - 1;
		} else if (command === "J") {
			this.lines[this.row] = (this.lines[this.row] ?? []).slice(0, this.column);
			this.lines.length = this.row + 1;
			this.continued.length = this.row + 1;
		} else if (command === "K") {
			this.lines[this.row] = [];
		}
	}

	private writeChar(char: string): void {
		const width = stringWidth(char);
		this.ensureLine();
		if (width === 0) {
			const cells = this.lines[this.row] ?? [];
			// After a wide character the previous cell is its "" marker; the mark belongs to its first cell.
			const target = cells[this.column - 1] === "" ? this.column - 2 : this.column - 1;
			if (target >= 0) {
				cells[target] = `${cells[target] ?? ""}${char}`;
			}
			return;
		}
		if (this.column + width > this.columns) {
			this.row++;
			this.column = 0;
			this.ensureLine();
			this.continued[this.row] = true;
		}
		const cells = this.lines[this.row] ?? [];
		while (cells.length < this.column) {
			cells.push(" ");
		}
		// Overwriting either half of a wide character ("" marks its second cell) blanks the other half.
		if (cells[this.column] === "") {
			cells[this.column - 1] = " ";
		}
		if (cells[this.column + width] === "") {
			cells[this.column + width] = " ";
		}
		cells[this.column] = char;
		if (width === 2) {
			cells[this.column + 1] = "";
		}
		this.column += width;
	}

	private ensureLine(): void {
		while (this.lines.length <= this.row) {
			this.lines.push([]);
			this.continued.push(false);
		}
	}
}

export interface PromptTestIO {
	readonly io: {
		readonly input: TerminalInput;
		readonly output: TerminalOutput & { readonly rows: number };
	};
	type(text: string): void;
	keys(...namedKeys: Array<Key>): void;
	/**
	 * Change the terminal's size, as a user resizing the window: the screen rewraps at `columns`, as
	 * most terminal emulators do, and the output emits `resize`, as a terminal's stream does on `SIGWINCH`.
	 */
	resize(columns: number, rows: number): void;
	screen(): string;
}

class TestInput extends PassThrough {
	readonly isTTY: boolean;
	isRaw = false;

	constructor(isTTY: boolean) {
		super();
		this.isTTY = isTTY;
	}

	setRawMode(mode: boolean): this {
		this.isRaw = mode;
		return this;
	}
}

/** Create fake TTY streams for testing prompts or applications that render prompts. */
export function createPromptIO({ isTTY = true }: { isTTY?: boolean } = {}): PromptTestIO {
	const input = new TestInput(isTTY);

	const terminal = new FakeTerminal(80);
	const output = Object.assign(
		new Writable({
			write(chunk: Buffer | string, _encoding, callback) {
				terminal.write(chunk.toString());
				callback();
			},
		}),
		{ columns: terminal.columns, rows: 24, isTTY },
	);

	return {
		io: { input, output },
		type: (text) => input.write(text),
		keys: (...keys) => {
			for (const key of keys) {
				input.write(encodeKey(key));
			}
		},
		resize: (columns, rows) => {
			terminal.resize(columns);
			output.columns = columns;
			output.rows = rows;
			output.emit("resize");
		},
		screen: () => stripVTControlCharacters(terminal.screen()),
	};
}

export interface RenderedPrompt<Answer> {
	type(text: string): void;
	keys(...namedKeys: Array<Key>): void;
	screen(): string;
	readonly answer: Promise<Answer>;
}

/** Run a prompt function against fake TTY streams and expose terminal-style controls. */
export function renderPrompt<Options, Answer>(
	prompt: (options: Options, io?: TerminalIO) => Promise<Answer>,
	options: Options,
): RenderedPrompt<Answer> {
	const harness = createPromptIO();
	return {
		type: (text) => harness.type(text),
		keys: (...keys) => harness.keys(...keys),
		screen: () => harness.screen(),
		answer: prompt(options, harness.io),
	};
}
