// ────────────────────────────────────────────────────────────────────────────
// Multifilter — Fuzzy-search multi selection for @crustjs/prompts
// ────────────────────────────────────────────────────────────────────────────

import type { FuzzyFilterResult } from "../core/fuzzy.ts";
import { fuzzyFilter, highlightMatches } from "../core/fuzzy.ts";
import { handleQueryListKey, setupListPrompt } from "../core/list.ts";
import type { KeypressEvent, TerminalIO, SubmitResult } from "../core/renderer.ts";
import { runPrompt, submit } from "../core/renderer.ts";
import {
	CHECKBOX_CHECKED,
	CHECKBOX_UNCHECKED,
	CURSOR_INDICATOR,
	PREFIX_SUBMITTED,
	PREFIX_SYMBOL,
} from "../core/symbols.ts";
import { renderTextWithCursor } from "../core/text-edit.ts";
import type {
	Choice,
	ChoiceValue,
	NotChoiceTuple,
	PartialPromptTheme,
	PromptTheme,
} from "../core/types.ts";
import type { NormalizedChoice } from "../core/utils.ts";
import {
	formatCancelled,
	formatPromptLine,
	formatSubmitted,
	renderChoiceList,
	validateSelection,
} from "../core/utils.ts";

// ────────────────────────────────────────────────────────────────────────────
// Types
// ────────────────────────────────────────────────────────────────────────────

/**
 * Options for the {@link multifilter} prompt.
 */
export interface MultifilterOptions<T> {
	/** The prompt message displayed to the user */
	readonly message?: string | undefined;
	/** List of choices — strings or `{ label, value, hint? }` objects */
	readonly choices: ReadonlyArray<Choice<T>>;
	/** Default selected values — pre-selects matching choices */
	readonly default?: ReadonlyArray<T> | undefined;
	/** Initial value — if provided, the prompt is skipped and this value is returned immediately */
	readonly initial?: ReadonlyArray<T> | undefined;
	/**
	 * Whether at least one item must be selected.
	 *
	 * @default false
	 */
	readonly required?: boolean | undefined;
	/** Minimum number of selections required */
	readonly min?: number | undefined;
	/** Maximum number of selections allowed */
	readonly max?: number | undefined;
	/** Placeholder text shown when the query input is empty */
	readonly placeholder?: string | undefined;
	/**
	 * Maximum number of visible filtered results before scrolling.
	 *
	 * @default 10
	 */
	readonly maxVisible?: number | undefined;
	/** Per-prompt theme overrides */
	readonly theme?: PartialPromptTheme | undefined;
}

// ────────────────────────────────────────────────────────────────────────────
// Constants
// ────────────────────────────────────────────────────────────────────────────

const HINT_LINE = "(Type to filter, Space to toggle, Enter to confirm)";

// ────────────────────────────────────────────────────────────────────────────
// State
// ────────────────────────────────────────────────────────────────────────────

interface MultifilterState<T> {
	/** Current query text */
	readonly query: string;
	/** Cursor position within the query text */
	readonly cursorPos: number;
	/** All normalized choices (unfiltered) */
	readonly choices: ReadonlyArray<NormalizedChoice<T>>;
	/** Filtered results matching the current query */
	readonly results: ReadonlyArray<FuzzyFilterResult<T>>;
	/** Cursor position in the filtered results list */
	readonly listCursor: number;
	/** Scroll offset for the filtered results viewport */
	readonly scrollOffset: number;
	/** Indices into `choices` for selected items */
	readonly selected: ReadonlySet<number>;
	/** Current validation error */
	readonly error: string | null;
}

// ────────────────────────────────────────────────────────────────────────────
// Keypress handler
// ────────────────────────────────────────────────────────────────────────────

function createHandleKey<T>(
	maxVisible: number,
	required?: boolean,
	min?: number,
	max?: number,
): (
	key: KeypressEvent,
	state: MultifilterState<T>,
) => MultifilterState<T> | SubmitResult<Array<T>> {
	return (key, state) => {
		if (key.name === "return") {
			const error = validateSelection(state.selected.size, required, min, max);
			if (error) {
				return { ...state, error };
			}

			const selectedValues = state.choices
				.filter((_, i) => state.selected.has(i))
				.map((choice) => choice.value);
			return submit(selectedValues);
		}

		if (key.name === "space") {
			const result = state.results[state.listCursor];
			if (!result) {
				return state;
			}

			const selectedIndex = state.choices.indexOf(result.item);
			if (selectedIndex === -1) {
				return state;
			}

			const selected = new Set(state.selected);
			if (selected.has(selectedIndex)) {
				selected.delete(selectedIndex);
			} else if (max === undefined || selected.size < max) {
				selected.add(selectedIndex);
			}

			return { ...state, selected, error: null };
		}

		const next = handleQueryListKey(key, state, maxVisible);
		return next ? { ...next, error: null } : state;
	};
}

// ────────────────────────────────────────────────────────────────────────────
// Render
// ────────────────────────────────────────────────────────────────────────────

