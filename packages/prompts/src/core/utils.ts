import { PREFIX_CANCELLED, SCROLL_INDICATOR } from "./symbols.ts";
import type { Choice, PromptTheme } from "./types.ts";

/**
 * Format the submitted line for a prompt.
 *
 * Produces `"prefix message value"`, `"prefix value"`, `"prefix message"`,
 * or just `"prefix"` depending on which parts are present — ensuring clean
 * spacing with no trailing spaces or `"undefined"`.
 */
export function formatSubmitted(prefix: string, message?: string, value?: string): string {
	const parts = [prefix];
	if (message) {
		parts.push(message);
	}
	if (value) {
		parts.push(value);
	}
	return parts.join(" ");
}

/** @internal The cancelled line the built-in prompts draw: the message dimmed after `✗`. */
export function formatCancelled(theme: PromptTheme, message: string): string {
	return formatSubmitted(theme.error(PREFIX_CANCELLED), theme.hint(message));
}

/** Indent content below a message; without one, put it beside the prefix. */
export function formatPromptLine(
	prefix: string,
	message: string | undefined,
	content: string,
	suffix?: string,
): string {
	const header = message ? `${prefix} ${message}` : prefix;
	const extra = suffix ?? "";
	if (message) {
		return `${header}${extra}\n  ${content}`;
	}
	return `${header}${extra} ${content}`;
}

export const DEFAULT_MAX_VISIBLE = 10;

/** Render a scrollable list with viewport indicators. */
export function renderChoiceList<T>(
	items: ReadonlyArray<T>,
	scrollOffset: number,
	maxVisible: number,
	renderItem: (item: T, index: number) => string,
	hint: (text: string) => string,
): Array<string> {
	const visibleCount = Math.min(items.length, maxVisible);
	const lines: Array<string> = [];
	if (scrollOffset > 0) {
		lines.push(hint(SCROLL_INDICATOR));
	}
	for (let index = scrollOffset; index < scrollOffset + visibleCount; index++) {
		const item = items[index];
		if (item === undefined) {
			break;
		}
		lines.push(renderItem(item, index));
	}
	if (scrollOffset + visibleCount < items.length) {
		lines.push(hint(SCROLL_INDICATOR));
	}
	return lines;
}

/**
 * Calculate the scroll offset to keep the cursor within the visible viewport.
 *
 * Used by select, multiselect, and filter prompts to manage scrolling
 * when the number of items exceeds the visible viewport.
 *
 * @returns The new scroll offset
 */
export function calculateScrollOffset(
	cursor: number,
	scrollOffset: number,
	totalItems: number,
	maxVisible: number,
): number {
	const visibleCount = Math.min(totalItems, maxVisible);
	if (visibleCount === 0) {
		return 0;
	}

	// Cursor moved above the viewport — scroll up
	if (cursor < scrollOffset) {
		return cursor;
	}

	// Cursor moved below the viewport — scroll down
	if (cursor >= scrollOffset + visibleCount) {
		return cursor - visibleCount + 1;
	}

	return scrollOffset;
}

interface CursorPosition {
	readonly cursor: number;
	readonly scrollOffset: number;
}

/** @internal Move a list cursor with wrapping and keep it visible. */
export function moveCursor(
	cursor: number,
	totalItems: number,
	delta: -1 | 1,
	scrollOffset: number,
	maxVisible: number,
): CursorPosition {
	if (totalItems === 0) {
		return { cursor: 0, scrollOffset: 0 };
	}
	const nextCursor =
		delta === -1
			? cursor <= 0
				? totalItems - 1
				: cursor - 1
			: cursor >= totalItems - 1
				? 0
				: cursor + 1;
	return {
		cursor: nextCursor,
		scrollOffset: calculateScrollOffset(nextCursor, scrollOffset, totalItems, maxVisible),
	};
}

/** @internal Validate required/min/max constraints shared by multi-selection prompts. */
export function validateSelection(
	selectedCount: number,
	required?: boolean,
	min?: number,
	max?: number,
): string | null {
	if (required && selectedCount === 0) {
		return "At least one item must be selected";
	}
	if (min !== undefined && selectedCount < min) {
		return `Select at least ${min} item${min === 1 ? "" : "s"}`;
	}
	if (max !== undefined && selectedCount > max) {
		return `Select at most ${max} item${max === 1 ? "" : "s"}`;
	}
	return null;
}

/**
 * A normalized choice item with explicit label, value, and optional hint.
 * This is the internal representation used by select, multiselect, and filter prompts.
 */
export interface NormalizedChoice<T> {
	readonly label: string;
	readonly value: T;
	readonly hint?: string | undefined;
}

/**
 * Normalize an array of choices into a consistent `{ label, value, hint? }` format.
 *
 * String choices are converted to `{ label: str, value: str }`.
 * Object choices are passed through as-is.
 *
 * @returns Array of normalized choice objects
 */
export function normalizeChoices<T>(choices: ReadonlyArray<Choice<T>>): Array<NormalizedChoice<T>> {
	return choices.map((choice) => {
		if (typeof choice === "string") {
			// A plain-string Choice<T> is `T & string`, so it is its own value.
			return { label: choice, value: choice };
		}
		return choice;
	});
}
