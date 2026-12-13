import { setupListPrompt } from "../core/list.ts";
import type { KeypressEvent, TerminalIO, SubmitResult } from "../core/renderer.ts";
import { runPrompt, submit } from "../core/renderer.ts";
import { CURSOR_INDICATOR, PREFIX_SUBMITTED, PREFIX_SYMBOL } from "../core/symbols.ts";
import type {
	Choice,
	ChoiceValue,
	NotChoiceTuple,
	PartialPromptTheme,
	PromptTheme,
} from "../core/types.ts";
import type { NormalizedChoice } from "../core/utils.ts";
import { formatCancelled, formatSubmitted, moveCursor, renderChoiceList } from "../core/utils.ts";

export interface SelectOptions<T> {
	readonly message?: string | undefined;
	/** List of choices — strings or `{ label, value, hint? }` objects */
	readonly choices: ReadonlyArray<Choice<T>>;
	/** Default value — sets the initial cursor position using reference equality for object values. */
	readonly default?: T | undefined;
	/** Initial value — if provided, the prompt is skipped and this value is returned immediately */
	readonly initial?: T | undefined;
	/**
	 * Maximum number of visible choices before scrolling.
	 *
	 * @default 10
	 */
	readonly maxVisible?: number | undefined;
	readonly theme?: PartialPromptTheme | undefined;
}

interface SelectState<T> {
	readonly cursor: number;
	readonly choices: ReadonlyArray<NormalizedChoice<T>>;
	readonly scrollOffset: number;
}

function createHandleKey<T>(
	maxVisible: number,
): (key: KeypressEvent, state: SelectState<T>) => SelectState<T> | SubmitResult<T> {
	return (key, state) => {
		const totalItems = state.choices.length;

		if (key.name === "return") {
			const selected = state.choices[state.cursor];
			if (selected) {
				return submit(selected.value);
			}
			return state;
		}

		if (["up", "down", "k", "j"].includes(key.name)) {
			const delta = key.name === "up" || key.name === "k" ? -1 : 1;
			return {
				...state,
				...moveCursor(state.cursor, totalItems, delta, state.scrollOffset, maxVisible),
			};
		}

		return state;
	};
}

function renderSelect<T>(
	state: SelectState<T>,
	theme: PromptTheme,
	message: string | undefined,
	maxVisible: number,
): string {
	const prefix = theme.prefix(PREFIX_SYMBOL);
	const msg = theme.message(message ?? "Pick an option");
	const lines: Array<string> = [`${prefix} ${msg}`];
	lines.push(
		...renderChoiceList(
			state.choices,
			state.scrollOffset,
			maxVisible,
			(choice, choiceIndex) => {
				const hintText = choice.hint ? ` ${theme.hint(choice.hint)}` : "";
				return choiceIndex === state.cursor
					? `${theme.cursor(CURSOR_INDICATOR)} ${theme.selected(choice.label)}${hintText}`
					: `  ${theme.unselected(choice.label)}${hintText}`;
			},
			theme.hint,
		),
	);

	return lines.join("\n");
}

function renderSubmitted<T>(
	state: SelectState<T>,
	theme: PromptTheme,
	message: string | undefined,
): string {
	const prefix = theme.success(PREFIX_SUBMITTED);
	const msg = theme.message(message ?? "Pick an option");
	const selected = state.choices[state.cursor];
	const label = selected ? selected.label : "";
	return formatSubmitted(prefix, msg, theme.success(label));
}

/** Return the selected choice’s value. Without a TTY, supply `initial` or `default`. */
// Narrowing overloads: widened `readonly string[]` choices keep `string`, and
// non-tuple `readonly Choice<T>[]` (e.g. generic wrappers over SelectOptions<T>)
// stays `Promise<T>`. Both reject literal tuples, which fall through to the last
// overload and narrow the result to the union of their values, so a
// `default`/`initial` outside the literal choices is an error instead of
// silently widening the result. TypeScript reports a failed call against the
// last overload, so the literal one comes last: the error then names the
// `default` and the allowed values.
export function select<const C extends ReadonlyArray<string>>(
	options: SelectOptions<string> & { readonly choices: C & NotChoiceTuple<C> },
	io?: TerminalIO,
): Promise<string>;
export function select<T, const C extends ReadonlyArray<Choice<T>> = ReadonlyArray<Choice<T>>>(
	options: SelectOptions<T> & { readonly choices: C & NotChoiceTuple<C> },
	io?: TerminalIO,
): Promise<T>;
export function select<const C extends ReadonlyArray<Choice<unknown>>>(
	options: SelectOptions<ChoiceValue<C>> & { readonly choices: C },
	io?: TerminalIO,
): Promise<ChoiceValue<C>>;
export async function select<T>(options: SelectOptions<T>, io?: TerminalIO): Promise<T> {
	const setup = await setupListPrompt<T, T>(
		options,
		options.default === undefined ? [] : [options.default],
		io,
	);
	if (setup.shortCircuited) {
		return setup.value;
	}

	const { choices, cursor, maxVisible, promptIO, scrollOffset } = setup;
	const initialState: SelectState<T> = { cursor, choices, scrollOffset };

	return runPrompt<SelectState<T>, T>(
		{
			initialState,
			theme: options.theme,
			render: (state, t) => renderSelect(state, t, options.message, maxVisible),
			handleKey: createHandleKey<T>(maxVisible),
			renderCancelled: (_state, t) => formatCancelled(t, options.message ?? "Pick an option"),
			renderSubmitted: (state, _value, t) => renderSubmitted(state, t, options.message),
		},
		promptIO,
	);
}
