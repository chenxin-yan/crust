import { run, defineCommand, defineExtension } from "crustjs";

export const outcomes = defineExtension("acme:outcomes")
	.flags({ skip: { type: "boolean" } })
	.handle("skip", () => {}) // [!code highlight]
	// [!code highlight:2]
	.postRun((ctx, outcome) => {
		ctx.stdout(`outcome: ${outcome.status}`);
		//                             ^?
	});

const completed = defineCommand("app")
	.extend(outcomes)
	.action(() => {});
console.log((await run(completed, [])).stdout); // => "outcome: completed\n"
console.log((await run(completed, [], { flags: { skip: true } })).stdout);
// => "outcome: handled\n"

const failed = defineCommand("app")
	.extend(outcomes)
	.action(() => {
		throw new Error("boom");
	});
console.log((await run(failed, [])).stdout); // => "outcome: failed\n"
