import { relative } from "node:path";

import type { CommandSnapshot } from "@crustjs/core/tooling";
import { bold, dim, green, padEnd, stringWidth, yellow } from "@crustjs/style";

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

/**
 * One finished step of `crust build`: `✓ Type check   typescript 7.0.2        134 ms`. `tail` is
 * what the step measured, right-aligned and dimmed; `mark` replaces the check for a step that
 * ended with something to read.
 */
export function stepLine(label: string, text: string, tail = "", mark = green("✓")): string {
	return withTail(`${mark} ${padEnd(label, 12)} ${text}`, tail);
}

/** `head` with `tail` dimmed and ending at the column every line's does, or two spaces on. */
function withTail(head: string, tail: string): string {
	const gap = WIDTH - stringWidth(head) - stringWidth(tail);
	return tail ? `${head}${" ".repeat(Math.max(2, gap))}${dim(tail)}` : head;
}

/** `file: reason` of a kept-eager line, or the reason alone when it names every command module. */
function keptEntry(line: string): { file?: string; reason: string } {
	const at = line.indexOf(": ");
	const subject = at < 0 ? "" : line.slice(0, at);
	return subject === "" || subject === "all command modules"
		? { reason: at < 0 ? line : line.slice(at + 2) }
		: { file: subject, reason: line.slice(at + 2) };
}

/** The one reason that kept every command module eager, when there is one. */
export function keptAllReason(kept: ReadonlyArray<string>): string | undefined {
	return kept.map(keptEntry).find((entry) => entry.file === undefined)?.reason;
}

/** When a command's code loads: on use, at startup, or as its Extension decides, which the build does not check. */
type Load = "lazy" | "eager" | "extension";

const MARK: Record<Load, string> = {
	lazy: green("○"),
	eager: yellow("●"),
	extension: dim("·"),
};

type TreeRow = { lead: string; load: Load; name: string; note: string };

/**
 * The command tree of one bin, as `next build` prints routes: one row per command with whether
 * it loads on use or at startup, and the project module that defines it (`sources`) or the
 * Extension that added it. Below it, the legend and why each command module stayed eager (`kept`,
 * as `discoverLazyCommands` returns it). `took` is what working it out took, shown on its heading.
 *
 * A command loads on use when its module is one of `loads.lazy`, and at startup when its module
 * is one of `loads.startup`. One an Extension added from outside the project is marked as that:
 * the Extension loads at startup, but what its commands load, and when, is its own business. Any
 * other loads with its parent: a command made with `.command()` has no module, and a module the
 * bundler's graph does not hold was loaded by whatever defined the parent.
 */
export function commandTreeLines(
	root: CommandSnapshot,
	sources: ReadonlyArray<CommandSource>,
	loads: { lazy: ReadonlySet<string>; startup: ReadonlySet<string> },
	kept: ReadonlyArray<string>,
	cwd: string,
	took = "",
): Array<string> {
	const fileOf = new Map(sources.map(({ path, file }) => [path.join("\0"), file]));
	const rows: Array<TreeRow> = [];
	const walk = (
		node: CommandSnapshot,
		path: ReadonlyArray<string>,
		indent: string,
		parent: Load,
	): void => {
		const children = Object.entries(node.subCommands);
		for (const [index, [name, child]] of children.entries()) {
			const last = index === children.length - 1;
			const at = [...path, name];
			// Only a project module is worth naming: a dependency's file is the Extension's business.
			const defined = fileOf.get(at.join("\0"));
			const file =
				defined !== undefined &&
				!relative(cwd, defined).startsWith("..") &&
				!/[\\/]node_modules[\\/]/.test(defined)
					? defined
					: undefined;
			const load: Load =
				file !== undefined && loads.lazy.has(file)
					? "lazy"
					: file !== undefined && loads.startup.has(file)
						? "eager"
						: file === undefined && child.extension !== undefined
							? "extension"
							: parent;
			const top = path.length === 0;
			// The first row opens the tree, as the last closes it.
			const branch = top && index === 0 ? (last ? "─" : "┌") : last ? "└" : "├";
			rows.push({
				lead: `${indent}${branch} `,
				load,
				name,
				// An Extension's id once, on the command it added, not on each command below it.
				note:
					file === undefined
						? child.extension !== undefined && child.extension !== node.extension
							? child.extension
							: ""
						: relative(cwd, file),
			});
			walk(child, at, `${indent}${last ? " " : "│"} `, load);
		}
	};
	// The root is the entry, which loads at startup.
	walk(root, [], "", "eager");
	if (rows.length === 0) {
		return [];
	}
	const nameWidth = Math.max(...rows.map((row) => stringWidth(row.lead) + stringWidth(row.name)));
	const lines = [withTail(`${bold("Commands")} ${dim(`· ${root.meta.name}`)}`, took)];
	for (const { lead, load, name, note } of rows) {
		const pad = " ".repeat(nameWidth - stringWidth(lead) - stringWidth(name) + 2);
		lines.push(`${dim(lead)}${MARK[load]} ${name}${note ? `${pad}${dim(note)}` : ""}`);
	}
	lines.push(
		"",
		`${MARK.lazy} lazy ${dim("(loaded on use)")}   ${MARK.eager} eager ${dim("(loaded at startup)")}${
			rows.some((row) => row.load === "extension")
				? `   ${MARK.extension} ${dim("from an Extension")}`
				: ""
		}`,
	);
	const entries = kept.flatMap((line) => {
		const { file, reason } = keptEntry(line);
		return file === undefined ? [] : [{ file, reason }];
	});
	if (entries.length > 0) {
		const fileWidth = Math.max(...entries.map((entry) => stringWidth(entry.file)));
		lines.push("", bold("Kept eager"));
		for (const { file, reason } of entries) {
			lines.push(`  ${padEnd(file, fileWidth)}  ${dim(reason)}`);
		}
	}
	return lines;
}