function renderMultifilter<T>(
	state: MultifilterState<T>,
	theme: PromptTheme,
	message: string | undefined,
	placeholder: string | undefined,
	maxVisible: number,
): string {
	const prefix = theme.prefix(PREFIX_SYMBOL);
	const msg = theme.message(message ?? "Search and select");

	const queryLine = renderTextWithCursor(state.query, state.cursorPos, theme, placeholder);

	const lines: Array<string> = [formatPromptLine(prefix, msg, queryLine), theme.hint(HINT_LINE)];

	const totalResults = state.results.length;
	if (totalResults === 0 && state.query.length > 0) {
		lines.push(theme.hint("No matches"));
		if (state.error) {
			lines.push(theme.error(state.error));
		}
		return lines.join("\n");
	}

	lines.push(
		...renderChoiceList(
			state.results,
			state.scrollOffset,
			maxVisible,
			(result, resultIndex) => {
				const choiceIdx = state.choices.indexOf(result.item);
				const choice = state.choices[choiceIdx];
				const checkbox = state.selected.has(choiceIdx)
					? theme.success(CHECKBOX_CHECKED)
					: CHECKBOX_UNCHECKED;
				const label = highlightMatches(result.item.label, result.indices, theme);
				const hintText = choice?.hint ? ` ${theme.hint(choice.hint)}` : "";
				return resultIndex === state.listCursor
					? `${theme.cursor(CURSOR_INDICATOR)} ${checkbox} ${theme.selected(label)}${hintText}`
					: `  ${checkbox} ${theme.unselected(label)}${hintText}`;
			},
			theme.hint,
		),
	);

	if (state.error) {
		lines.push(theme.error(state.error));
	}

	return lines.join("\n");
}

function renderSubmitted<T>(
	state: MultifilterState<T>,
	theme: PromptTheme,
	message: string | undefined,
): string {
	const prefix = theme.success(PREFIX_SUBMITTED);
	const msg = theme.message(message ?? "Search and select");
	const selectedLabels = state.choices
		.filter((_, i) => state.selected.has(i))
		.map((choice) => choice.label)
		.join(", ");

	return formatSubmitted(prefix, msg, theme.success(selectedLabels));
}

// ────────────────────────────────────────────────────────────────────────────
// Public API
// ────────────────────────────────────────────────────────────────────────────

/**
 * Display an interactive fuzzy-filter prompt with checkbox-style multi-selection.
 *
 * Type to filter the list using fuzzy matching. Navigate filtered results with
 * Up/Down arrows, toggle the highlighted item with Space, and confirm with
 * Enter. Matched characters are highlighted in the results.
 *
 * If `initial` is provided, the prompt is skipped and the values are returned
 * immediately.
 *
 * In non-interactive environments (no TTY), the `default` values are returned
 * automatically if provided.
 */
// Narrowing overloads — see `select` for the pattern rationale.
export function multifilter<const C extends ReadonlyArray<string>>(
	options: MultifilterOptions<string> & { readonly choices: C & NotChoiceTuple<C> },
	io?: TerminalIO,
): Promise<Array<string>>;
export function multifilter<T, const C extends ReadonlyArray<Choice<T>> = ReadonlyArray<Choice<T>>>(
	options: MultifilterOptions<T> & { readonly choices: C & NotChoiceTuple<C> },
	io?: TerminalIO,
): Promise<Array<T>>;
export function multifilter<const C extends ReadonlyArray<Choice<unknown>>>(
	options: MultifilterOptions<ChoiceValue<C>> & { readonly choices: C },
	io?: TerminalIO,
): Promise<Array<ChoiceValue<C>>>;
export async function multifilter<T>(
	options: MultifilterOptions<T>,
	io?: TerminalIO,
): Promise<Array<T>> {
	const setup = await setupListPrompt<T, ReadonlyArray<T>>(
		options,
		options.default ?? [],
		io,
		(answer) => validateSelection(answer.length, options.required, options.min, options.max),
	);
	if (setup.shortCircuited) {
		return [...setup.value];
	}

	const { choices, cursor, maxVisible, promptIO, scrollOffset, selected } = setup;
	const results = fuzzyFilter("", choices);

	const initialState: MultifilterState<T> = {
		query: "",
		cursorPos: 0,
		choices,
		results,
		listCursor: cursor,
		scrollOffset,
		selected: new Set(selected),
		error: null,
	};

	return runPrompt<MultifilterState<T>, Array<T>>(
		{
			initialState,
			theme: options.theme,
			render: (state, resolvedTheme) =>
				renderMultifilter(state, resolvedTheme, options.message, options.placeholder, maxVisible),
			handleKey: createHandleKey<T>(maxVisible, options.required, options.min, options.max),
			renderCancelled: (_state, t) => formatCancelled(t, options.message ?? "Search and select"),
			renderSubmitted: (state, _value, resolvedTheme) =>
				renderSubmitted(state, resolvedTheme, options.message),
		},
		promptIO,
	);
}
