import { bindings } from "../api/extension-keys.ts";
import type { Binding } from "../api/extension-keys.ts";
import type { BindTextInput, ExtensionContext, ExtensionDefaults } from "../api/extension.ts";
import { validateBoundSchemas } from "../parsing/schema.ts";
import {
	bindStructuredInput,
	convertStructuredInput,
	mergeConvertedInput,
} from "../parsing/structured.ts";
import type { RunInputPayload } from "../types.ts";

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

/**
 * Supply stored values and hints during an Extension's `defaults` hook. Only declared keys
 * with no explicit value are filled. The first supplied value for each key wins.
 */
export function bindDefaults(context: ExtensionContext, defaults: ExtensionDefaults): void {
	const state = bindingOf(context);
	if (!state?.defaults) {
		throw new TypeError("bindDefaults() must be called during a defaults hook");
	}
	if (defaults.hints) {
		state.defaults.hints.push(defaults.hints);
	}
	if (defaults.flags) {
		const flags = unsetDefaultValues(
			defaults.flags,
			(name) => Object.hasOwn(state.command.effectiveFlags, name),
			state.parsed.sources.flags,
		);
		state.parsed = bindStructuredInput(state.command, state.parsed, { flags }, true);
	}
	if (defaults.args) {
		(state.defaults.positionals ??= positionalDefaults(state)).add(defaults.args);
	}
}

// Two hooks may supply consecutive positionals in either order. Convert the complete
// prefix once, after any explicit bindings by later hooks have taken precedence.
function positionalDefaults(state: Binding) {
	const args = new Map<string, NonNullable<RunInputPayload["args"]>[string]>();
	return {
		add(values: ExtensionDefaults["args"]) {
			const unset = unsetDefaultValues(
				values,
				(name) => state.command.args.some((arg) => arg.name === name),
				state.parsed.sources.args,
			);
			for (const [name, value] of Object.entries(unset)) {
				if (!args.has(name)) {
					args.set(name, value);
				}
			}
		},
		commit() {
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
		},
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
