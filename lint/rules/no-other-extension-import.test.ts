import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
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
	"stamp.ts":
		'export const stamp = defineExtension<"version">("crust:stamp").factory(print);\nexport function stampOf() {}',
	"local-id.ts":
		'const ID = "crust:help";\nexport const help = defineExtension(ID).factory(render);\nexport function renderHelpFor() {}',
	"index.ts":
		'export { help, renderHelpFor } from "./help.ts";\nexport { textOutput as output } from "./text-output.ts";',
	"barrel.ts": 'export * from "./json.ts";\nexport * from "./help-render.ts";',
	"documented.ts":
		'/** See defineExtension("crust:example") for usage. */\nexport function documented() {}',
	"core-namespace.ts":
		'import * as core from "@crustjs/core";\nexport const peer = core.defineExtension("crust:peer").factory(print);\nexport function peerHelper() {}',
	"relay.ts":
		'import { renderHelpFor } from "./help.ts";\nimport { jsonRequested as requested } from "./json.ts";\nimport { textOutput } from "./text-output.ts";\nexport { renderHelpFor, requested as jsonRequested, textOutput };\nexport { withTypedColorFlag as colored } from "./no-color.ts";\nexport default renderHelpFor;',
	"wrapped-id.ts":
		'const ID = "crust:search" as const;\nexport const searchPart = defineExtension((ID satisfies string)!).factory(print);\nexport function searchHelper() {}',
	"helpers/index.ts":
		'export const json = defineExtension("crust:json").factory(print);\nexport function jsonRequested() {}',
};
mkdirSync(join(dir, "helpers"));
for (const [name, text] of Object.entries(modules)) {
	writeFileSync(join(dir, name), text);
}
const filename = join(dir, "extension.ts");

