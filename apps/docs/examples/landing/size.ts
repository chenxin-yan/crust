// @types: node
import { stat } from "node:fs/promises";

import { Crust, rendersResult } from "crustjs";
import { json } from "crustjs/extensions";

const app = new Crust("size")
	.extend(json())
	.args({ name: "file", type: "path", required: true })
	.action(async ({ args, stdout }) => {
		const { size: bytes } = await stat(args.file);
		//                                      ^?
		if (!rendersResult(stdout)) {
			stdout(`${bytes} bytes`);
		}
		return { bytes };
	});

await app.execute();
