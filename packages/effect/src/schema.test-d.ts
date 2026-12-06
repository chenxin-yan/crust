import { Crust } from "@crustjs/core";
import { Schema } from "effect";

import { standardSchema } from "./schema.ts";

type Equal<A, B> =
	(<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;
type Expect<T extends true> = T;

const Status = Schema.Struct({ id: Schema.Number, checkedAt: Schema.DateFromString });

// The action returns the schema's encoded type and the command's result is its decoded type.
const app = new Crust("cli")
	.output(standardSchema(Status))
	.args({ name: "level", schema: standardSchema(Schema.Literals(["low", "high"])) })
	.flags({ port: { type: "string", schema: standardSchema(Schema.FiniteFromString) } })
	.action(({ args, flags }) => {
		type _Arg = Expect<Equal<typeof args.level, "low" | "high">>;
		type _Flag = Expect<Equal<typeof flags.port, number>>;
		return { id: 1, checkedAt: "2026-01-01T00:00:00Z" };
	});
const outcome = await app.run([]);
if (outcome.status === "completed") {
	type _Result = Expect<
		Equal<typeof outcome.result, { readonly id: number; readonly checkedAt: Date }>
	>;
}

new Crust("cli")
	.output(standardSchema(Status))
	// @ts-expect-error -- the action must return the encoded type: `checkedAt` is a string.
	.action(() => ({ id: 1, checkedAt: new Date() }));

// What it returns is still the Effect schema.
const wrapped = standardSchema(Status);
type _Fields = Expect<Equal<typeof wrapped.fields, typeof Status.fields>>;
