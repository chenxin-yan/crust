// Virtual module `virtual:landing-twoslash`: Shiki hast for the landing snippets (see
// src/components/landing/snippets.ts), Twoslash-annotated, computed when Vite loads the module
// (dev, build, prerender) and re-computed when a snippet changes. Runs in Vite's Node process;
// typescript@7's sync API cannot run under Bun or in the worker runtime.
import { readFile } from "node:fs/promises";
import { join } from "node:path";

import type { Root } from "hast";
import { createHighlighterCore } from "shiki/core";
import { createJavaScriptRegexEngine } from "shiki/engine/javascript";
import langTypescript from "shiki/langs/typescript.mjs";
import gruvboxDarkHard from "shiki/themes/gruvbox-dark-hard.mjs";
import gruvboxLightHard from "shiki/themes/gruvbox-light-hard.mjs";
import type { Plugin } from "vite-plus";

import { features } from "../src/components/landing/features.ts";
import { SNIPPET_SOURCES } from "../src/components/landing/snippets.ts";
import { CODE_THEMES, twoslashHovers } from "../twoslash.ts";

const MODULE_ID = "virtual:landing-twoslash";
const RESOLVED_ID = `\0${MODULE_ID}`;

function codeLines(root: Root) {
	const pre = root.children[0];
	const code = pre?.type === "element" && pre.children[0];
	if (!code || code.type !== "element" || code.tagName !== "code") {
		throw new Error("Expected a highlighted code block");
	}
	return code.children.filter((child) => child.type === "element");
}

// Wrap long lists at argument boundaries rather than at the edge of the pane.
function formatted(prefix: string, items: Array<string>, suffix: string) {
	const inline = prefix + items.join(", ") + suffix;
	return inline.length <= 58
		? [inline]
		: [
				prefix.trimEnd(),
				...items.map((item) => (prefix.startsWith("\t") ? "\t\t" : "\t") + item + ","),
				prefix.startsWith("\t") ? "\t" + suffix : suffix.trimStart(),
			];
}

function additions(mask: number) {
	const imports = new Map<string, Array<string>>();
	const calls: Array<string> = [];
	for (const { bit, call, module } of features) {
		if (mask & bit) {
			imports.set(module, [...(imports.get(module) ?? []), call]);
			calls.push(call + "()");
		}
	}
	return {
		imports: [...imports].flatMap(([module, names]) =>
			formatted("import { ", names, ' } from "' + module + '";'),
		),
		extend: calls.length ? formatted("\t.extend(", calls, ")") : [],
	};
}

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
			const { file, lang } = SNIPPET_SOURCES.toast;
			const path = join(root, file);
			this.addWatchFile(path);
			const source = (await readFile(path, "utf8")).trimEnd();
			// Keep type hovers on the base example. Only the import and .extend()
			// lines vary, so highlight those separately and share them across selections.
			const options = { lang, themes: CODE_THEMES, defaultColor: false } as const;
			const base = codeLines(shiki.codeToHast(source, { ...options, transformers: twoslash }));
			const split = source.split("\n").findIndex((line) => line.trimStart().startsWith(".args("));
			const variants = Array.from({ length: 1 << features.length }, (_, mask) => additions(mask));
			const lines = Array.from(new Set(variants.flatMap((v) => [...v.imports, ...v.extend])));
			const extras = codeLines(shiki.codeToHast(lines.join("\n"), options));
			const example = {
				first: base[0],
				definition: base.slice(1, split),
				body: base.slice(split),
				extras: extras.map((el) => ({
					...el,
					properties: { ...el.properties, class: "line new-line" },
				})),
				variants: variants.map((v) => ({
					imports: v.imports.map((l) => lines.indexOf(l)),
					extend: v.extend.map((l) => lines.indexOf(l)),
				})),
			};
			return `export default ${JSON.stringify(example)};`;
		},
	};
}
