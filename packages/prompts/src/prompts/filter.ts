import type { FuzzyFilterResult } from "../core/fuzzy.ts";
import { fuzzyFilter, highlightMatches } from "../core/fuzzy.ts";
import { handleQueryListKey, setupListPrompt } from "../core/list.ts";
import type { KeypressEvent, TerminalIO, SubmitResult } from "../core/renderer.ts";
import { runPrompt, submit } from "../core/renderer.ts";
import { CURSOR_INDICATOR, PREFIX_SUBMITTED, PREFIX_SYMBOL } from "../core/symbols.ts";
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
} from "../core/utils.ts";

export interface FilterOptions<T> {
	readonly message?: string | undefined;
	/** List of choices — strings or `{ label, value, hint? }` objects */
	readonly choices: ReadonlyArray<Choice<T>>;
	/** Initial value — if provided, the prompt is skipped and this value is returned immediately */
	readonly initial?: T | undefined;
	/** Default value — matches a choice using reference equality for object values. Returned automatically in non-interactive environments. */
	readonly default?: T | undefined;
	/** Placeholder text shown when the query input is empty */
	readonly placeholder?: string | undefined;
	/**
	 * Maximum number of visible filtered results before scrolling.
	 *
	 * @default 10
	 */
	readonly maxVisible?: number | undefined;
	readonly theme?: PartialPromptTheme | undefined;
}

interface FilterState<T> {
	readonly query: string;
	readonly cursorPos: number;
	/** All normalized choices (unfiltered) */
	readonly choices: ReadonlyArray<NormalizedChoice<T>>;
	readonly results: ReadonlyArray<FuzzyFilterResult<T, NormalizedChoice<T>>>;
	readonly listCursor: number;
	readonly scrollOffset: number;
}

function createHandleKey<T>(
	maxVisible: number,
): (key: KeypressEvent, state: FilterState<T>) => FilterState<T> | SubmitResult<T> {
	return (key, state) => {
		if (key.name === "return") {
			const result = state.results[state.listCursor];
			if (result) {
				return submit(result.item.value);
			}
			return state;
		}

		return handleQueryListKey(key, state, maxVisible) ?? state;
	};
}

function renderFilter<T>(
	state: FilterState<T>,
	theme: PromptTheme,
	message: string | undefined,
	placeholder: string | undefined,
	maxVisible: number,
): string {
	const prefix = theme.prefix(PREFIX_SYMBOL);
	const msg = theme.message(message ?? "Search and select");

	const queryLine = renderTextWithCursor(state.query, state.cursorPos, theme, placeholder);

	const lines: Array<string> = [formatPromptLine(prefix, msg, queryLine)];

	const totalResults = state.results.length;

	if (totalResults === 0 && state.query.length > 0) {
		lines.push(theme.hint("No matches"));
		return lines.join("\n");
	}

	lines.push(
		...renderChoiceList(
			state.results,
			state.scrollOffset,
			maxVisible,
			(result, resultIndex) => {
				const hint = result.item.hint;
				const label = highlightMatches(result.item.label, result.indices, theme);
				const hintText = hint ? ` ${theme.hint(hint)}` : "";
				return resultIndex === state.listCursor
					? `${theme.cursor(CURSOR_INDICATOR)} ${theme.selected(label)}${hintText}`
					: `  ${theme.unselected(label)}${hintText}`;
			},
			theme.hint,
		),
	);

	return lines.join("\n");
}

function renderSubmitted<T>(
	state: FilterState<T>,
	theme: PromptTheme,
	message: string | undefined,
): string {
	const prefix = theme.success(PREFIX_SUBMITTED);
	const msg = theme.message(message ?? "Search and select");
	const selected = state.results[state.listCursor];
	const label = selected ? selected.item.label : "";
	return formatSubmitted(prefix, msg, theme.success(label));
}

/** Fuzzy-filter choices and return the selected value. Without a TTY, supply `initial` or `default`. */
export function filter<const C extends ReadonlyArray<string>>(
	options: FilterOptions<string> & { readonly choices: C & NotChoiceTuple<C> },
	io?: TerminalIO,
): Promise<string>;
export function filter<T, const C extends ReadonlyArray<Choice<T>> = ReadonlyArray<Choice<T>>>(
	options: FilterOptions<T> & { readonly choices: C & NotChoiceTuple<C> },
	io?: TerminalIO,
): Promise<T>;
export function filter<const C extends ReadonlyArray<Choice<unknown>>>(
	options: FilterOptions<ChoiceValue<C>> & { readonly choices: C },
	io?: TerminalIO,
): Promise<ChoiceValue<C>>;
export async function filter<T>(options: FilterOptions<T>, io?: TerminalIO): Promise<T> {
	const setup = await setupListPrompt<T, T>(
		options,
		options.default === undefined ? [] : [options.default],
		io,
	);
	if (setup.shortCircuited) {
		return setup.value;
	}

	const { choices, cursor, maxVisible, promptIO, scrollOffset } = setup;
	const initialState: FilterState<T> = {
		query: "",
		cursorPos: 0,
		choices,
		results: fuzzyFilter("", choices),
		listCursor: cursor,
		scrollOffset,
	};

	return runPrompt<FilterState<T>, T>(
		{
			initialState,
			theme: options.theme,
			render: (state, resolvedTheme) =>
				renderFilter(state, resolvedTheme, options.message, options.placeholder, maxVisible),
			handleKey: createHandleKey<T>(maxVisible),
			renderCancelled: (_state, t) => formatCancelled(t, options.message ?? "Search and select"),
			renderSubmitted: (state, _value, resolvedTheme) =>
				renderSubmitted(state, resolvedTheme, options.message),
		},
		promptIO,
	);
}
