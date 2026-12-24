import { defineCommand } from "./crust.ts";
// Also compiled with `strictFunctionTypes` off (`tsconfig.no-strict-function-types.json`):
// these rules must hold for a consumer who turns it off.
import { run, at } from "./run-invocation.ts";

// a builder is not assignable to a builder whose state differs
function _typecheckBuilderIsInvariantInItsState() {
	const plain = defineCommand("cli").action(() => 1);
	const strict = plain.flags({ token: { type: "string", required: true } });

	// @ts-expect-error -- the added required flag would be dropped from run() input
	const _widened: typeof plain = strict;
	// @ts-expect-error -- the required flag is missing
	const _narrowed: typeof strict = plain;
}

// rejects run() and at() on a builder union, whose less restrictive branch would drop required input
function _typecheckRejectsRunAndAtOnBuilderUnion(condition: boolean) {
	const plain = defineCommand("cli").action(() => 1);
	const strict = plain.flags({ token: { type: "string", required: true } });
	const app = condition ? strict : plain;

	// @ts-expect-error -- a builder union is not a valid receiver for run()
	void run(app, []);
	// @ts-expect-error -- a builder union is not a valid receiver for run()
	void run(app, [], {});
	// @ts-expect-error -- a builder union is not a valid receiver for run()
	void run(app, [], { flags: { token: "t" } });
	// @ts-expect-error -- a builder union is not a valid receiver for at()
	void at(app, []).run();
	void run(strict, [], { flags: { token: "t" } });
	void at(strict, []).run({ flags: { token: "t" } });
	void run(plain, []);
}
