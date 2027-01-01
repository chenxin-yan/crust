import { canPrompt, confirm, input, multiselect, select } from "@crustjs/prompts";

import { defineExtension } from "../api/extension.ts";
import type { ExtensionFactory, OwnedKeyCheckContext } from "../api/extension.ts";
import { bindInput, bindText } from "../command/input-binding.ts";
import type { ArgSnapshot, FlagSnapshot } from "../command/snapshot.ts";
import { CrustError } from "../errors.ts";
import type { NoKeys, ArgDef, FlagDef } from "../types.ts";

const PROMPTS = "crust:prompts";

declare module "crustjs" {
	interface ArgExtras {
		/**
		 * The question `prompts()` asks on a terminal when the argument has no value, or only its
		 * default. Read only by `prompts()` from `crustjs/extensions/prompts`.
		 */
		prompt?: string | undefined;
	}
	interface FlagExtras {
		/**
		 * The question `prompts()` asks on a terminal when the flag has no value, or only its
		 * default. Read only by `prompts()` from `crustjs/extensions/prompts`.
		 */
		prompt?: string | undefined;
	}
}

const missing = (source: string | undefined) => source === undefined || source === "default";

function validatePromptArg({ definition, name, commandPath }: OwnedKeyCheckContext<ArgDef>): void {
	if (typeof definition.prompt !== "string") {
		throw new CrustError(
			"DEFINITION",
			`Argument "<${name}>" of command "${commandPath}" must set "prompt" to a string`,
			{ subject: "argument", name, reason: "invalid-owned-key" },
		);
	}
	if (definition.variadic !== undefined && definition.choices === undefined) {
		throw new CrustError(
			"DEFINITION",
			`Argument "<${name}>" of command "${commandPath}" cannot use "prompt": variadic arguments require "choices" to prompt`,
			{ subject: "argument", name, reason: "invalid-owned-key" },
		);
	}
}

function validatePromptFlag({
	definition,
	name,
	commandPath,
	exclusiveGroup,
}: OwnedKeyCheckContext<FlagDef>): void {
	if (typeof definition.prompt !== "string") {
		throw new CrustError(
			"DEFINITION",
			`Flag "--${name}" of command "${commandPath}" must set "prompt" to a string`,
			{ subject: "flag", name, reason: "invalid-owned-key" },
		);
	}
	if (exclusiveGroup !== undefined) {
		throw new CrustError(
			"DEFINITION",
			`Flag "--${name}" of command "${commandPath}" cannot use "prompt": members of exclusive group "${exclusiveGroup}" are not prompted`,
			{ subject: "flag", name, reason: "invalid-owned-key" },
		);
	}
	if (definition.type === "count" || definition.type === "exclusive") {
		throw new CrustError(
			"DEFINITION",
			`Flag "--${name}" of command "${commandPath}" cannot use "prompt": "${definition.type}" flags are not prompted`,
			{ subject: "flag", name, reason: "invalid-owned-key" },
		);
	}
	if (definition.multiple === true && definition.choices === undefined) {
		throw new CrustError(
			"DEFINITION",
			`Flag "--${name}" of command "${commandPath}" cannot use "prompt": repeatable flags require "choices" to prompt`,
			{ subject: "flag", name, reason: "invalid-owned-key" },
		);
	}
}

/**
 * Asks for `def`'s value and binds the answer: yes/no for a boolean, a list for `choices`
 * (several picks for a list value), otherwise text, converted as the same word on the command
 * line and asked again with the error (including Standard Schema validation errors) until it
 * succeeds. An empty text answer without a default leaves an optional value unset, and an empty
 * pick binds an empty list; both are refused for a required value. A pick or a yes/no answer is
 * not asked again: one its schema refuses fails the command with that `VALIDATION` error.
 */
