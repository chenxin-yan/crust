import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterAll } from "vite-plus/test";

import { tester } from "../rule-tester.ts";
import { noOtherExtensionId } from "./no-other-extension-id.ts";

// An exported id passes when a module beside it defines its Extension with it, so the modules are files.
const dir = mkdtempSync(join(tmpdir(), "no-other-extension-id-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));
writeFileSync(
	join(dir, "extension.ts"),
	'import { MAN } from "./id.ts";\nexport const man = defineExtension<"version">(MAN).factory(render);',
);
writeFileSync(
	join(dir, "namespace-extension.ts"),
	'import * as core from "@crustjs/core";\nimport { SKILLS } from "./namespace-id.ts";\nexport const skills = core.defineExtension(SKILLS).factory(render);',
);
writeFileSync(
	join(dir, "wrapped-extension.ts"),
	'import { WRAPPED } from "./wrapped-id.ts";\nexport const wrapped = defineExtension(WRAPPED!).factory(render);',
);
// A comment is not a definition: `completion.ts` below stays invalid.
writeFileSync(
	join(dir, "commented.ts"),
	'import { HELP } from "./completion.ts";\n// defineExtension(HELP) is help\'s, not ours.',
);

tester.run("no-other-extension-id", noOtherExtensionId, {
	valid: [
		'export const json = defineExtension("crust:json").factory(print);',
		"const extension = defineExtension(`crust:config:${name}`);",
		'const HELP = "crust:help";\nexport const help = defineExtension(HELP).factory(render);',
		{
			name: "a package-local id.ts whose Extension a module beside it defines",
			filename: join(dir, "id.ts"),
			code: 'export const MAN = "crust:man";',
		},
		{
			name: "a package-local id.ts whose Extension a module beside it defines through a namespace import",
			filename: join(dir, "namespace-id.ts"),
			code: 'export const SKILLS = "crust:skills";',
		},
		{
			name: "an exported id behind wrappers, which a module beside it passes to defineExtension() behind a wrapper",
			filename: join(dir, "wrapped-id.ts"),
			code: 'export const WRAPPED = "crust:wrapped" as const;',
		},
		'import * as core from "@crustjs/core";\nexport const search = core.defineExtension("crust:search").factory(find);',
		'import { defineExtension as define } from "@crustjs/core";\nconst SEARCH = "crust:search";\nexport const search = define(SEARCH).factory(find);',
		'const ID = "crust:search" as const;\nexport const search = defineExtension(ID).factory(find);',
		'export const search = defineExtension("crust:search" satisfies string).factory(find);',
		'const ID = ("crust:search" as const)!;\nexport const search = defineExtension(<string>ID).factory(find);',
		"const extension = defineExtension(`crust:config:${name}` as const);",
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
			errors: [
				{
					message:
						"`crust:help` is written outside its Extension's definition: write an Extension's id only as its `defineExtension()` argument or in a constant passed to it.",
				},
			],
		},
		{
			name: "a constant no definition uses",
			code: 'const HELP = "crust:help";\nconst sections = [{ only: [HELP] }];',
			errors: 1,
		},
		{
			name: "an exported constant no module beside it defines an Extension with",
			filename: join(dir, "completion.ts"),
			code: 'export const HELP = "crust:help";\nconst sections = [{ only: [HELP] }];',
			errors: 1,
		},
		{
			name: "an id behind a TypeScript wrapper outside a definition",
			code: 'const sections = [{ only: ["crust:help" as const] }];',
			errors: 1,
		},
		{
			name: "a template outside a definition",
			code: "const consumer = `crust:config:${name}`;",
			errors: 1,
		},
	],
});
