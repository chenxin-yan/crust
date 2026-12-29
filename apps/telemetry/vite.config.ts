import { cloudflare } from "@cloudflare/vite-plugin";
import { defineConfig } from "vite-plus";

import { testEnv, testTags, toolingTasks, upstreamBuild } from "../../vite.shared.ts";
import { docsPages, publishedPages } from "./docs-pages.ts";

export default defineConfig(async ({ mode }) => ({
	define: {
		DOCS_PAGES: JSON.stringify(docsPages()),
		PUBLISHED_PAGES: JSON.stringify(mode === "deploy" ? await publishedPages() : []),
	},
	plugins: mode === "test" ? [] : [cloudflare()],
	build: { minify: true },
	test: { tags: testTags, env: testEnv },
	run: {
		tasks: {
			...toolingTasks,
			"check:types:task": {
				...toolingTasks["check:types:task"],
				dependsOn: [upstreamBuild, "cf-typegen"],
			},
			"build:task": {
				command: "vp build",
				dependsOn: [upstreamBuild],
				cache: false,
			},
		},
	},
}));
