import type { benchmarks } from "../benchmarks";
import type { MODULE_PAGES } from "../package-pages";

declare global {
	// Inject only the landing chart rows and sidebar metadata, not the full report or manifests.
	const CRUST_BENCHMARKS: typeof benchmarks;
	const CRUST_MODULES: typeof MODULE_PAGES;
	const CRUST_GITHUB_STARS: number | null;
}
