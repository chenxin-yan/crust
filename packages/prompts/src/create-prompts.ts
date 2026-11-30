// ────────────────────────────────────────────────────────────────────────────
// createPrompts — themed prompt instance factory for @crustjs/prompts
// ────────────────────────────────────────────────────────────────────────────

import type { StandardSchema } from "@crustjs/utils/schema";

import type { TerminalIO } from "./core/renderer.ts";
import { defaultTheme } from "./core/theme.ts";
import type { PartialPromptTheme, PromptTheme, ValidateFn } from "./core/types.ts";
import { confirm } from "./prompts/confirm.ts";
import type { ConfirmOptions } from "./prompts/confirm.ts";
import { filter } from "./prompts/filter.ts";
import type { FilterOptions } from "./prompts/filter.ts";
import { input } from "./prompts/input.ts";
import type { InputBaseOptions, InputOptions } from "./prompts/input.ts";
import { multifilter } from "./prompts/multifilter.ts";
import type { MultifilterOptions } from "./prompts/multifilter.ts";
import { multiselect } from "./prompts/multiselect.ts";
import type { MultiselectOptions } from "./prompts/multiselect.ts";
import { password } from "./prompts/password.ts";
import type { PasswordBaseOptions, PasswordOptions } from "./prompts/password.ts";
import { select } from "./prompts/select.ts";
import type { SelectOptions } from "./prompts/select.ts";

/** Configuration for {@link createPrompts}. */
export interface CreatePromptsOptions {
	/**
	 * Partial theme applied to every prompt from this instance.
	 * Per-call `theme` options layer on top; unspecified slots
	 * fall back to `defaultTheme`.
	 */
	readonly theme?: PartialPromptTheme | undefined;
}

/**
 * A set of prompt functions bound to a theme.
 *
 * Same signatures as the bare exports (`input`, `select`, …); the only
 * difference is the theme resolution order: `defaultTheme` ← instance
 * theme ← per-call `theme` option.
 */
export interface PromptsInstance {
	/**
	 * The fully resolved instance theme. Pass to custom `runPrompt`
	 * renderers to match this instance's styling.
	 */
	readonly theme: PromptTheme;
	readonly input: typeof input;
	readonly password: typeof password;
	readonly confirm: typeof confirm;
	readonly select: typeof select;
	readonly multiselect: typeof multiselect;
	readonly filter: typeof filter;
	readonly multifilter: typeof multifilter;
}

/**
 * Create a {@link PromptsInstance} with a theme applied to every prompt.
 *
 * There is no global theme state: theming is explicit, owned by whoever
 * holds the instance.
 *
 * @example
 * ```ts
 * import { createPrompts } from "@crustjs/prompts";
 * import { magenta, cyan } from "@crustjs/style";
 *
 * const p = createPrompts({ theme: { prefix: magenta, success: cyan } });
 * const name = await p.input({ message: "Name?" });
 * ```
 */
export function createPrompts(options: CreatePromptsOptions = {}): PromptsInstance {
	// Snapshot so later mutation of the caller's object can't diverge
	// rendering from the exposed `theme`.
	const overrides = { ...options.theme };
	// Layer instance overrides under per-call overrides; each prompt merges
	// the combined partial onto defaultTheme itself.
	const themed = <O extends { readonly theme?: PartialPromptTheme | undefined }>(opts: O): O => ({
		...opts,
		theme: { ...overrides, ...opts.theme },
	});
	// Overloaded as `input` and `password` are; the branch on `schema` lets each call reach the
	// matching overload of the prompt it forwards to.
	function themedInput<Output>(
		opts: InputBaseOptions & {
			readonly schema: StandardSchema<unknown, Output>;
			readonly validate?: undefined;
		},
		io?: TerminalIO,
	): Promise<Output>;
	function themedInput(
		opts?: InputBaseOptions & {
			readonly schema?: undefined;
			readonly validate?: ValidateFn<string> | undefined;
		},
		io?: TerminalIO,
	): Promise<string>;
	function themedInput<Output>(
		opts?: InputOptions<Output>,
		io?: TerminalIO,
	): Promise<Output | string> {
		const withTheme = themed(opts ?? {});
		return withTheme.schema === undefined ? input(withTheme, io) : input(withTheme, io);
	}
	function themedPassword<Output>(
		opts: PasswordBaseOptions & {
			readonly schema: StandardSchema<unknown, Output>;
			readonly validate?: undefined;
		},
		io?: TerminalIO,
	): Promise<Output>;
	function themedPassword(
		opts?: PasswordBaseOptions & {
			readonly schema?: undefined;
			readonly validate?: ValidateFn<string> | undefined;
		},
		io?: TerminalIO,
	): Promise<string>;
	function themedPassword<Output>(
		opts?: PasswordOptions<Output>,
		io?: TerminalIO,
	): Promise<Output | string> {
		const withTheme = themed(opts ?? {});
		return withTheme.schema === undefined ? password(withTheme, io) : password(withTheme, io);
	}
	return {
		theme: { ...defaultTheme, ...overrides },
		input: themedInput,
		password: themedPassword,
		confirm: (opts: ConfirmOptions, io?: TerminalIO) => confirm(themed(opts), io),
		select: <T>(opts: SelectOptions<T>, io?: TerminalIO) => select(themed(opts), io),
		multiselect: <T>(opts: MultiselectOptions<T>, io?: TerminalIO) => multiselect(themed(opts), io),
		filter: <T>(opts: FilterOptions<T>, io?: TerminalIO) => filter(themed(opts), io),
		multifilter: <T>(opts: MultifilterOptions<T>, io?: TerminalIO) => multifilter(themed(opts), io),
	};
}
