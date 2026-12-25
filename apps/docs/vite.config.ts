import { cloudflare } from "@cloudflare/vite-plugin";
import tailwindcss from "@tailwindcss/vite";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import react from "@vitejs/plugin-react";
import { fumadocsMdx } from "fumadocs-mdx/vite";
import { gtTanstackStart } from "gt-tanstack-start/plugin/vite";
import { defineConfig, lazyPlugins } from "vite-plus";

import { testTags, toolingTasks, upstreamBuild } from "../../vite.shared.ts";
import { MODULE_PAGES } from "./package-pages.ts";
import { i18n, localizedPath, searchIndexPath } from "./src/lib/locales.ts";
import { siteConfig } from "./src/lib/seo.ts";
import { landingTwoslash } from "./vite/landing-twoslash.ts";

// Resolve once for both server and browser. Offline or rate-limited builds still work.
async function githubStars(): Promise<number | null> {
	try {
		const repo = new URL(siteConfig.githubUrl).pathname;
		const response = await fetch("https://api.github.com/repos" + repo, {
			signal: AbortSignal.timeout(2000),
		});
		if (response.ok) {
			const data: unknown = await response.json();
			if (
				data &&
				typeof data === "object" &&
				"stargazers_count" in data &&
				typeof data.stargazers_count === "number" &&
				Number.isSafeInteger(data.stargazers_count) &&
				data.stargazers_count >= 0
			) {
				return data.stargazers_count;
			}
		}
	} catch {
		// A star count is optional, not a prerequisite for serving the docs.
	}
	return null;
}

export default defineConfig(({ mode }) => ({
	define: { CRUST_MODULES: JSON.stringify(MODULE_PAGES) },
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
			// The site build (prerender) and dev server always run fresh.
			"build:task": {
				command: "vp build && bun check-links.mjs",
				dependsOn: [upstreamBuild],
				cache: false,
			},
			"dev:task": {
				command: "vp dev",
				dependsOn: [upstreamBuild],
				cache: false,
			},
		},
	},
}));