/** `packages/extensions/src/did-you-mean.ts` before Extensions shared nothing but Core, its id passed to `define`. */
function didYouMean(define: string): string {
	return `import { CrustError, defineExtension } from "@crustjs/core";

import { renderHelpFor } from "./help.ts";
import { jsonRequested } from "./json.ts";
import { withTypedColorFlag } from "./no-color.ts";

export const didYouMean = ${define}("crust:did-you-mean").factory((extension, options = {}) => {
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
});`;
}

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
			name: "another Extension or its factory passed to a command's .use() for its Contexts",
			filename,
			code: 'import { help } from "./help.ts";\nimport { json } from "./json.ts";\nexport const search = defineExtension("crust:search").factory((extension) => extension.add(new Crust("find").use(json).use(help())));',
		},
		{
			name: "another Extension through a namespace import, passed to a command's .use()",
			filename,
			code: 'import * as peer from "./help.ts";\nexport const search = defineExtension("crust:search").factory((extension) => extension.add(new Crust("find").use(peer.help).use(peer.help())));',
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
		{
			name: "a neutral helper imported and exported again by an index",
			filename,
			code: 'import { textOutput } from "./relay.ts";\nexport const search = defineExtension("crust:search").factory((extension) => extension.render(textOutput));',
		},
		{
			name: "a module that defines the same id behind TypeScript wrappers",
			filename,
			code: 'import { searchHelper } from "./wrapped-id.ts";\nexport const search = defineExtension("crust:search" as const).factory((extension) => extension.onError(() => searchHelper()));',
		},
		{
			name: "a neutral helper through an index that also re-exports an Extension",
			filename,
			code: 'import { output } from "./index.ts";\nimport { renderHelp } from "./barrel.ts";\nexport const search = defineExtension("crust:search").factory((extension) => extension.render(output(renderHelp)));',
		},
		{
			name: "a helper whose doc comment shows a defineExtension() call",
			filename,
			code: 'import { documented } from "./documented.ts";\nexport const search = defineExtension("crust:search").factory((extension) => extension.onError(() => documented()));',
		},
		{
			name: "a module that names defineExtension() only in a comment",
			filename,
			code: '// Not an Extension: defineExtension("crust:search") lives elsewhere.\nimport { renderHelpFor } from "./help.ts";\nrenderHelpFor();',
		},
		{
			// Bundler resolution reads `./helpers` as `helpers/index.ts`, which the rule does not follow.
			name: "a directory import",
			filename,
			code: 'import { jsonRequested } from "./helpers";\nexport const search = defineExtension("crust:search").factory((extension) => extension.onError(() => jsonRequested()));',
		},
	],
	invalid: [
		...["defineExtension", 'defineExtension<"version">'].map((define) => ({
			name: `did-you-mean calling help, json and no-color helpers, defined with ${define}()`,
			filename,
			code: didYouMean(define),
			errors: [
				{ message: /`renderHelpFor` comes from `.\/help.ts`/ },
				{ message: /`jsonRequested` comes from `.\/json.ts`/ },
				{ message: /`withTypedColorFlag` comes from `.\/no-color.ts`/ },
			],
		})),
		{
			name: "a helper of a module that defines its Extension with a type argument",
			filename,
			code: 'import { stampOf } from "./stamp.ts";\nexport const search = defineExtension("crust:search").factory((extension) => extension.onError(() => stampOf()));',
			errors: [{ message: /`stampOf` comes from `.\/stamp.ts`/ }],
		},
		{
			name: "two Extensions whose id constants share a local name",
			filename,
			code: 'import { renderHelpFor } from "./local-id.ts";\nconst ID = "crust:search";\nexport const search = defineExtension(ID).factory((extension) => extension.onError(() => renderHelpFor()));',
			errors: [{ message: /`renderHelpFor` comes from `.\/local-id.ts`/ }],
		},
		{
			name: "a helper called through a namespace import",
			filename,
			code: 'import * as peer from "./help.ts";\nexport const search = defineExtension("crust:search").factory((extension) => extension.onError(() => peer.renderHelpFor()));',
			errors: [{ message: /`peer` comes from `.\/help.ts`/ }],
		},
		{
			name: "helpers an index imports and exports again: by name, renamed, and as its default",
			filename,
			code: 'import relayed, { colored, jsonRequested, renderHelpFor } from "./relay.ts";\nexport const search = defineExtension("crust:search").factory((extension) => extension.onError(() => [relayed(), colored(), jsonRequested(), renderHelpFor()]));',
			errors: [
				{ message: /`relayed` comes from `.\/relay.ts`/ },
				{ message: /`colored` comes from `.\/relay.ts`/ },
				{ message: /`jsonRequested` comes from `.\/relay.ts`/ },
				{ message: /`renderHelpFor` comes from `.\/relay.ts`/ },
			],
		},
		{
			name: "a helper re-exported by name from an index",
			filename,
			code: 'import { renderHelpFor } from "./index.ts";\nexport const search = defineExtension("crust:search").factory((extension) => extension.onError(() => renderHelpFor()));',
			errors: [{ message: /`renderHelpFor` comes from `.\/index.ts`/ }],
		},
		{
			name: "a helper re-exported with export *, called through a namespace import",
			filename,
			code: 'import * as all from "./barrel.ts";\nexport const search = defineExtension("crust:search").factory((extension) => extension.onError(() => all.jsonRequested()));',
			errors: [{ message: /`all` comes from `.\/barrel.ts`/ }],
		},
		{
			name: "an Extension defined through a namespace import of Core",
			filename,
			code: 'import * as core from "@crustjs/core";\nimport { renderHelpFor } from "./help.ts";\nexport const search = core.defineExtension("crust:search").factory((extension) => extension.onError(() => renderHelpFor()));',
			errors: [{ message: /`renderHelpFor` comes from `.\/help.ts`/ }],
		},
		{
			name: "an Extension defined through a renamed import",
			filename,
			code: 'import { defineExtension as define } from "@crustjs/core";\nimport { renderHelpFor } from "./help.ts";\nexport const search = define("crust:search").factory((extension) => extension.onError(() => renderHelpFor()));',
			errors: [{ message: /`renderHelpFor` comes from `.\/help.ts`/ }],
		},
		{
			name: "a helper of a module that defines its Extension through a namespace import of Core",
			filename,
			code: 'import { peerHelper } from "./core-namespace.ts";\nexport const search = defineExtension("crust:search").factory((extension) => extension.onError(() => peerHelper()));',
			errors: [{ message: /`peerHelper` comes from `.\/core-namespace.ts`/ }],
		},
		{
			name: "another Extension read as well as used",
			filename,
			code: 'import { json } from "./json.ts";\nexport const search = defineExtension("crust:search").factory((extension) => extension.add(new Crust("find").use(json)).sections(() => [{ only: [json] }]));',
			errors: [{ message: /`json` comes from `.\/json.ts`/ }],
		},
	],
});
