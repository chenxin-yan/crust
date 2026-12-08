import { tester } from "../rule-tester.ts";
import { noProcessIsTty } from "./no-process-is-tty.ts";

tester.run("no-process-is-tty", noProcessIsTty, {
	valid: [
		"const interactive = isTerminal(1);",
		// A stream the code holds, such as the one a command writes to.
		"if (ctx.stderr.isTTY) { draw(); }",
		"const color = output.isTTY ?? false;",
		"const width = process.stdout.columns;",
	],
	invalid: [
		{
			code: "if (process.stdin.isTTY) { ask(); }",
			errors: [{ message: /reading `process.stdin`/ }],
		},
		{
			code: "const color = process.stdout?.isTTY ?? false;",
			errors: [{ message: /reading `process.stdout`/ }],
		},
		{
			code: "const interactive = process.stdin.isTTY && process.stderr.isTTY;",
			errors: 2,
		},
		{
			name: "a process stream as the fallback of a stream the code holds",
			code: "if (!(config.stdin ?? process.stdin).isTTY) { refuse(); }",
			errors: [{ message: /reading `process.stdin`/ }],
		},
	],
});
