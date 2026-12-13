import type { StandardSchema } from "@crustjs/utils/schema";

import type { TerminalIO } from "../core/renderer.ts";
import { runPrompt } from "../core/renderer.ts";
import { resolveTextShortCircuit } from "../core/short-circuit.ts";
import { PREFIX_SUBMITTED, PREFIX_SYMBOL } from "../core/symbols.ts";
import { createTextSubmitHandler, renderTextWithCursor } from "../core/text-edit.ts";
import type { TextSubmitState } from "../core/text-edit.ts";
import type {
	PartialPromptTheme,
	PromptTheme,
	SchemaOrValidate,
	ValidateFn,
} from "../core/types.ts";
import { formatCancelled, formatPromptLine, formatSubmitted } from "../core/utils.ts";

interface InputBaseOptions {
	readonly message?: string | undefined;
	/** Placeholder text shown when the input is empty. Overrides the default value as visual placeholder when both are set. */
	readonly placeholder?: string | undefined;
	/** Default value used when the user submits an empty input. Also shown as placeholder text when `placeholder` is not set. */
	readonly default?: string | undefined;
	/** Initial value — if provided, the prompt is skipped and this value is returned immediately */
	readonly initial?: string | undefined;
	readonly theme?: PartialPromptTheme | undefined;
}

/**
 * Options for the {@link input} prompt.
 *
 * Use `schema` for Standard Schema validation and transformation, or
 * `validate` for a throw-on-failure function. They are mutually exclusive.
 *
 * @typeParam Output - the Standard Schema output type. Defaults to `string`
 * when no schema is supplied.
 */
export type InputOptions<Output = string> = InputBaseOptions & SchemaOrValidate<Output>;

function renderInput(
	state: TextSubmitState,
	theme: PromptTheme,
	message: string | undefined,
	placeholder: string | undefined,
	defaultValue: string | undefined,
): string {
	const prefix = theme.prefix(PREFIX_SYMBOL);
	const msg = theme.message(message ?? "Enter a value");

	const effectivePlaceholder = placeholder ?? defaultValue;

	// Default hint shown after header when value is empty and default exists
	// (only when placeholder is explicitly set, to avoid redundancy)
	const defaultHint =
		defaultValue !== undefined && placeholder !== undefined && state.value === ""
			? ` ${theme.hint(`(${defaultValue})`)}`
			: "";

	const valueLine = renderTextWithCursor(state.value, state.cursorPos, theme, effectivePlaceholder);

	let output = formatPromptLine(prefix, msg, valueLine, defaultHint);

	if (state.error !== null) {
		output += `\n  ${theme.error(state.error)}`;
	}

	return output;
}

function renderSubmitted(value: string, theme: PromptTheme, message: string | undefined): string {
	const prefix = theme.success(PREFIX_SUBMITTED);
	const msg = theme.message(message ?? "Enter a value");
	return formatSubmitted(prefix, msg, theme.success(value));
}

/**
 * Read one line or use `initial`. Without a TTY, supply `initial` or `default`.
 * A schema transforms the result, including prefilled text.
 */
export function input<Output>(
	options: InputBaseOptions & {
		readonly schema: StandardSchema<unknown, Output>;
		readonly validate?: undefined;
	},
	io?: TerminalIO,
): Promise<Output>;
export function input(
	options?: InputBaseOptions & {
		readonly schema?: undefined;
		readonly validate?: ValidateFn<string> | undefined;
	},
	io?: TerminalIO,
): Promise<string>;
export async function input<Output>(
	options: InputOptions<Output> = {},
	io?: TerminalIO,
): Promise<Output | string> {
	const shortCircuit = await resolveTextShortCircuit("input", options, io);
	if (shortCircuit.shortCircuited) {
		return shortCircuit.value;
	}
	const { promptIO } = shortCircuit;

	const initialState: TextSubmitState = {
		value: "",
		cursorPos: 0,
		error: null,
	};

	return runPrompt<TextSubmitState, Output | string>(
		{
			initialState,
			theme: options.theme,
			render: (state, t) =>
				renderInput(state, t, options.message, options.placeholder, options.default),
			handleKey: createTextSubmitHandler<Output>(options.schema, options.validate, options.default),
			renderCancelled: (_state, t) => formatCancelled(t, options.message ?? "Enter a value"),
			// Show the submitted text: a schema's output may not stringify (e.g. objects).
			renderSubmitted: (state, _value, t) =>
				renderSubmitted(
					state.value === "" && options.default !== undefined ? options.default : state.value,
					t,
					options.message,
				),
		},
		promptIO,
	);
}
