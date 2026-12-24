//#region quick-example
import { defineCommand } from "crustjs";
import { defineEnv } from "crustjs/env";

const env = defineEnv("env", {
	DATABASE_URL: { type: "url", required: true, description: "Postgres connection" },
	PORT: { type: "number", default: 3000 },
	LOG_LEVEL: { type: "string", choices: ["debug", "info", "warn"], default: "info" },
	TAGS: { type: "string", multiple: true, delimiter: "," },
});

export const app = defineCommand("app")
	.provide(env())
	.add(
		defineCommand("serve")
			.use(env)
			.action(async ({ ctx, stdout }) => {
				const { DATABASE_URL, PORT } = await ctx.env;
				//      ^?
				stdout(`listening on ${PORT} for ${DATABASE_URL.host}`);
			}),
	);
//#endregion

//#region source
const testEnv = defineEnv(
	"env",
	{ PORT: { type: "number", default: 3000 } },
	{ source: { PORT: "8080" } },
);
//#endregion

//#region errors
import { CrustError, run } from "crustjs";

const outcome = await run(app, ["serve"]);
if (outcome.status === "failed" && outcome.error instanceof CrustError && outcome.error.is("ENV")) {
	for (const { name, expected, received } of outcome.error.details.issues) {
		console.error(`${name}: ${received} (expected ${expected})`);
	}
}
//#endregion

export { testEnv };
