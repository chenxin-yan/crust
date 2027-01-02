import { transformerTwoslash } from "fumadocs-twoslash";
import { createFileSystemTypesCache } from "fumadocs-twoslash/cache-fs";
import type { ShikiTransformer } from "shiki";

/**
 * Shiki themes shared by docs pages and the landing snippets. The landing
 * highlighter (`vite/landing-twoslash.ts`) imports these theme modules
 * statically, so change both together.
 */
export const CODE_THEMES = { light: "gruvbox-light-hard", dark: "gruvbox-dark-hard" } as const;

/**
 * Only `// ^?` selections get hovers; the annotations are stripped from displayed code.
 * `jsdoc: false` leaves only the type in each hover.
 */
export function twoslashHovers(explicitTrigger = true, jsdoc = true): Array<ShikiTransformer> {
	return [
		transformerTwoslash({
			explicitTrigger,
			rendererRich: { jsdoc },
			twoslashOptions: {
				// Resolve example imports from the docs package even when tests run at the repo root.
				cwd: import.meta.dirname,
				handbookOptions: { noStaticSemanticInfo: true },
			},
			// Separate from the old automatic-hover cache, whose keys include code but not options.
			typesCache: createFileSystemTypesCache({
				dir: "node_modules/.cache/twoslash-selected-hovers",
			}),
		}),
		{
			name: "crust:twoslash-query-hovers",
			preprocess() {
				const result = this.meta.twoslash;
				if (!result) {
					return;
				}
				// Keep explicit queries discoverable on hover rather than adding inline type panels.
				this.meta.twoslash = {
					...result,
					nodes: result.nodes.map((node) =>
						node.type === "query" ? { ...node, type: "hover" } : node,
					),
				};
			},
		},
	];
}
