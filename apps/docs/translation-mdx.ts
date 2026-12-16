import { existsSync, globSync, unlinkSync } from "node:fs";
import { join } from "node:path";

import { frontmatter } from "fumadocs-core/content/md/frontmatter";
import { getTableOfContents } from "fumadocs-core/content/toc";
import remarkMdx from "remark-mdx";

import config from "./gt.config.json" with { type: "json" };

// GT downloads current pages but does not remove translations of deleted or renamed pages.
export function removeOrphanedPages(dir: string) {
	for (const locale of config.locales) {
		const suffix = `.${locale}.mdx`;
		for (const page of globSync(`**/*${suffix}`, { cwd: dir })) {
			const source = page.slice(0, -suffix.length) + ".mdx";
			if (!existsSync(join(dir, source))) {
				unlinkSync(join(dir, page));
			}
		}
	}
}

function headings(page: string) {
	return getTableOfContents(frontmatter(page).content, [remarkMdx]);
}

export async function finalizePage(source: string, translation: string, path: string) {
	const page = restoreCodeBlocks(source, translation, path);
	// GT warns and skips IDs on a structural mismatch. Don't publish broken English fragments.
	const original = await headings(source);
	const translated = await headings(page);
	if (original.length !== translated.length) {
		throw new Error(`Expected ${original.length} headings in ${path}, found ${translated.length}`);
	}
	for (const [index, heading] of original.entries()) {
		const target = translated[index];
		if (target.depth !== heading.depth || target.url !== heading.url) {
			throw new Error(
				`Heading ${index + 1} in ${path}: expected h${heading.depth} ${heading.url}, found h${target.depth} ${target.url}`,
			);
		}
	}
	return page;
}

const fence = /^([ \t]*)```(\w*)[^\n]*\n[\s\S]*?^\1```[ \t]*$/gm;

function restoreCodeBlocks(source: string, text: string, path: string) {
	// Code and terminal output must still match the CLI, including comments and prompts.
	const examples = [...source.matchAll(fence)];
	let example = 0;
	const final = text.replaceAll(fence, (_, indent: string, lang: string) => {
		const block = examples[example++];
		if (!block || block[2] !== lang) {
			throw new Error(`Unexpected code block in ${path}`);
		}
		return block[0]
			.split("\n")
			.map((line) => line && indent + line.slice(block[1].length))
			.join("\n");
	});
	if (example !== examples.length) {
		throw new Error(`Missing code blocks in ${path}`);
	}
	return final;
}
