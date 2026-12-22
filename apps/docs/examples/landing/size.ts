// @types: node
import { stat } from "node:fs/promises";

import { execute, defineCommand } from "crustjs";
import { json } from "crustjs/extensions";

const app = defineCommand("size")
	.extend(json())
	.args({ name: "file", type: "path", required: true })
	.action(async ({ args }) => {
		const { size: bytes } = await stat(args.file);
		//                                      ^?
		return { bytes };
	})
	.print(({ bytes }) => `${bytes} bytes`);

await execute(app);
