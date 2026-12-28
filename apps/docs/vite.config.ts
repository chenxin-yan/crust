import { spawnSync } from "node:child_process";

import { cloudflare } from "@cloudflare/vite-plugin";
import tailwindcss from "@tailwindcss/vite";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import react from "@vitejs/plugin-react";
import { fumadocsMdx } from "fumadocs-mdx/vite";
import { gtTanstackStart } from "gt-tanstack-start/plugin/vite";
import { defineConfig, lazyPlugins } from "vite-plus";

import { testTags, toolingTasks, upstreamBuild } from "../../vite.shared.ts";
import { MODULE_PAGES } from "./package-pages.ts";
import { githubStars } from "./src/lib/github-stars.ts";
import { i18n, localizedPath, searchIndexPath } from "./src/lib/locales.ts";
import { landingTwoslash } from "./vite/landing-twoslash.ts";

// A docs deploy can change independently of the CLI release. Never send an
// arbitrary environment value or a local filesystem path as a build label.
function docsRelease() {
	const revision = spawnSync("git", ["rev-parse", "HEAD"], {
		cwd: import.meta.dirname,
		encoding: "utf8",
		timeout: 3000,
	}).stdout?.trim();
	return revision && /^[a-f0-9]{40}$/.test(revision) ? revision : null;
}

export default defineConfig(({ mode }) => ({
	define: {
		CRUST_MODULES: JSON.stringify(MODULE_PAGES),
		CRUST_DOCS_RELEASE: JSON.stringify(mode === "test" ? "a".repeat(40) : docsRelease()),
	},
	test: {
		tags: testTags,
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
	// `vp test` (mode "test") imports site modules directly and compiles the docs collection like the
	// site; the Cloudflare and TanStack Start plugins serve only dev and build.
	plugins: lazyPlugins(() => [
		fumadocsMdx(),
		...(mode === "test"
			? []
			: [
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
				command: "vp build && bun check-links.mjs",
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
