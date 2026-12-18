import { fileURLToPath } from "node:url";

import { defineConfig } from "vite-plus";

import { libraryTasks, pack, testTags } from "../../vite.shared.ts";

export default defineConfig({
	test: { tags: testTags },
	pack: [
		pack,
		{
			fixedExtension: pack.fixedExtension,
			outDir: "dist/bun",
			dts: false,
			alias: { "./string-width.ts": fileURLToPath(new URL("./src/width-bun.ts", import.meta.url)) },
		},
	],
	run: { tasks: libraryTasks },
});