async function ask(
	def: ArgSnapshot | FlagSnapshot,
	message: string,
	list: boolean,
	submitText: (text: string | ReadonlyArray<string> | undefined) => Promise<void>,
	bindBoolean: (value: boolean) => void,
): Promise<void> {
	if (def.type === "boolean" && !list) {
		bindBoolean(await confirm({ message, default: def.default === true }));
	} else if (def.choices && list) {
		// A variadic argument's default is one word.
		const preselected = def.default === undefined ? undefined : [def.default].flat().map(String);
		const picked = await multiselect({
			message,
			// One row per value: a pick then repeats nothing, so `kept` below compares sets exactly.
			choices: [...new Set(def.choices)],
			default: preselected,
			required: def.required,
		});
		// An unchanged pick keeps the default as declared: its order and its repeats.
		const kept =
			preselected !== undefined &&
			picked.length === new Set(preselected).size &&
			picked.every((value) => preselected.includes(value));
		await submitText(kept ? preselected : picked);
	} else if (def.choices) {
		const preselected = typeof def.default === "string" ? def.default : undefined;
		await submitText(await select({ message, choices: def.choices, default: preselected }));
	} else if (!list && def.type !== "count" && def.type !== "exclusive") {
		// A kept default is bound too, so a later positional argument can follow it. Its text
		// converts back to the declared value: a `json` default is already parsed, a `url` one is
		// its href, core parses a `parse` or `path` default as text, and a number reads as written,
		// `Infinity` included.
		const declared = def.default;
		const kept =
			declared === undefined
				? undefined
				: def.type === "json"
					? JSON.stringify(declared)
					: typeof declared === "string"
						? declared
						: typeof declared === "number" || typeof declared === "boolean"
							? String(declared)
							: JSON.stringify(declared);
		await input({
			message,
			default: kept,
			validate: async (answer) => {
				const omitted = answer === "" && declared !== "";
				if (omitted && def.required) {
					throw new Error("A value is required");
				}
				try {
					// `undefined` binds nothing: a schema whose requiredness could not be read
					// beforehand, such as an async one, refuses the omission here, while it can be fixed.
					await submitText(omitted ? undefined : answer);
				} catch (error) {
					// `min` and `max` check supplied values, not the default: one they would refuse
					// stays as declared.
					if (answer !== kept) {
						if (
							error instanceof CrustError &&
							error.code === "VALIDATION" &&
							error.details?.issues[0]
						) {
							throw new Error(error.details.issues[0].message, { cause: error });
						}
						throw error;
					}
				}
			},
		});
	}
}

/**
 * Asks on a terminal for each argument and flag with a `prompt` question that has no value
 * or only its default, before the Command Action runs and after every Extension's `preRun`
 * check passed. A value from argv, an environment variable, or another Extension (such as
 * `--input`) is never asked for, and a `preRun` check never sees an answer. Asks only under
 * `execute()` where {@link canPrompt} is true, never under typed `run()`; elsewhere the
 * command's own errors, such as a missing required flag, apply.
 */
export const prompts: ExtensionFactory<
	[],
	NoKeys,
	[],
	NoKeys,
	[],
	never,
	NoKeys,
	NoKeys,
	typeof PROMPTS,
	"subtree",
	"args:prompt" | "flags:prompt"
> = /* @__PURE__ */ (() =>
	defineExtension(PROMPTS)
		.owns(
			// A conditional the bundler folds, so a Crust-built bundle drops the checks it never runs.
			typeof __CRUST_BUILT__ !== "undefined"
				? {}
				: { args: { prompt: validatePromptArg }, flags: { prompt: validatePromptFlag } },
		)
		.factory((extension) =>
			extension.preRun((ctx) => async () => {
				// Typed `run()` captures stderr, so it is never a terminal there.
				if (!ctx.stderr.isTTY || !canPrompt()) {
					return;
				}
				let gap = false;
				for (const arg of ctx.command.args) {
					// A positional argument cannot follow an omitted one, so asking for it could never
					// bind; a list after `--` is bound apart from the positionals before it.
					if (gap && arg.variadic !== "afterDoubleDash") {
						continue;
					}
					if (arg.prompt !== undefined && missing(ctx.input.sources.args[arg.name])) {
						await ask(
							arg,
							arg.prompt,
							arg.variadic !== undefined,
							(text) => bindText(ctx, { args: { [arg.name]: text } }, { validate: true }),
							(value) => bindInput(ctx, { args: { [arg.name]: value } }),
						);
					}
					gap ||= missing(ctx.input.sources.args[arg.name]);
				}
				for (const [name, flag] of Object.entries(ctx.command.flags)) {
					if (flag.prompt === undefined || !missing(ctx.input.sources.flags[name])) {
						continue;
					}
					await ask(
						flag,
						flag.prompt,
						flag.multiple === true,
						(text) => bindText(ctx, { flags: { [name]: text } }, { validate: true }),
						(value) => bindInput(ctx, { flags: { [name]: value } }),
					);
				}
			}),
		))();
