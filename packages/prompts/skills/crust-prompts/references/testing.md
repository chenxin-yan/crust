# Drive a prompt in memory

Use `renderPrompt` from `@crustjs/prompts/testing` for a single prompt. For example, `renderPrompt(input, { message: "Name?" })` takes the function, not the promise from calling it. Drive the prompt before awaiting `answer`. For a sequence sharing one input, create `const harness = createPromptIO()` and pass `harness.io` to each question.

For a new control, give `runPrompt` the state, rendering and key transitions. Return a new state to keep editing, or `submit(value)` to finish. Forward the optional second argument so the harness owns the streams. Let the runner handle raw mode, resize and cancellation.

```ts
import { runPrompt, submit } from "@crustjs/prompts";
import type { TerminalIO } from "@crustjs/prompts";
import { renderPrompt } from "@crustjs/prompts/testing";

function counter(options: { message: string }, promptIO?: TerminalIO) {
	return runPrompt(
		{
			initialState: 0,
			render: (count) => `${options.message} ${count}`,
			handleKey: (key, count) => (key.name === "return" ? submit(count) : count + 1),
		},
		promptIO,
	);
}

const prompt = renderPrompt(counter, { message: "Presses:" });
prompt.type("ab");
prompt.keys("return");
console.log(await prompt.answer); // => 2
```

Assert the submitted value, not the number of repaints. Redraws are asynchronous; inspect `screen()` after `answer` settles for the final terminal contents. Exercise the cancellation path with `prompt.keys("ctrl+c")` on a fresh prompt and assert that `answer` rejects. For a validation failure, check that a corrected answer still submits on the same prompt.
