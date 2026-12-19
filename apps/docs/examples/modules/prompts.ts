//#region builtins
import { confirm, input, multiselect, select } from "@crustjs/prompts";

const name = await input({
	message: "Project name?",
	validate(value) {
		if (!value.trim()) {
			throw new Error("Name is required");
		}
	},
});
const runtime = await select({ message: "Runtime?", choices: ["bun", "node"] });
const features = await multiselect({
	message: "Features?",
	choices: ["lint", "test", "release"],
	required: true,
});
const proceed = await confirm({ message: `Create ${name} for ${runtime}?`, default: true });
console.log({ features, proceed });
//#endregion

//#region io
const answer = await input({ message: "Name?" }, { input: process.stdin, output: process.stderr });
console.log(answer);
//#endregion

//#region theme
import type { PartialPromptTheme } from "@crustjs/prompts";
import { bold, createStyle, cyan, magenta } from "@crustjs/style";

const paint = createStyle({ output: process.stderr });
const theme: PartialPromptTheme = { prefix: paint(magenta), success: paint(bold, cyan) };
await input({ message: "Name?", theme });
await confirm({ message: "Continue?", theme });
//#endregion

//#region custom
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
//#endregion
