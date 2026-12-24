import { defineCommand } from "../../src/command/crust.ts";
import type { AnyCrust } from "../../src/command/crust.ts";

// Names are checked when the CLI runs from source and by `crust build`, not by the types.
function _definitionNames() {
	const _broad: ReturnType<typeof defineCommand> = defineCommand("literal");
	const _anyCrust: AnyCrust = defineCommand("literal");
	function identity<T extends AnyCrust>(app: T): T {
		return app;
	}
	identity(defineCommand("literal").flags({ ok: { type: "boolean" } }));
}
