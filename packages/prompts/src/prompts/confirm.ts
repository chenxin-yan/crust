import type { KeypressEvent, TerminalIO, SubmitResult } from "../core/renderer.ts";
import { runPrompt, submit } from "../core/renderer.ts";
import { resolveShortCircuit } from "../core/short-circuit.ts";
import {
	CHECKBOX_CHECKED,
	CHECKBOX_UNCHECKED,
	PREFIX_SUBMITTED,
	PREFIX_SYMBOL,
} from "../core/symbols.ts";
import type { PartialPromptTheme, PromptTheme } from "../core/types.ts";
import { formatCancelled, formatPromptLine, formatSubmitted } from "../core/utils.ts";

export interface ConfirmOptions {
	readonly message?: string | undefined;
	/**
	 * Value used when the user presses Enter without toggling.
	 *
	 * @default true
	 */
	readonly default?: boolean | undefined;
	/** Initial value — if provided, the prompt is skipped and this value is returned immediately */
	readonly initial?: boolean | undefined;
	/**
	 * Label for the affirmative option.
	 *
	 * @default "Yes"
	 */
	readonly active?: string | undefined;
	/**
	 * Label for the negative option.
	 *
	 * @default "No"
	 */
	readonly inactive?: string | undefined;
	readonly theme?: PartialPromptTheme | undefined;
}

interface ConfirmState {
	readonly value: boolean;
}

function handleKey(key: KeypressEvent, state: ConfirmState): ConfirmState | SubmitResult<boolean> {
	if (key.name === "return") {
		return submit(state.value);
	}

	if (key.name === "left" || key.name === "right" || key.name === "tab") {
		return { value: !state.value };
	}

	if (key.name === "h" || key.char === "y" || key.char === "Y") {
		return { value: true };
	}

	if (key.name === "l" || key.char === "n" || key.char === "N") {
		return { value: false };
	}

	return state;
}

const SEPARATOR = " · ";

function renderConfirm(
	state: ConfirmState,
	theme: PromptTheme,
	message: string | undefined,
	activeLabel: string,
	inactiveLabel: string,
): string {
	const prefix = theme.prefix(PREFIX_SYMBOL);
	const msg = theme.message(message ?? "Are you sure?");

	const activeDisplay = state.value
		? `${theme.selected(CHECKBOX_CHECKED)} ${theme.selected(activeLabel)}`
		: `${theme.unselected(CHECKBOX_UNCHECKED)} ${theme.unselected(activeLabel)}`;

	const inactiveDisplay = state.value
		? `${theme.unselected(CHECKBOX_UNCHECKED)} ${theme.unselected(inactiveLabel)}`
		: `${theme.selected(CHECKBOX_CHECKED)} ${theme.selected(inactiveLabel)}`;

	const toggleLine = `${activeDisplay}${SEPARATOR}${inactiveDisplay}`;
	return formatPromptLine(prefix, msg, toggleLine);
}

function renderSubmitted(
	value: boolean,
	theme: PromptTheme,
	message: string | undefined,
	activeLabel: string,
	inactiveLabel: string,
): string {
	const prefix = theme.success(PREFIX_SUBMITTED);
	const msg = theme.message(message ?? "Are you sure?");
	const answer = value ? activeLabel : inactiveLabel;
	return formatSubmitted(prefix, msg, theme.success(answer));
}

/**
 * Ask for confirmation. `initial` skips the prompt. Without a TTY, supply `initial`
 * or an explicit `default` or the prompt throws NonInteractiveError.
 */
export async function confirm(options: ConfirmOptions, io?: TerminalIO): Promise<boolean> {
	const shortCircuit = await resolveShortCircuit(options, io);
	if (shortCircuit.shortCircuited) {
		return shortCircuit.value;
	}
	const { promptIO } = shortCircuit;

	const activeLabel = options.active ?? "Yes";
	const inactiveLabel = options.inactive ?? "No";
	const defaultValue = options.default ?? true;

	const initialState: ConfirmState = {
		value: defaultValue,
	};

	return runPrompt<ConfirmState, boolean>(
		{
			initialState,
			theme: options.theme,
			render: (state, t) => renderConfirm(state, t, options.message, activeLabel, inactiveLabel),
			handleKey,
			renderCancelled: (_state, t) => formatCancelled(t, options.message ?? "Are you sure?"),
			renderSubmitted: (_state, value, t) =>
				renderSubmitted(value, t, options.message, activeLabel, inactiveLabel),
		},
		promptIO,
	);
}
