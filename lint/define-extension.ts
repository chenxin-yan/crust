import { statSync } from "node:fs";

/** A `defineExtension(` call up to its id argument, with or without type arguments (`defineExtension<"version">(`). */
export const DEFINE_EXTENSION_CALL = String.raw`\bdefineExtension\s*(?:<[^()]*>)?\(\s*`;

/** Whether `path` is a file: an import of a directory resolves to its `index.ts`, which the rules do not follow. */
export function isFile(path: string): boolean {
	return statSync(path, { throwIfNoEntry: false })?.isFile() === true;
}
