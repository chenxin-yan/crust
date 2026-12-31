//#region env-example
import { handler, service } from "@crustjs/effect";
import { defineCommand } from "crustjs";
import { defineEnv } from "crustjs/env";

const env = defineEnv("env", {
	PORT: { type: "number", default: 3000 },
	API_TOKEN: { type: "string", required: true },
});

const app = defineCommand("app")
	.provide(env())
	.use(env)
	.action(
		handler(function* () {
			const { PORT } = yield* service(env);
			//      ^?
			return PORT;
		}),
	);
//#endregion

//#region env-recovery
import { Effect } from "effect";

export const diagnostic = app.action(
	handler(() =>
		service(env).pipe(
			Effect.map(() => "Environment is valid"),
			Effect.catchTag("CrustEnvError", (error) =>
				Effect.succeed(
					error.details.issues.map((issue) => `${issue.name}: ${issue.received}`).join("\n"),
				),
			),
		),
	),
);
//#endregion

//#region env-testing
defineCommand("test")
	.provide(env.of({ PORT: 9000, API_TOKEN: "test" }))
	.use(env)
	.action(
		handler(function* () {
			return (yield* service(env)).PORT;
		}),
	);
//#endregion
