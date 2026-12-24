import type { StandardSchema } from "@crustjs/utils/schema";

import { defineCommand } from "../../src/command/crust.ts";

declare const schema: StandardSchema<string, number>;
defineCommand("cli")
	.args({ name: "__proto__", type: "string", required: true })
	.flags({
		constructor: { type: "string", required: true },
		toString: { type: "string", required: true },
		hasOwnProperty: { type: "string", required: true },
		schema: { type: "string", schema },
	})
	.action(({ args, flags }) => {
		const _values: Array<string> = [
			args.__proto__,
			flags.constructor,
			flags.toString,
			flags.hasOwnProperty,
		];
		const _output: number = flags.schema;
	});
