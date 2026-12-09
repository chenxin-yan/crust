import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterAll } from "vite-plus/test";

import { tester } from "../rule-tester.ts";
import { noOtherExtensionImport } from "./no-other-extension-import.ts";

// The rule reads the modules a file imports, so the imported modules are files.
const dir = mkdtempSync(join(tmpdir(), "no-other-extension-import-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));
const modules = {
	"help.ts":
		'const HELP = "crust:help";\nexport const help = defineExtension(HELP).factory(render);\nexport function renderHelpFor() {}',
	"json.ts":
		'export const json = defineExtension("crust:json").factory(print);\nexport function jsonRequested() {}',
	"no-color.ts":
		'const NO_COLOR = "crust:no-color";\nexport const noColor = defineExtension(NO_COLOR).factory(strip);\nexport function withTypedColorFlag() {}',
	"help-render.ts": "export function renderHelp() {}",
	"text-output.ts": "export function textOutput() {}",
	"id.ts": 'export const SKILLS = "crust:skills";',
	"skill-files.ts":
		'import { SKILLS } from "./id.ts";\nexport const skillFiles = defineExtension(SKILLS).factory(build);\nexport function buildSkillFiles() {}',
};
for (const [name, text] of Object.entries(modules)) {
	writeFileSync(join(dir, name), text);
}
const filename = join(dir, "extension.ts");

tester.run("no-other-extension-import", noOtherExtensionImport, {
	valid: [
		{
			name: "an Extension's own renderer and a shared helper",
			filename,
			code: 'import { renderHelp } from "./help-render.ts";\nimport { textOutput } from "./text-output.ts";\nexport const help = defineExtension("crust:help").factory((extension) => extension.render(textOutput(renderHelp)));',
		},
		{
			name: "a module that defines the same id",
			filename,
			code: 'import { SKILLS } from "./id.ts";\nimport { buildSkillFiles } from "./skill-files.ts";\nexport const skills = defineExtension(SKILLS).factory((extension) => extension.build(buildSkillFiles));',
		},
		{
			name: "another Extension or its factory passed to .use() for its Context",
			filename,
			code: 'import { help } from "./help.ts";\nimport { json } from "./json.ts";\nexport const search = defineExtension("crust:search").factory((extension) => extension.use(json).use(help()));',
		},
		{
			name: "an application that extends itself with Extensions",
			filename,
			code: 'import { help } from "./help.ts";\nimport { json, jsonRequested } from "./json.ts";\nconst app = new Crust("app").extend(help()).extend(json());\nif (jsonRequested()) {}',
		},
		{
			name: "types from another Extension's module",
			filename,
			code: 'import type { JsonOptions } from "./json.ts";\nimport { type HelpOptions } from "./help.ts";\nexport const search = defineExtension("crust:search").factory((extension, options: JsonOptions & HelpOptions) => extension);',
		},
	],
	invalid: [
		{
			// `packages/extensions/src/did-you-mean.ts` before Extensions shared nothing but Core.
			name: "did-you-mean calling help, json and no-color helpers",
			filename,
			code: `import { CrustError, defineExtension } from "@crustjs/core";

import { renderHelpFor } from "./help.ts";
import { jsonRequested } from "./json.ts";
import { withTypedColorFlag } from "./no-color.ts";

export const didYouMean = defineExtension("crust:did-you-mean").factory((extension, options = {}) => {
	const mode = options.mode ?? "error";
	return extension.onError(async (error, context) => {
		if (error.is("COMMAND_NOT_FOUND")) {
			const { reportUnknownCommand, suggestCommand } = await import("./did-you-mean-report.ts");
			if (jsonRequested(context)) {
				suggestCommand(error);
				return undefined;
			}
			return () =>
				reportUnknownCommand(error, context, mode, (command, path) =>
					withTypedColorFlag(context, () => renderHelpFor(context.stdout, command, path)),
				);
		}
		return undefined;
	});
});`,
			errors: [
				{ message: /`renderHelpFor` comes from `.\/help.ts`/ },
				{ message: /`jsonRequested` comes from `.\/json.ts`/ },
				{ message: /`withTypedColorFlag` comes from `.\/no-color.ts`/ },
			],
		},
		{
			name: "another Extension read as well as used",
			filename,
			code: 'import { json } from "./json.ts";\nexport const search = defineExtension("crust:search").factory((extension) => extension.use(json).sections(() => [{ only: [json] }]));',
			errors: [{ message: /`json` comes from `.\/json.ts`/ }],
		},
	],
});
