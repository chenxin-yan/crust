import type { MODULE_PAGES } from "../package-pages";

declare global {
	// Vite injects sidebar metadata, not the full package manifests.
	const CRUST_MODULES: typeof MODULE_PAGES;
	const CRUST_GITHUB_STARS: number | null;
	const CRUST_DOCS_RELEASE: string | null;
}
