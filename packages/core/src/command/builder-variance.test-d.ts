// Also compiled with `strictFunctionTypes` off (`tsconfig.no-strict-function-types.json`):
// these rules must hold for a consumer who turns it off.
import { Crust } from "./crust.ts";

// a builder is not assignable to a builder whose state differs
function _typecheckBuilderIsInvariantInItsState() {
	const plain = new Crust("cli").action(() => 1);
	const strict = plain.flags({ token: { type: "string", required: true } });

	// @ts-expect-error -- the added required flag would be dropped from run() input
	const widened: typeof plain = strict;
	// @ts-expect-error -- the required flag is missing
	const narrowed: typeof strict = plain;
	void widened;
	void narrowed;
}

// rejects run() and at() on a builder union, whose less restrictive branch would drop required input
function _typecheckRejectsRunAndAtOnBuilderUnion(condition: boolean) {
	const plain = new Crust("cli").action(() => 1);
	const strict = plain.flags({ token: { type: "string", required: true } });
	const app = condition ? strict : plain;

	// @ts-expect-error -- a builder union is not a valid receiver for run()
	void app.run([]);
	// @ts-expect-error -- a builder union is not a valid receiver for run()
	void app.run([], {});
	// @ts-expect-error -- a builder union is not a valid receiver for run()
	void app.run([], { flags: { token: "t" } });
	// @ts-expect-error -- a builder union is not a valid receiver for at()
	void app.at([]).run();
	void strict.run([], { flags: { token: "t" } });
	void strict.at([]).run({ flags: { token: "t" } });
	void plain.run([]);
}
