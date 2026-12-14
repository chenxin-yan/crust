import { Crust } from "./crust.ts";
import type { AnyCrust } from "./crust.ts";

// Names are checked when the CLI runs from source and by `crust build`, not by the types.
function _constructorNames() {
	const _broad: Crust = new Crust("literal");
	const _anyCrust: AnyCrust = new Crust("literal");
	function identity<T extends AnyCrust>(app: T): T {
		return app;
	}
	identity(new Crust("literal").flags({ ok: { type: "boolean" } }));
}
