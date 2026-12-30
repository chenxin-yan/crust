import { cloudflare } from "@cloudflare/vite-plugin";
import tailwindcss from "@tailwindcss/vite";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import react from "@vitejs/plugin-react";
import { fumadocsMdx } from "fumadocs-mdx/vite";
import { gtTanstackStart } from "gt-tanstack-start/plugin/vite";
import { defineConfig, lazyPlugins } from "vite-plus";
import type { Plugin } from "vite-plus";
import { configDefaults } from "vite-plus/test/config";

import { testEnv, testTags, toolingTasks, upstreamBuild } from "../../vite.shared.ts";
import { benchmarkReport, benchmarks } from "./benchmarks.ts";
import { MODULE_PAGES } from "./package-pages.ts";
import { githubStars } from "./src/lib/github-stars.ts";
import { i18n, localizedPath, searchIndexPath } from "./src/lib/locales.ts";
import { landingTwoslash } from "./vite/landing-twoslash.ts";

export default defineConfig(({ mode }) => ({
	define: {
		CRUST_MODULES: JSON.stringify(MODULE_PAGES),
		CRUST_BENCHMARKS: JSON.stringify(benchmarks),
	},
	test: {
		...(mode === "prerender"
			? { include: ["test/prerender.test.ts"] }
			: { exclude: [...configDefaults.exclude, "test/prerender.test.ts"] }),
		tags: testTags,
		env: testEnv,
		// The fumadocs-mdx plugin compiles a page with source.config.ts and its remark plugins, and lists
		// the pages of a collection from the content directory. Vitest's module cache keys each module on
		// its own file, so a cached page outlives a plugin change and a cached collection misses new pages.
		fsModuleCache: false,
	},
	server: {
		port: 3000,
	},
	resolve: {
		tsconfigPaths: true,
	},
	environments: {
		ssr: {
			optimizeDeps: {
				// Lazy MDX imports otherwise trigger SSR re-optimization and load a second React copy.
				include: [
					"fumadocs-mdx/runtime/macro",
					"fumadocs-core/server",
					"fumadocs-ui/components/callout",
					"fumadocs-ui/components/card",
					"fumadocs-ui/components/files",
					"fumadocs-ui/components/steps",
					"fumadocs-ui/components/tabs",
					"fumadocs-twoslash/ui",
				],
			},
		},
	},
	// Both Vitest modes import modules directly. Only dev and build need the site plugins.
	plugins: lazyPlugins(() => [
		fumadocsMdx(),
		...(mode === "test" || mode === "prerender"
			? []
			: [
					{
						name: "crust-benchmark-report",
						configureServer(server) {
							// Serve the same local report as the chart, before MDX transforms it.
							server.middlewares.use("/benchmarks/results.md", (_req, res) => {
								res.setHeader("Content-Type", "text/plain; charset=utf-8");
								res.end(benchmarkReport);
							});
						},
					} satisfies Plugin,
					{
						name: "crust-github-stars",
						async config() {
							return { define: { CRUST_GITHUB_STARS: JSON.stringify(await githubStars()) } };
						},
					},
					landingTwoslash(),
					tailwindcss(),
					cloudflare({ viteEnvironment: { name: "ssr" } }),
					tanstackStart({
						pages: i18n.languages.flatMap((lang) => [
							{ path: localizedPath("/", lang) },
							// Build the search indexes here, not on a Worker's first query.
							{ path: searchIndexPath(lang) },
						]),
						prerender: {
							enabled: true,
							// Leave text and Markdown to the Worker. The HTML crawler appends a slash.
							filter: ({ path }) => !/\.(?:txt|md)(?:[?#]|$)/.test(path),
						},
					}),
					react(),
					gtTanstackStart(),
				]),
	]),
	run: {
		tasks: {
			...toolingTasks,
			"check:types:task": {
				...toolingTasks["check:types:task"],
				dependsOn: [upstreamBuild, "cf-typegen"],
			},
			// The site build (prerender) and dev server always run fresh.
			"build:task": {
				command: "vp build && vp test run --mode prerender",
				dependsOn: [upstreamBuild, "cf-typegen"],
				cache: false,
			},
			"dev:task": {
				command: "vp dev",
				dependsOn: [upstreamBuild, "cf-typegen"],
				cache: false,
			},
		},
	},
}));
