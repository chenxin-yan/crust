import { cloudflare } from "@cloudflare/vite-plugin";
import tailwindcss from "@tailwindcss/vite";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import react from "@vitejs/plugin-react";
import { fumadocsMdx } from "fumadocs-mdx/vite";
import { defineConfig, lazyPlugins } from "vite-plus";

import { testTags, toolingTasks, upstreamBuild } from "../../vite.shared.ts";
import { landingTwoslash } from "./vite/landing-twoslash.ts";

export default defineConfig(({ mode }) => ({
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
				// TODO: the Cloudflare Vite plugin crawls SSR deps from the worker entry, so modules
				// first imported by lazily loaded routes (MDX components, Twoslash popups) or by code the
				// fumadocs-mdx macro generates (its runtime, which imports `fumadocs-core/server` when a page
				// loads) are only found on first render, and that mid-session re-optimization loads a second
				// React copy ("Invalid hook call" / null `use`). Listing them here leaves nothing to discover;
				// drop once dev-time SSR re-optimization stops duplicating React.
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
					landingTwoslash(),
					tailwindcss(),
					cloudflare({ viteEnvironment: { name: "ssr" } }),
					tanstackStart({
						prerender: {
							enabled: true,
						},
					}),
					react(),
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
