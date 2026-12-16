import { execSync } from "node:child_process";
import { globSync, readFileSync, writeFileSync } from "node:fs";
import { parseArgs } from "node:util";

import config from "./gt.config.json" with { type: "json" };
import { removeOrphanedMessages, writeSourceCatalog } from "./translation-catalog.ts";
import { finalizePage, removeOrphanedPages } from "./translation-mdx.ts";

const { values } = parseArgs({ options: { "dry-run": { type: "boolean" } } });

writeSourceCatalog();
if (values["dry-run"]) {
	execSync("gt translate --dry-run", { stdio: "inherit" });
} else {
	const refresh = process.env.CRUST_GT_FORCE_DOWNLOAD === "true";
	execSync(refresh ? "gt translate --force-download" : "gt translate", { stdio: "inherit" });
	await finalizePages();
	removeOrphanedPages("content/docs");
	removeOrphanedMessages("src/messages");
	execSync(
		'vp fmt --write "content/docs/**/*.*.mdx" src/messages src/_gt gt.config.json gt-lock.json',
		{ stdio: "inherit" },
	);
}

async function finalizePages() {
	for (const source of globSync(config.files.mdx.include, { exclude: config.files.mdx.exclude })) {
		const original = readFileSync(source, "utf8");
		for (const locale of config.locales) {
			const path = source.replace(/\.mdx$/, `.${locale}.mdx`);
			const text = readFileSync(path, "utf8");
			const restored = await finalizePage(original, text, path);
			if (restored !== text) {
				writeFileSync(path, restored);
			}
		}
	}
}
