// Virtual module `virtual:landing-twoslash`: Shiki hast for the landing snippets (see
// src/components/landing/snippets.ts), Twoslash-annotated, computed when Vite loads the module
// (dev, build, prerender) and re-computed when a snippet changes. Runs in Vite's Node process;
// typescript@7's sync API cannot run under Bun or in the worker runtime.
import { readFile } from "node:fs/promises";
import { join } from "node:path";

import { transformerNotationHighlight } from "@shikijs/transformers";
import { createHighlighterCore } from "shiki/core";
import { createJavaScriptRegexEngine } from "shiki/engine/javascript";
import langTypescript from "shiki/langs/typescript.mjs";
import gruvboxDarkHard from "shiki/themes/gruvbox-dark-hard.mjs";
import gruvboxLightHard from "shiki/themes/gruvbox-light-hard.mjs";
import type { Plugin } from "vite-plus";

import { SNIPPET_SOURCES } from "../src/components/landing/snippets.ts";
import { CODE_THEMES, twoslashHovers } from "../twoslash.ts";

const MODULE_ID = "virtual:landing-twoslash";
const RESOLVED_ID = `\0${MODULE_ID}`;

export function landingTwoslash(): Plugin {
	const root = process.cwd();
	const highlighter = createHighlighterCore({
		themes: [gruvboxLightHard, gruvboxDarkHard],
		langs: [langTypescript],
		engine: createJavaScriptRegexEngine(),
	});
	const twoslash = twoslashHovers(false, false);

	return {
		name: "landing-twoslash",
		resolveId(id) {
			return id === MODULE_ID ? RESOLVED_ID : undefined;
		},
		async load(id) {
			if (id !== RESOLVED_ID) {
				return undefined;
			}
			const shiki = await highlighter;
			const { file, lang } = SNIPPET_SOURCES.hello;
			const path = join(root, file);
			this.addWatchFile(path);
			const source = (await readFile(path, "utf8")).trimEnd();
			const highlighted = shiki.codeToHast(source, {
				lang,
				themes: CODE_THEMES,
				defaultColor: false,
				transformers: [transformerNotationHighlight(), ...twoslash],
			});
			return `export const greetingSource=${JSON.stringify(source)};export default ${JSON.stringify(highlighted)};`;
		},
	};
}
