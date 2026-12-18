// @types: node
import { stat } from "node:fs/promises";

import { execute, Crust } from "crustjs";
import { json } from "crustjs/extensions";

const app = new Crust("size")
	.extend(json())
	.args({ name: "file", type: "path", required: true })
	.action(async ({ args }) => {
		const { size: bytes } = await stat(args.file);
		//                                      ^?
		return { bytes };
	})
	.print(({ bytes }) => `${bytes} bytes`);

await execute(app);
