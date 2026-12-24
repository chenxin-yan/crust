import { confirmation } from "../../src/extensions/confirmation.ts";
import { defineCommand } from "../../src/index.ts";
import type { Equal, Expect } from "../support/helpers.ts";

function _confirmTypesItsContextValue() {
	defineCommand("drop")
		.use(confirmation)
		.action(async ({ ctx }) => {
			type _Confirm = Expect<
				Equal<Awaited<typeof ctx.confirm>, (message: string) => Promise<void>>
			>;
		});
}
