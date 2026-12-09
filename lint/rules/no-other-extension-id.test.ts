import { tester } from "../rule-tester.ts";
import { noOtherExtensionId } from "./no-other-extension-id.ts";

tester.run("no-other-extension-id", noOtherExtensionId, {
	valid: [
		'export const json = defineExtension("crust:json").factory(print);',
		"const extension = defineExtension(`crust:config:${name}`);",
		'const HELP = "crust:help";\nexport const help = defineExtension(HELP).factory(render);',
		// A package-local `id.ts`, which the package's Extension modules import.
		'export const MAN = "crust:man";',
		"const sections = [{ only: [help] }];",
		'const scheme = "https://crust.dev";',
	],
	invalid: [
		{
			// `packages/completion/src/index.ts` before sections named their consumer by value.
			name: "completion naming the help Extension's id",
			code: `const withCommands = extension.add(completionCommand, completeCommand).sections((snapshot) => {
	const run = \`\${snapshot.meta.name} \${subcommandName}\`;
	return [
		{
			command: [subcommandName],
			title: "Setup",
			only: ["crust:help"],
			body: [\`source <(\${run} bash)\`].join("\\n"),
		},
	];
});`,
			errors: [{ message: /`crust:help` names an Extension outside its definition/ }],
		},
		{
			name: "a constant no definition uses",
			code: 'const HELP = "crust:help";\nconst sections = [{ only: [HELP] }];',
			errors: 1,
		},
		{
			name: "a template outside a definition",
			code: "const consumer = `crust:config:${name}`;",
			errors: 1,
		},
	],
});
