import { renderManPageMdoc } from "./mdoc.ts";
import type { RenderManPageMdocOptions } from "./mdoc.ts";

export interface WriteManPageOptions extends RenderManPageMdocOptions {
	/**
	 * Output path (e.g. `man/mycli.1`). A relative path resolves against the working
	 * directory. Parent directories are created.
	 */
	outfile: string;
}

/** Render an mdoc(7) manual page from a Command Snapshot and write it to `outfile`. */
export async function writeManPage(options: WriteManPageOptions): Promise<void> {
	const { mkdir, writeFile } = process.getBuiltinModule("node:fs/promises");
	const pathModule = process.getBuiltinModule("node:path");
	const mdoc = renderManPageMdoc(options);
	const outfile = pathModule.resolve(options.outfile);
	await mkdir(pathModule.dirname(outfile), { recursive: true });
	await writeFile(outfile, mdoc);
}
