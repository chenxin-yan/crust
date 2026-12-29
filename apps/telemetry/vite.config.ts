import { cloudflare } from "@cloudflare/vite-plugin";
import { defineConfig } from "vite-plus";

import { testEnv, testTags, toolingTasks, upstreamBuild } from "../../vite.shared.ts";
import { docsPages } from "./docs-pages.ts";

export default defineConfig(({ mode }) => ({
	define: { DOCS_PAGES: JSON.stringify(docsPages()) },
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
				command: "vp build && wrangler deploy --dry-run",
				dependsOn: [upstreamBuild],
				cache: false,
			},
		},
	},
}));
