// ────────────────────────────────────────────────────────────────────────────
// Confirm — Yes/no boolean confirmation prompt for @crustjs/prompts
// ────────────────────────────────────────────────────────────────────────────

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

// ────────────────────────────────────────────────────────────────────────────
// Types
// ────────────────────────────────────────────────────────────────────────────

/**
 * Options for the {@link confirm} prompt.
 *
 * @example
 * ```ts
 * const shouldContinue = await confirm({
 *   message: "Do you want to continue?",
 * });
 * ```
 *
 * @example
 * ```ts
 * const agreed = await confirm({
 *   message: "Accept terms?",
 *   active: "Agree",
 *   inactive: "Decline",
 *   default: false,
 * });
 * ```
 */
export interface ConfirmOptions {
	/** The prompt message displayed to the user */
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
	/** Per-prompt theme overrides */
	readonly theme?: PartialPromptTheme | undefined;
}

// ────────────────────────────────────────────────────────────────────────────
// State
// ────────────────────────────────────────────────────────────────────────────

interface ConfirmState {
	readonly value: boolean;
}

// ────────────────────────────────────────────────────────────────────────────
// Keypress handler
// ────────────────────────────────────────────────────────────────────────────

function handleKey(key: KeypressEvent, state: ConfirmState): ConfirmState | SubmitResult<boolean> {
	// Enter — submit current value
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

// ────────────────────────────────────────────────────────────────────────────
// Render
// ────────────────────────────────────────────────────────────────────────────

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

// ────────────────────────────────────────────────────────────────────────────
// Public API
// ────────────────────────────────────────────────────────────────────────────

/**
 * Display an interactive yes/no confirmation prompt.
 *
 * Shows two side-by-side options (default: "Yes" / "No") that the user
 * toggles with arrow keys, h/l, y/n, or Tab, then confirms with Enter.
 *
 * If `initial` is provided, the prompt is skipped and the value is returned
 * immediately — useful for prefilling from CLI flags.
 *
 * In non-interactive environments (no TTY), the `default` value is returned
 * automatically if explicitly provided.
 *
 * @param options - Confirm prompt configuration
 * @returns The user's boolean selection
 * @throws {NonInteractiveError} when the input or output is not a TTY and no `initial` or explicit `default` is provided
 *
 * @example
 * ```ts
 * const proceed = await confirm({
 *   message: "Do you want to continue?",
 * });
 * ```
 *
 * @example
 * ```ts
 * // Custom labels with default value
 * const accepted = await confirm({
 *   message: "Accept the license?",
 *   active: "Accept",
 *   inactive: "Decline",
 *   default: false,
 * });
 * ```
 *
 * @example
 * ```ts
 * // Skip prompt when flag is provided
 * const yes = await confirm({
 *   message: "Continue?",
 *   initial: flags.yes,
 * });
 * ```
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
