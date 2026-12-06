//#region quick-example
import { Crust, defineContext } from "@crustjs/core";
import { handler, layer, service } from "@crustjs/effect";
import { Context, Effect, Layer } from "effect";

class Db extends Context.Service<Db, { readonly query: (sql: string) => Promise<string> }>()(
	"app/Db",
) {}

const pool = {
	query: async (sql: string) => `rows for ${sql}`,
	end: async () => {},
};

const DbLive = Layer.effect(
	Db,
	Effect.acquireRelease(
		Effect.sync(() => ({ query: (sql: string) => pool.query(sql) })),
		() => Effect.promise(() => pool.end()),
	),
);

const db = layer("db", DbLive);
const config = defineContext("config").setup(() => ({ limit: 10 }));

const app = new Crust("app")
	.provide(db(), config())
	.args({ name: "table", type: "string", required: true })
	.action(
		handler(function* ({ args }) {
			const d = yield* Db;
			const cfg = yield* service(config);
			return yield* Effect.promise(() => d.query(`select * from ${args.table} limit ${cfg.limit}`));
		}),
	);

await app.execute();
//#endregion

//#region handler
class Store extends Context.Service<Store, { readonly query: (sql: string) => string }>()(
	"app/Store",
) {}
const store = layer("store", Layer.succeed(Store, { query: (sql) => `rows for ${sql}` }));

const base = new Crust("app")
	.provide(store())
	.args({ name: "table", type: "string", required: true });

// Generator form, like `Effect.fn`.
base.action(
	handler(function* ({ args }) {
		const s = yield* Store;
		return s.query(`select * from ${args.table}`);
	}),
);

// Effect form.
base.action(
	handler(({ args }) => Effect.map(Store, (s) => s.query(`select * from ${args.table}`))),
);
//#endregion

//#region service
const limits = defineContext("limits").setup(() => ({ limit: 10 }));

new Crust("app").provide(limits()).action(
	handler(function* () {
		const { limit } = yield* service(limits); // { limit: number }
		return limit;
	}),
);

new Crust("app").action(
	// @ts-expect-error -- no limits Context on this path.
	handler(function* () {
		return (yield* service(limits)).limit;
	}),
);
//#endregion

//#region tagged-errors
import { CrustError } from "@crustjs/core";
import { tryCrust } from "@crustjs/effect";

const program = tryCrust(() => {
	throw new CrustError("PARSE", 'Unknown flag "--bogus"', {
		flag: "bogus",
		reason: "unknown-flag",
	});
}).pipe(Effect.catchTag("CrustParseError", (error) => Effect.succeed(error.details?.flag)));
//#endregion

//#region schemas
import { standardSchema } from "@crustjs/effect";
import { Schema } from "effect";

const Status = Schema.Struct({ port: Schema.Finite, state: Schema.Literals(["up", "down"]) });

new Crust("status")
	.output(standardSchema(Status))
	.flags({ port: { type: "string", schema: standardSchema(Schema.FiniteFromString) } })
	.action(({ flags }) => ({ port: flags.port, state: "up" }));
//#endregion

//#region error-code
import { Data } from "effect";

class Unreachable extends Data.TaggedError("Unreachable")<{ readonly message: string }> {
	readonly code = "UNREACHABLE";
}
//#endregion

export { program, Unreachable };
