import { confirm, input, multiselect, select, withTerminalIO } from "@crustjs/prompts";
import type { PartialPromptTheme } from "@crustjs/prompts";

//#region builtins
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
declare const io: TerminalIO;
await withTerminalIO(io, () => input({ message: "Name?" }));
//#endregion

//#region theme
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
