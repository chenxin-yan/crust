import type { Equal, Expect } from "../../tests/helpers.ts";
import { defineCommand } from "../index.ts";
import { confirmation } from "./confirmation.ts";

function _confirmTypesItsContextValue() {
	defineCommand("drop", (cmd) =>
		cmd.use(confirmation).action(async ({ ctx }) => {
			type _Confirm = Expect<
				Equal<Awaited<typeof ctx.confirm>, (message: string) => Promise<void>>
			>;
		}),
	);
}
