import { relative } from "node:path";

import type { BuildReport } from "@crustjs/core";
import type { CommandSnapshot } from "@crustjs/core/tooling";
import { padEnd, stringWidth } from "@crustjs/format";
import { bold, dim, green } from "@crustjs/style";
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

type TreeRow = { label: string; note: string | undefined };

function branch(first: boolean, last: boolean): string {
	return first ? (last ? "─" : "┌") : last ? "└" : "├";
}

function treeLines(title: string, command: string, rows: ReadonlyArray<TreeRow>): Array<string> {
	if (rows.length === 0) {
		return [];
	}
	const width = Math.max(...rows.map(({ label }) => stringWidth(label))) + 2;
	return [
		`${bold(title)} ${dim(`· ${command}`)}`,
		...rows.map(({ label, note }) => (note ? padEnd(label, width) + dim(note) : label)),
	];
}

/** Commands and their defining files as seen by the snapshot, not the target runtime. */
export function commandTreeLines(
	root: CommandSnapshot,
	sources: ReadonlyArray<CommandSource>,
	cwd: string,
): Array<string> {
	const fileOf = new Map(sources.map(({ path, file }) => [path.join("\0"), file]));
	const rows: Array<TreeRow> = [];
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
			const marker = branch(path.length === 0 && index === 0, last);
			rows.push({ label: `${dim(indent + marker)} ${name}`, note });
			walk(child, at, `${indent}${last ? " " : "│"} `);
		}
	};
	walk(root, [], "");
	return treeLines("Commands", root.meta.name, rows);
}

export function generatedLines(command: string, report: BuildReport): Array<string> {
	const writers = report.extensions.filter(({ files }) => files.length > 0);
	const rows = writers.map(({ id, files }, index) => ({
		label: `${dim(branch(index === 0, index === writers.length - 1))} ${id}`,
		note: `${files.length} ${files.length === 1 ? "file" : "files"}`,
	}));
	return treeLines("Generated", command, rows);
}
