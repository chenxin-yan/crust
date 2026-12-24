import { run, defineCommand } from "crustjs";
import { Schema } from "effect";

import { standardSchema } from "../src/schema.ts";

type Equal<A, B> =
	(<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;
type Expect<T extends true> = T;

const Status = Schema.Struct({ id: Schema.Finite, port: Schema.FiniteFromString });

// The action returns the schema's encoded type and the command's result is its decoded type.
const app = defineCommand("cli")
	.result(standardSchema(Status))
	.args({ name: "level", schema: standardSchema(Schema.Literals(["low", "high"])) })
	.flags({ port: { type: "string", schema: standardSchema(Schema.FiniteFromString) } })
	.action(({ args, flags }) => {
		type _Arg = Expect<Equal<typeof args.level, "low" | "high">>;
		type _Flag = Expect<Equal<typeof flags.port, number>>;
		return { id: 1, port: "8080" };
	});
const outcome = await run(app, []);
if (outcome.status === "completed") {
	type _Result = Expect<
		Equal<typeof outcome.result, { readonly id: number; readonly port: number }>
	>;
}

defineCommand("cli")
	.result(standardSchema(Status))
	// @ts-expect-error -- the action must return the encoded type: `port` is a string.
	.action(() => ({ id: 1, port: 8080 }));

// What it returns is still the Effect schema.
const wrapped = standardSchema(Status);
type _Fields = Expect<Equal<typeof wrapped.fields, typeof Status.fields>>;
