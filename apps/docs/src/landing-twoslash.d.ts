// Provided by vite/landing-twoslash.ts.
declare module "virtual:landing-twoslash" {
	import type { Root } from "hast";

	import type { SnippetKey } from "./components/landing/snippets";

	/** Shiki hast per landing snippet key, Twoslash-annotated for TypeScript snippets. */
	const hast: Record<SnippetKey, Root>;
	export default hast;
}
