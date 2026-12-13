import { relative } from "node:path";

import type { CommandSnapshot } from "@crustjs/core/tooling";
import { bold, dim, green, padEnd, stringWidth } from "@crustjs/style";
import { isWithin } from "@crustjs/utils/path";

import type { CommandSource } from "./snapshot.ts";

/** The column a line's time ends at, when the line is short enough. */
const WIDTH = 78;

/** `134 ms` below a second, `1.2 s` from there. */
export function formatDuration(ms: number): string {
	return ms < 1000 ? `${Math.round(ms)} ms` : `${(ms / 1000).toFixed(1)} s`;
}

/** Decimal units, as a file manager shows them: `812 B`, `117.8 kB`, `111.2 MB`. */
export function formatSize(bytes: number): string {
	if (bytes < 1000) {
		return `${bytes} B`;
	}
	return bytes < 1_000_000
		? `${(bytes / 1000).toFixed(1)} kB`
		: `${(bytes / 1_000_000).toFixed(1)} MB`;
}

/** A finished build step with its measurements aligned at the right. */
export function stepLine(label: string, text: string, tail: string): string {
	const head = `${green("✓")} ${padEnd(label, 12)} ${text}`;
	const gap = WIDTH - stringWidth(head) - stringWidth(tail);
	return `${head}${" ".repeat(Math.max(2, gap))}${dim(tail)}`;
}

/** Commands and their defining files as seen by the snapshot, not the target runtime. */
export function commandTreeLines(
	root: CommandSnapshot,
	sources: ReadonlyArray<CommandSource>,
	cwd: string,
): Array<string> {
	const fileOf = new Map(sources.map(({ path, file }) => [path.join("\0"), file]));
	const rows: Array<{ label: string; note: string | undefined }> = [];
	const walk = (node: CommandSnapshot, path: ReadonlyArray<string>, indent: string): void => {
		const children = Object.entries(node.subCommands).filter(([, child]) => !child.meta.hidden);
		for (const [index, [name, child]] of children.entries()) {
			const last = index === children.length - 1;
			const at = [...path, name];
			const file = fileOf.get(at.join("\0"));
			// For a dependency's command show the Extension id, not a path into node_modules.
			const note =
				file !== undefined && isWithin(cwd, file) && !/[\\/]node_modules[\\/]/.test(file)
					? relative(cwd, file)
					: child.extension !== node.extension
						? child.extension
						: undefined;
			const branch = path.length === 0 && index === 0 ? (last ? "─" : "┌") : last ? "└" : "├";
			rows.push({ label: `${dim(indent + branch)} ${name}`, note });
			walk(child, at, `${indent}${last ? " " : "│"} `);
		}
	};
	walk(root, [], "");
	if (rows.length === 0) {
		return [];
	}
	const width = Math.max(...rows.map(({ label }) => stringWidth(label))) + 2;
	return [
		`${bold("Commands")} ${dim(`· ${root.meta.name}`)}`,
		...rows.map(({ label, note }) => (note ? padEnd(label, width) + dim(note) : label)),
	];
}
