// Virtual module `virtual:landing-twoslash`: Shiki hast for the landing snippets (see
// src/components/landing/snippets.ts), Twoslash-annotated, computed when Vite loads the module
// (dev, build, prerender) and re-computed when a snippet changes. Runs in Vite's Node process;
// typescript@7's sync API cannot run under Bun or in the worker runtime.
import { readFile } from "node:fs/promises";
import { join } from "node:path";

import type { Element, Root } from "hast";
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
			const options = {
				lang,
				themes: CODE_THEMES,
				defaultColor: false,
				transformers: twoslash,
			} as const;
			const lines = source.split("\n");
			const split = lines.findIndex((line) => line.trimStart().startsWith(".args("));
			if (split === -1) {
				throw new Error("Expected the toast example to declare .args()");
			}

			// Extensions change inferred types even on identical source lines. Run
			// Twoslash first, then share only lines whose markup and hovers match.
			const pool: Array<Element> = [];
			const indices = new Map<string, number>();
			const variants = Array.from({ length: 1 << features.length }, (_, mask) => {
				const { imports, extend } = additions(mask);
				const code = [
					lines[0],
					...imports,
					...lines.slice(1, split),
					...extend,
					...lines.slice(split),
				];
				const start = split + imports.length;
				return codeLines(shiki.codeToHast(code.join("\n"), options)).map((line, index) => {
					if (
						(index > 0 && index <= imports.length) ||
						(index >= start && index < start + extend.length)
					) {
						line.properties.class = "line new-line";
					}
					const key = JSON.stringify(line);
					let lineId = indices.get(key);
					if (lineId === undefined) {
						lineId = pool.length;
						indices.set(key, lineId);
						pool.push(line);
					}
					return lineId;
				});
			});
			const example = { lines: pool, variants };
			return `export default ${JSON.stringify(example)};`;
		},
	};
}
