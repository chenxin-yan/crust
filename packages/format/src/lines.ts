import { ansi } from "./ansi.ts";

// oxlint-disable-next-line no-control-regex -- CSI and its C1 spelling.
const sgrPattern = /^(?:\u001b\[|\u009b)([\d;:]*)m$/;
// oxlint-disable-next-line no-control-regex -- OSC 8 terminated by BEL or ST.
const osc8Pattern = /^(?:\u001b\]|\u009d)8;[^;]*;([\s\S]*?)(\u0007|\u001b\\|\u009c)$/;
let boundary: RegExp | undefined;

/** Retain the active SGR attributes, not an ever-growing history of every style in the input. */
function update(styles: Map<number, string>, parameters: string): void {
	const parts = parameters.split(";");
	for (let i = 0; i < parts.length; i++) {
		const start = i;
		const part = parts[i] ?? "";
		const code = Number(part.split(":", 1)[0]);
		if (code === 0) {
			styles.clear();
			continue;
		}
		if (code === 22) {
			styles.delete(1);
			styles.delete(2);
			continue;
		}
		if (code === 54 || code === 75) {
			// Frame/encircle and superscript/subscript each share a reset.
			styles.delete(code === 54 ? 51 : 73);
			styles.delete(code === 54 ? 52 : 74);
			continue;
		}
		if (code === 55) {
			styles.delete(53);
			continue;
		}
		if ((code >= 23 && code <= 29) || code === 39 || code === 49 || code === 59) {
			styles.delete(code < 30 ? code - 20 : code - 1);
			continue;
		}
		// Semicolon-form indexed and RGB color components aren't independent SGR codes.
		if ((code === 38 || code === 48 || code === 58) && !part.includes(":")) {
			const mode = Number(parts[i + 1]);
			i += mode === 5 ? 2 : mode === 2 ? 4 : 0;
		}
		let key = code;
		if ((code >= 30 && code <= 37) || (code >= 90 && code <= 97)) {
			key = 38;
		} else if ((code >= 40 && code <= 47) || (code >= 100 && code <= 107)) {
			key = 48;
		} else if (code === 21) {
			key = 4;
		} else if (code === 6) {
			key = 5;
		}
		styles.set(key, `\u001b[${parts.slice(start, i + 1).join(";")}m`);
	}
}

/** Every physical line can be padded or followed by unrelated content. */
export function lines(text: string): Array<string> {
	if (text.search(ansi) === -1) {
		return text.split(/\r?\n/);
	}
	// Match whole controls first: even a newline can be part of an OSC payload.
	boundary ??= new RegExp(`${ansi.source}|\\r?\\n`, "g");
	const result: Array<string> = [];
	const styles = new Map<number, string>();
	let link = "";
	let closeLink = "";
	let start = 0;
	let prefix = "";
	function finish(end: number): void {
		result.push(prefix + text.slice(start, end) + closeLink + (styles.size ? "\u001b[0m" : ""));
	}
	for (const match of text.matchAll(boundary)) {
		const control = match[0];
		if (control === "\n" || control === "\r\n") {
			finish(match.index);
			start = match.index + control.length;
			prefix = [...styles.values()].join("") + link;
			continue;
		}
		const sgr = sgrPattern.exec(control);
		if (sgr) {
			update(styles, sgr[1] ?? "");
		}
		const osc = osc8Pattern.exec(control);
		if (osc) {
			link = osc[1] ? control : "";
			closeLink = link ? `\u001b]8;;${osc[2]}` : "";
		}
	}
	finish(text.length);
	return result;
}
