import { relative } from "node:path";

import type { CommandSnapshot } from "@crustjs/core/tooling";
import { bold, dim, green, padEnd, stringWidth, yellow } from "@crustjs/style";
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

const ALL = "all command modules: ";

/**
 * `file: reason` of a kept-eager line, or the reason alone when it names every command module.
 * The file ends at its extension: a path may hold `": "` itself.
 * shortcut: a directory named like `old.ts: x` ends the file early; carry the file and the reason
 * as two fields from discovery if such a path turns up.
 */
export function keptEntry(line: string): { file?: string; reason: string } {
	// A line about every module is read first: its reason may name a file too.
	const all = line.startsWith(ALL);
	const at = all
		? ALL.length - 2
		: (/^.*?\.[cm]?[jt]sx?(?=: )/.exec(line)?.[0].length ?? line.indexOf(": "));
	return all || at <= 0
		? { reason: at < 0 ? line : line.slice(at + 2) }
		: { file: line.slice(0, at), reason: line.slice(at + 2) };
}

/** The one reason that kept every command module eager, when there is one. */
export function keptAllReason(kept: ReadonlyArray<string>): string | undefined {
	return kept.map(keptEntry).find((entry) => entry.file === undefined)?.reason;
}

/** When a command's code loads: on use, at startup, or in a way the build did not work out. */
type Load = "lazy" | "eager" | "unchecked";

// Styled as each tree is printed: whether to colour may change after this module loads.
const mark = (load: Load): string =>
	({ lazy: green("○"), eager: yellow("●"), unchecked: dim("·") })[load];

type TreeRow = { lead: string; load: Load; name: string; note: string };

/**
 * The command tree of one bin, as `next build` prints routes: one row per command with whether
 * it loads on use or at startup, and the project module that defines it (`sources`) or the
 * Extension that added it. Below it, the legend and why each command module stayed eager (`kept`,
 * as `discoverLazyCommands` returns it). `took` is what working it out took, shown on its heading.
 *
 * A command's mark comes from the file `defineCommand()` was called in for it:
 * - lazy when that file is one of `loads.lazy`, or one of `loads.onUse`, which only a lazy
 *   module's imports reach: its row says so, since it loads with that module, not on its own use;
 * - eager when it is one of `loads.startup`;
 * - not checked when the build's graph does not place it: the entry ran in Bun, which may
 *   resolve another file than the target's, and a `require()` may sit in code that never runs.
 *
 * A command without a project file is not checked where an Extension added it, since what the
 * Extension's commands load is its own business, and otherwise takes its parent's mark: a
 * `.command()` child is made in its parent's recipe.
 */
export function commandTreeLines(
	root: CommandSnapshot,
	sources: ReadonlyArray<CommandSource>,
	loads: { lazy: ReadonlySet<string>; startup: ReadonlySet<string>; onUse: ReadonlySet<string> },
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
		// A hidden command is left out, as help leaves it out: `__complete` is not the author's to read.
		const children = Object.entries(node.subCommands).filter(([, child]) => !child.meta.hidden);
		for (const [index, [name, child]] of children.entries()) {
			const last = index === children.length - 1;
			const at = [...path, name];
			// Only a project module is worth naming: a dependency's file is the Extension's business.
			const defined = fileOf.get(at.join("\0"));
			const file =
				defined !== undefined && isWithin(cwd, defined) && !/[\\/]node_modules[\\/]/.test(defined)
					? defined
					: undefined;
			// Not a stand-in itself: it loads with the lazy module that imports it.
			const withImporter = file !== undefined && !loads.lazy.has(file) && loads.onUse.has(file);
			const placed =
				file === undefined
					? undefined
					: loads.lazy.has(file) || withImporter
						? "lazy"
						: loads.startup.has(file)
							? "eager"
							: "unchecked";
			const load: Load =
				placed ??
				(child.extension !== undefined && child.extension !== node.extension
					? "unchecked"
					: parent);
			const top = path.length === 0;
			// The first row opens the tree, as the last closes it.
			const branch = top && index === 0 ? (last ? "─" : "┌") : last ? "└" : "├";
			rows.push({
				lead: `${indent}${branch} `,
				load,
				name,
				// An Extension's id once, on the command it added, not on each command below it.
				// A file the build could not place may not be the one the target loads, so it is not named.
				note:
					file === undefined
						? child.extension !== undefined && child.extension !== node.extension
							? child.extension
							: ""
						: placed === "unchecked"
							? ""
							: `${relative(cwd, file)}${withImporter ? " · loads with its importer" : ""}`,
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
		lines.push(`${dim(lead)}${mark(load)} ${name}${note ? `${pad}${dim(note)}` : ""}`);
	}
	lines.push(
		"",
		`${mark("lazy")} lazy ${dim("(loaded on use)")}   ${mark("eager")} eager ${dim("(loaded at startup)")}${
			rows.some((row) => row.load === "unchecked")
				? `   ${mark("unchecked")} ${dim("not checked")}`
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
