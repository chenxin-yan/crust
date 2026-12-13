import type { StandardSchema } from "@crustjs/utils/schema";

import type { TerminalIO } from "../core/renderer.ts";
import { runPrompt } from "../core/renderer.ts";
import { resolveTextShortCircuit } from "../core/short-circuit.ts";
import { PREFIX_SUBMITTED, PREFIX_SYMBOL } from "../core/symbols.ts";
import { createTextSubmitHandler, CURSOR_CHAR } from "../core/text-edit.ts";
import type { TextSubmitState } from "../core/text-edit.ts";
import type {
	PartialPromptTheme,
	PromptTheme,
	SchemaOrValidate,
	ValidateFn,
} from "../core/types.ts";
import { formatCancelled, formatPromptLine, formatSubmitted } from "../core/utils.ts";

interface PasswordBaseOptions {
	readonly message?: string | undefined;
	/**
	 * Character used to mask the input.
	 *
	 * @default "*"
	 */
	readonly mask?: string | undefined;
	/** Initial value — if provided, the prompt is skipped and this value is returned immediately */
	readonly initial?: string | undefined;
	readonly theme?: PartialPromptTheme | undefined;
}

/**
 * Options for the {@link password} prompt.
 *
 * Use `schema` for Standard Schema validation and transformation, or
 * `validate` for a throw-on-failure function. They are mutually exclusive.
 */
export type PasswordOptions<Output = string> = PasswordBaseOptions & SchemaOrValidate<Output>;

const SUBMITTED_MASK_LENGTH = 4;

/** Count code points, the unit `handleTextEdit` moves the cursor by, so each mask char is one step. */
function codePointCount(text: string): number {
	let count = 0;
	for (const _ of text) {
		count++;
	}
	return count;
}

function renderPassword(
	state: TextSubmitState,
	theme: PromptTheme,
	message: string | undefined,
	mask: string,
): string {
	const prefix = theme.prefix(PREFIX_SYMBOL);
	const msg = theme.message(message ?? "Enter a password");

	const beforeMask = mask.repeat(codePointCount(state.value.slice(0, state.cursorPos)));
	const afterMask = mask.repeat(codePointCount(state.value.slice(state.cursorPos)));
	const valueLine = `${beforeMask}${theme.cursor(CURSOR_CHAR)}${afterMask}`;

	let output = formatPromptLine(prefix, msg, valueLine);

	if (state.error !== null) {
		output += `\n  ${theme.error(state.error)}`;
	}

	return output;
}

function renderSubmitted(theme: PromptTheme, message: string | undefined, mask: string): string {
	const prefix = theme.success(PREFIX_SUBMITTED);
	const msg = theme.message(message ?? "Enter a password");
	// Show a fixed number of mask characters regardless of actual length
	const maskedDisplay = theme.success(mask.repeat(SUBMITTED_MASK_LENGTH));
	return formatSubmitted(prefix, msg, maskedDisplay);
}

/**
 * Read masked text or use `initial` (required without a TTY). The submitted mask
 * has a fixed length. A schema also transforms prefilled text.
 */
export function password<Output>(
	options: PasswordBaseOptions & {
		readonly schema: StandardSchema<unknown, Output>;
		readonly validate?: undefined;
	},
	io?: TerminalIO,
): Promise<Output>;
export function password(
	options?: PasswordBaseOptions & {
		readonly schema?: undefined;
		readonly validate?: ValidateFn<string> | undefined;
	},
	io?: TerminalIO,
): Promise<string>;
export async function password<Output>(
	options: PasswordOptions<Output> = {},
	io?: TerminalIO,
): Promise<Output | string> {
	const shortCircuit = await resolveTextShortCircuit("password", options, io);
	if (shortCircuit.shortCircuited) {
		return shortCircuit.value;
	}
	const { promptIO } = shortCircuit;

	const mask = options.mask ?? "*";

	const initialState: TextSubmitState = {
		value: "",
		cursorPos: 0,
		error: null,
	};

	return runPrompt<TextSubmitState, Output | string>(
		{
			initialState,
			theme: options.theme,
			render: (state, t) => renderPassword(state, t, options.message, mask),
			handleKey: createTextSubmitHandler<Output>(options.schema, options.validate),
			renderCancelled: (_state, t) => formatCancelled(t, options.message ?? "Enter a password"),
			renderSubmitted: (_state, _value, t) => renderSubmitted(t, options.message, mask),
		},
		promptIO,
	);
}
