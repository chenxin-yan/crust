import { getTerminalSignal } from "@crustjs/utils/terminal";

import type { PromptIO, TerminalIO } from "./renderer.ts";
import { canPrompt, NonInteractiveError, resolvePromptIO } from "./renderer.ts";
import type { SchemaOrValidate } from "./types.ts";
import { validateSubmitValue } from "./validate.ts";

type ShortCircuitOptions<Input> = {
	readonly initial?: Input | undefined;
};

type ShortCircuitResult<Answer> =
	| { readonly shortCircuited: true; readonly value: Answer }
	| { readonly shortCircuited: false; readonly promptIO: PromptIO };

/** @internal Only a supplied answer skips interaction. */
export function resolveShortCircuit<Input>(
	options: ShortCircuitOptions<Input>,
	io?: TerminalIO,
): ShortCircuitResult<Input> {
	if (options.initial !== undefined) {
		return { shortCircuited: true, value: options.initial };
	}

	// Check descriptors before resolving process streams on a pipe.
	if (!canPrompt(io)) {
		(io?.signal ?? getTerminalSignal())?.throwIfAborted();
		throw new NonInteractiveError();
	}

	return { shortCircuited: false, promptIO: resolvePromptIO(io) };
}

/**
 * @internal Resolve short-circuit values for text prompts, parsing them
 * through `schema` or checking them with `validate` when one is set.
 */
export async function resolveTextShortCircuit<Output>(
	promptName: string,
	options: ShortCircuitOptions<string> & SchemaOrValidate<Output>,
	io?: TerminalIO,
): Promise<ShortCircuitResult<Output | string>> {
	if (options.schema !== undefined && options.validate !== undefined) {
		throw new Error(`${promptName}() cannot combine "schema" with "validate"`);
	}
	const answer = resolveShortCircuit(options, io);
	const { schema, validate } = options;
	if (!answer.shortCircuited || (!schema && !validate)) {
		return answer;
	}
	const result = await validateSubmitValue(answer.value, schema, validate);
	if (!result.ok) {
		throw new Error(`initial value rejected${schema ? " by schema" : ""}: ${result.error}`);
	}
	return { shortCircuited: true, value: result.value };
}
