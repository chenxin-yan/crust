// ────────────────────────────────────────────────────────────────────────────
// @crustjs/prompts/extension — asks for missing values declared with `prompt`
// ────────────────────────────────────────────────────────────────────────────

import { CrustError, defineExtension } from "@crustjs/core";
import type {
	ArgDef,
	ArgSnapshot,
	ExtensionFactory,
	FlagDef,
	FlagSnapshot,
	OwnedKeyCheckContext,
} from "@crustjs/core";

import { canPrompt } from "./core/renderer.ts";
import { confirm } from "./prompts/confirm.ts";
import { input } from "./prompts/input.ts";
import { multiselect } from "./prompts/multiselect.ts";
import { select } from "./prompts/select.ts";

declare module "@crustjs/core" {
	interface ArgExtras {
		/**
		 * The question `prompts()` asks on a terminal when the argument has no value, or only its
		 * default. Read only by `prompts()` from `@crustjs/prompts/extension`.
		 */
		prompt?: string | undefined;
	}
	interface FlagExtras {
		/**
		 * The question `prompts()` asks on a terminal when the flag has no value, or only its
		 * default. Read only by `prompts()` from `@crustjs/prompts/extension`.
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
	bindText: (text: string | ReadonlyArray<string> | undefined) => Promise<void>,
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
		await bindText(kept ? preselected : picked);
	} else if (def.choices) {
		const preselected = typeof def.default === "string" ? def.default : undefined;
		await bindText(await select({ message, choices: def.choices, default: preselected }));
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
					await bindText(omitted ? undefined : answer);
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
export const prompts: ExtensionFactory = /* @__PURE__ */ defineExtension("crust:prompts")
	.owns(
		// A conditional the bundler folds, so a Crust-built bundle drops the checks it never runs.
		process.env.CRUST_INTERNAL_BUILD === "1"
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
				if (arg.prompt !== undefined && missing(ctx.sources.args[arg.name])) {
					await ask(
						arg,
						arg.prompt,
						arg.variadic !== undefined,
						(text) => ctx.bindText({ args: { [arg.name]: text } }, { validate: true }),
						(value) => ctx.bindInput({ args: { [arg.name]: value } }),
					);
				}
				gap ||= missing(ctx.sources.args[arg.name]);
			}
			for (const [name, flag] of Object.entries(ctx.command.flags)) {
				if (flag.prompt === undefined || !missing(ctx.sources.flags[name])) {
					continue;
				}
				await ask(
					flag,
					flag.prompt,
					flag.multiple === true,
					(text) => ctx.bindText({ flags: { [name]: text } }, { validate: true }),
					(value) => ctx.bindInput({ flags: { [name]: value } }),
				);
			}
		}),
	);
