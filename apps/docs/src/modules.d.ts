import type { MODULE_PACKAGES } from "../package-pages";

declare global {
	// Vite injects sidebar metadata, not the full package manifests.
	const CRUST_MODULES: typeof MODULE_PACKAGES;
}
