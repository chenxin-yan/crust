---
name: crust-prompts
description: Add or test interactive questions with @crustjs/prompts in any CLI, including Commander. Use for missing answers in CI, validation, cancellation and custom key handling.
---

# Ask only for missing input

Check the installed `@crustjs/prompts` declarations. Use the host CLI's existing action and option parser. No framework or new command tree is needed.

1. Decide what counts as an answer. Pass an already supplied string as `initial` to `input` to skip interaction but still validate. Use `default` only to suggest an answer for a human to accept or change. Avoid parser defaults that hide whether the user supplied a value.
2. For free text, throw a useful message from `validate` or use a Standard Schema to parse and transform. Choose one. Both also check skipped answers. For secrets, use `password` and keep the result out of transcripts and errors.
3. For a closed set, use `select` or `multiselect`. Supply `{ label, value }` for non-string values. For a destructive decision, make `confirm` default to `false` and stop before the mutation on a negative answer.

```ts
import { input } from "@crustjs/prompts";

export async function projectName(name?: string) {
	return input({
		message: "Project name?",
		initial: name,
		validate(value) {
			if (!value.trim()) throw new Error("Name is required");
		},
	});
}
```

## Keep automation usable

Prompt UI uses stdin and stderr by default. Await one question at a time on a stream. Pass `{ input, output, signal }` as the second argument, or scope several questions with `withTerminalIO(io, fn)`. Use `canPrompt(io)` for a custom fallback: both streams need TTYs and CI normally disables interaction. Piping stdout alone need not disable it. `interactive: false` in the terminal scope denies questions even with explicit TTY streams; a nested scope cannot lift the restriction.

Without `initial`, expect `NonInteractiveError` when `canPrompt()` is false, even with `default`. Tell the caller which option to pass. Ctrl+C or Ctrl+D rejects with an `AbortError`; an external abort rejects with the signal's reason. Propagate cancellation rather than treating it as a missing answer or retrying.

Check a supplied answer, a rejected blank answer, and missing input with a `default` but no TTY. For keystrokes, cancellation and custom controls, see [Drive a prompt in memory](references/testing.md).
