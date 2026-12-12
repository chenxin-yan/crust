import { bindings } from "../api/extension-keys.ts";
import type { Binding } from "../api/extension-keys.ts";
import type {
	BindTextInput,
	ExtensionContext,
	ExtensionDefaults,
	ExtensionSetupContext,
	ExtensionData,
} from "../api/extension.ts";
import type { ArgvParseResult } from "../parsing/parser.ts";
import { validateBoundSchemas } from "../parsing/schema.ts";
import {
	bindStructuredInput,
	convertStructuredInput,
	mergeConvertedInput,
} from "../parsing/structured.ts";
import type { RunInputPayload } from "../types.ts";
import type { CommandNode } from "./node.ts";

function bindingOf(context: ExtensionContext): Binding | null {
	const state = bindings.get(context);
	if (state === undefined) {
		throw new TypeError("Pass the original hook context from this copy of @crustjs/core");
	}
	return state;
}

/**
 * Bind structured input (arguments and flags) into this
 * invocation, for example a JSON object read from a flag. Call it from `setup`, so every
 * later hook, including each `preRun` whatever the `.extend()` order, sees the bound
 * values, or from `preRun`, so it happens only when the Command Action will run. Values
 * given explicitly on argv win, even when equal to the default; every other supplied key
 * replaces the environment value or default, converted exactly as typed `run()` input is.
 * Under typed `run()` nothing came from argv, so supplied keys replace the typed input.
 * Calls add up, with {@link bindText} too: a key bound again takes the later
 * value, and keys a later call leaves out keep theirs. Afterwards
 * `args`, `flags`, and `sources` report the bound values, and validation and the Command
 * Action use them. Flag handlers are chosen from the original input, so a bound flag never
 * selects one, even when bound in `setup`. A no-op in `onError` after a routing or argv-syntax failure.
 *
 * @throws {CrustError} `PARSE` on an unknown key, a positional argument supplied after an
 *   omitted earlier one, or a value that fails conversion (including a non-array value for
 *   a variadic argument or `multiple` flag); it fails the invocation like any error thrown
 *   from the hook that called it
 *
 * @example
 * ```ts
 * setup(ctx) {
 *   if (typeof ctx.flags.input === "string") bindInput(ctx, { flags: JSON.parse(ctx.flags.input) });
 * }
 * ```
 */
export function bindInput(context: ExtensionContext, input: RunInputPayload): void {
	const state = bindingOf(context);
	if (state) {
		state.parsed = bindStructuredInput(state.command, state.parsed, input);
	}
}

/**
 * Bind text, such as a prompt's answer, as {@link bindInput} binds typed
 * values, but converted exactly as the same word on the command line: `type`, `choices`,
 * a custom `parse`, a repeatable flag's `delimiter`, and boolean words (`yes`, `off`, …). A
 * variadic argument or `multiple` flag takes one word per occurrence. Count flags and
 * exclusive groups have no text form; bind them with `bindInput`.
 *
 * Pass `{ validate: true }` to also run any Standard Schema on the supplied arguments and
 * flags before committing; when a schema rejects, nothing is bound and a `VALIDATION`
 * {@link CrustError} is thrown. A key argv gave is not checked: its value stays, with its
 * usual validation. A key supplied as `undefined` binds nothing and is checked as it stands,
 * unset or at its default, which tells whether its schema accepts leaving it out. The schema
 * runs again when the command's input is validated.
 *
 * @throws {CrustError} The `PARSE` error the same word fails with on the command line, a
 *   `VALIDATION` error with `{ validate: true }`, or one of `bindInput`'s
 *
 * @example
 * ```ts
 * preRun(ctx) {
 *   if (ctx.sources.flags.port === undefined) bindText(ctx, { flags: { port: "8080" } });
 * }
 * ```
 */
export function bindText(context: ExtensionContext, input: BindTextInput): void;
export function bindText(
	context: ExtensionContext,
	input: BindTextInput,
	options: { readonly validate: true },
): Promise<void>;
export function bindText(
	context: ExtensionContext,
	input: BindTextInput,
	options?: { readonly validate: true },
): void | Promise<void> {
	if (options?.validate) {
		return validateAndBind(context, input);
	}
	const state = bindingOf(context);
	if (state) {
		state.parsed = bindStructuredInput(state.command, state.parsed, input, true);
	}
}

async function validateAndBind(context: ExtensionContext, input: BindTextInput): Promise<void> {
	const state = bindingOf(context);
	if (!state) {
		return;
	}
	// Convert once, then commit over any bindings made while the schemas were running.
	const converted = convertStructuredInput(state.command, state.parsed, input, true);
	await validateBoundSchemas(state.command, mergeConvertedInput(state.parsed, converted), input);
	state.parsed = mergeConvertedInput(state.parsed, converted);
}

export type DefaultsHook = NonNullable<ExtensionData["hooks"]["defaults"]>;

export function* applyDefaults(
	hooks: ReadonlyArray<DefaultsHook>,
	context: ExtensionSetupContext,
	state: Binding,
	hints: Array<NonNullable<ExtensionDefaults["hints"]>>,
): Generator<unknown, void, ExtensionDefaults | void> {
	// Arguments are bound once every hook has returned: a positional cannot follow an
	// omitted one, and two hooks may each supply one of a pair, in either order.
	const args = new Map<string, NonNullable<RunInputPayload["args"]>[string]>();
	for (const hook of hooks) {
		const defaults = yield hook(context);
		if (!defaults) {
			continue;
		}
		if (defaults.hints) {
			hints.push(defaults.hints);
		}
		const unset = unsetDefaults(state.command, state.parsed, defaults);
		state.parsed = bindStructuredInput(state.command, state.parsed, { flags: unset.flags }, true);
		for (const [name, value] of Object.entries(unset.args ?? {})) {
			// The first listed wins.
			if (!args.has(name)) {
				args.set(name, value);
			}
		}
	}
	// Checked again: a later hook may have bound one of them itself meanwhile.
	const unset = [...args].filter(([name]) => {
		const source = state.parsed.sources.args[name];
		return source === undefined || source === "default";
	});
	if (unset.length > 0) {
		state.parsed = bindStructuredInput(
			state.command,
			state.parsed,
			{ args: Object.fromEntries(unset) },
			true,
		);
	}
}

/**
 * The values a `defaults` hook returned that the command takes and that have no value yet or only
 * their default, as text: anything the run gave, or an earlier hook bound, wins.
 */
function unsetDefaults(
	command: CommandNode,
	parsed: ArgvParseResult,
	defaults: ExtensionDefaults,
): RunInputPayload {
	return {
		args: unsetDefaultValues(
			defaults.args,
			(name) => command.args.some((arg) => arg.name === name),
			parsed.sources.args,
		),
		flags: unsetDefaultValues(
			defaults.flags,
			(name) => Object.hasOwn(command.effectiveFlags, name),
			parsed.sources.flags,
		),
	};
}

function unsetDefaultValues(
	values: ExtensionDefaults["args"],
	takes: (name: string) => boolean,
	sources: Readonly<Record<string, string>>,
) {
	return Object.fromEntries(
		Object.entries(values ?? {}).flatMap(([name, value]) =>
			value !== undefined &&
			takes(name) &&
			(sources[name] === undefined || sources[name] === "default")
				? [[name, Array.isArray(value) ? value.map(String) : String(value)]]
				: [],
		),
	);
}
