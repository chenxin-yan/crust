import { tester } from "../rule-tester.ts";
import { commandOptions } from "./command-options.ts";

tester.run("command-options", commandOptions, {
	valid: [
		"export interface SearchOptions { commandName?: string }",
		"interface SearchMatch { command: string }",
		"export { help, helpCommand } from './help.ts'",
	],
	invalid: [
		{
			code: "export interface HelpOptions { readonly command?: typeof helpCommand | undefined }",
			errors: [{ message: /separate Extensions/ }],
		},
		{
			code: "export interface HelpOptions { command?: boolean | undefined }",
			errors: [{ message: /separate Extensions/ }],
		},
		{
			code: "export interface SearchOptions { readonly command?: string }",
			errors: [{ message: /commandName/ }],
		},
		{
			code: "export { helpWithCommand } from './help.ts'",
			errors: [{ message: /separate Extension/ }],
		},
	],
});
