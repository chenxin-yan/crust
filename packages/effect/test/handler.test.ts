import { execute, run as runApp, defineCommand, CrustError, defineContext } from "crustjs";
import { captureExecute } from "crustjs/testing";
import { Cause, Context, Data, Effect, Exit, Layer } from "effect";
import { describe, expect, it } from "vite-plus/test";

import { CrustDefinitionError } from "../src/errors.ts";
import { handler, service } from "../src/handler.ts";
import { layer } from "../src/layer.ts";
import type { LayerValue } from "../src/layer.ts";
import { defined } from "./support/helpers.ts";

class Db extends Context.Service<Db, { readonly query: (sql: string) => string }>()("test/Db") {}
class Cache extends Context.Service<Cache, { readonly get: (key: string) => string }>()(
	"test/Cache",
) {}

function resource<Self, Shape>(
	log: Array<string>,
	key: Context.Key<Self, Shape>,
	label: string,
	shape: Shape,
	onRelease?: (exit: Exit.Exit<unknown, unknown>) => void,
): Layer.Layer<Self> {
	return Layer.effect(
		key,
		Effect.acquireRelease(
			Effect.sync(() => {
				log.push(`acquire ${label}`);
				return shape;
			}),
			(_, exit) =>
				Effect.sync(() => {
					log.push(`release ${label}`);
					onRelease?.(exit);
				}),
		),
	);
}

/** A "db" layer whose finalizer records the Exit it is handed. */
function exitRecordingDb() {
	const exits: Array<Exit.Exit<unknown, unknown>> = [];
	const db = layer(
		"db",
		resource([], Db, "db", { query: (sql) => sql }, (exit) => exits.push(exit)),
	);
	return { exits, db };
}

describe("handler with layer", () => {
	it("builds every declared layer at handler start and releases them in reverse order after success", async () => {
		const log: Array<string> = [];
		const db = layer("db", resource(log, Db, "db", { query: (sql) => `rows(${sql})` }));
		const cache = layer("cache", resource(log, Cache, "cache", { get: (key) => key }));
		const app = defineCommand("cli")
			.provide(db(), cache())
			.use(db, cache)
			.args({ name: "table", type: "string", required: true })
			.action(
				handler(({ args }) => {
					// Runs when handler() calls fn: both layers must already be built.
					log.push("action");
					return Effect.gen(function* () {
						const database = yield* Db;
						yield* Cache;
						return database.query(`select * from ${args.table}`);
					});
				}),
			);

		const outcome = await runApp(app, [], { args: { table: "users" } });

		expect(outcome.status === "completed" && outcome.result).toBe("rows(select * from users)");
		expect(log).toEqual(["acquire db", "acquire cache", "action", "release cache", "release db"]);
	});

	it("leaves provided layers unbuilt unless the action declares them", async () => {
		const log: Array<string> = [];
		const db = layer("db", resource(log, Db, "db", { query: (sql) => sql }));
		const cache = layer("cache", resource(log, Cache, "cache", { get: (key) => key }));
		const app = defineCommand("cli")
			.provide(db(), cache())
			.use(db)
			.action(handler(() => Effect.map(Db, (database) => database.query("ok"))));

		const outcome = await runApp(app, []);

		expect(outcome.status === "completed" && outcome.result).toBe("ok");
		expect(log).toEqual(["acquire db", "release db"]);
	});

	it("hands the program's Exit to finalizers", async () => {
		const { exits, db } = exitRecordingDb();
		const run = (program: Effect.Effect<unknown, unknown, Db>) =>
			runApp(
				defineCommand("cli")
					.provide(db())
					.use(db)
					.action(handler(() => program)),
				[],
			);
		const boom = new Error("boom");

		await run(Effect.map(Db, () => "ok"));
		await run(Effect.flatMap(Db, () => Effect.fail(boom)));
		await run(Effect.flatMap(Db, () => Effect.interrupt));

		expect(exits).toHaveLength(3);
		const [success, failure, interruption] = exits;
		if (success === undefined || failure === undefined || interruption === undefined) {
			throw new Error("Expected three exits");
		}
		expect(Exit.isSuccess(success) && success.value).toBe("ok");
		expect(Exit.isFailure(failure) && Cause.squash(failure.cause)).toBe(boom);
		expect(Exit.isFailure(interruption) && Cause.hasInterruptsOnly(interruption.cause)).toBe(true);
	});

	it("closes already-built layers with a failure Exit when a sibling layer fails to build", async () => {
		const { exits, db } = exitRecordingDb();
		const broken = new Error("cache is down");
		const cache = layer("cache", Layer.effect(Cache, Effect.die(broken)));
		const app = defineCommand("cli")
			.provide(db(), cache())
			.use(db, cache)
			.action(handler(() => Effect.map(Db, () => "unreachable")));

		const outcome = await runApp(app, []);

		expect(outcome.status === "failed" && outcome.error).toBe(broken);
		expect(exits).toHaveLength(1);
		const exit = defined(exits[0], "an exit");
		expect(Exit.isFailure(exit) && Cause.squash(exit.cause)).toBe(broken);
	});

	it("treats a synchronous throw from the program factory as the program's failure", async () => {
		const { exits, db } = exitRecordingDb();
		const boom = new Error("boom before any Effect");
		const app = defineCommand("cli")
			.provide(db())
			.use(db)
			.action(
				handler((): Effect.Effect<never, never, Db> => {
					throw boom;
				}),
			);

		const outcome = await runApp(app, []);

		expect(outcome.status === "failed" && outcome.error).toBe(boom);
		expect(exits).toHaveLength(1);
		const exit = defined(exits[0], "an exit");
		expect(Exit.isFailure(exit) && Cause.squash(exit.cause)).toBe(boom);
	});

	it("keeps plain Contexts lazy: service() builds once, untouched Contexts never", async () => {
		let configBuilt = 0;
		const db = layer("db", Layer.succeed(Db, { query: (sql) => sql }));
		const config = defineContext("config").setup(() => {
			configBuilt++;
			return { prefix: "cfg" };
		});
		const untouched = defineContext("untouched").setup(() => {
			throw new Error("must stay lazy");
		});
		const app = defineCommand("cli")
			.provide(db(), config(), untouched())
			.use(db, config, untouched)
			.action(
				handler(function* () {
					const database = yield* Db;
					const first = yield* service(config);
					const second = yield* service(config);
					return database.query(`${first.prefix}:${second.prefix}`);
				}),
			);

		const outcome = await runApp(app, []);

		expect(outcome.status === "completed" && outcome.result).toBe("cfg:cfg");
		expect(configBuilt).toBe(1);
	});

	it("ignores a plain Context that shares its name with a layer in another app", async () => {
		layer("shared", Layer.succeed(Db, { query: (sql) => sql }));
		const shared = defineContext("shared").setup(() => {
			throw new Error("must stay lazy");
		});
		const app = defineCommand("other")
			.provide(shared())
			.use(shared)
			.action(handler(() => Effect.succeed("plain")));

		const outcome = await runApp(app, []);

		expect(outcome.status === "completed" && outcome.result).toBe("plain");
	});

	it("skips a layer shadowed by a descendant plain Context, keeping the plain Context lazy", async () => {
		const log: Array<string> = [];
		const shared = layer("shared", resource(log, Db, "layer", { query: (sql) => sql }));
		let plainBuilds = 0;
		const plain = defineContext("shared").setup(() => {
			plainBuilds++;
			return { port: 80 };
		});
		const app = defineCommand("cli")
			.provide(shared())
			.add(
				defineCommand("child")
					.provide(plain())
					.use(plain)
					.action(handler(() => Effect.succeed("ok"))),
			);

		const outcome = await runApp(app, ["child"]);

		expect(outcome.status === "completed" && outcome.result).toBe("ok");
		expect(plainBuilds).toBe(0);
		expect(log).toEqual([]);
	});

	it("builds only the effective layer when a descendant layer shadows an ancestor, in provider order", async () => {
		const log: Array<string> = [];
		const ancestor = layer("shared", resource(log, Db, "ancestor", { query: () => "ancestor" }));
		const second = layer("second", resource(log, Db, "second", { query: () => "second" }));
		const descendant = layer(
			"shared",
			resource(log, Db, "descendant", { query: () => "descendant" }),
		);
		const app = defineCommand("cli")
			.provide(ancestor(), second())
			.add(
				defineCommand("child")
					.provide(descendant())
					.use(descendant, second)
					.action(
						handler(function* () {
							return (yield* Db).query("");
						}),
					),
			);

		const outcome = await runApp(app, ["child"]);

		// The later effective provider wins service conflicts, as Core's last same-name provider does.
		expect(outcome.status === "completed" && outcome.result).toBe("descendant");
		expect(log).toEqual([
			"acquire second",
			"acquire descendant",
			"release descendant",
			"release second",
		]);
	});

	it("provides a descendant same-factory layer .of() double without building the live layer", async () => {
		const log: Array<string> = [];
		const db = layer("db", resource(log, Db, "live", { query: () => "live" }));
		// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- LayerValue's brand is type-only; a built Context is the runtime value
		const double = Context.make(Db, { query: () => "double" }) as LayerValue<Db>;
		const app = defineCommand("cli")
			.provide(db())
			.add(
				defineCommand("child")
					.provide(db.of(double))
					.use(db)
					.action(
						handler(function* () {
							return (yield* Db).query("");
						}),
					),
			);

		const outcome = await runApp(app, ["child"]);

		expect(outcome.status === "completed" && outcome.result).toBe("double");
		expect(log).toEqual([]);
	});

	it("fails service() with Core's missing-context error when the Context is off the path", async () => {
		const config = defineContext("config").setup(() => ({ limit: 3 }));
		const app = defineCommand("cli").action(
			handler(() =>
				// @ts-expect-error -- no config on the path; the runtime check backs the type.
				service(config).pipe(
					Effect.map(() => "unreachable"),
					Effect.catchTag("CrustDefinitionError", (error) => Effect.succeed(error)),
				),
			),
		);

		const outcome = await runApp(app, []);

		const caught = outcome.status === "completed" ? outcome.result : undefined;
		expect(caught).toBeInstanceOf(CrustDefinitionError);
		expect(caught).toHaveProperty("cause", expect.any(CrustError));
		expect(caught).toHaveProperty("details", {
			subject: "context",
			name: "config",
			reason: "missing-context",
		});
	});

	it.each([false, true])(
		"rejects a different same-name factory without building it (compatible=%s)",
		async (compatible) => {
			const expected = defineContext("config").setup(() => ({ port: 80 }));
			let builds = 0;
			const actual = defineContext("config").setup(() => {
				builds++;
				return compatible ? { port: 80 } : { label: "wrong" };
			});
			const app = defineCommand("cli")
				.provide(actual())
				.use(actual)
				.action(
					handler(() =>
						// @ts-expect-error -- ctx.config is another value type; the runtime check backs it.
						service(expected).pipe(
							Effect.catchTag("CrustDefinitionError", (error) => Effect.succeed(error)),
						),
					),
				);
			const outcome = await runApp(app, []);
			expect(outcome.status === "completed" && outcome.result).toBeInstanceOf(CrustDefinitionError);
			expect(builds).toBe(0);
		},
	);

	it("rejects a matching ancestor factory shadowed by a different descendant factory", async () => {
		const expected = defineContext("config").setup(() => ({ port: 80 }));
		let builds = 0;
		const replacement = defineContext("config").setup(() => {
			builds++;
			return { label: "replacement" };
		});
		const app = defineCommand("cli")
			.provide(expected())
			.add(
				defineCommand("child")
					.provide(replacement())
					.use(replacement)
					.action(
						handler(() =>
							// @ts-expect-error -- the descendant's config is another value type; the runtime check backs it.
							service(expected).pipe(
								Effect.catchTag("CrustDefinitionError", (error) => Effect.succeed(error)),
							),
						),
					),
			);
		const outcome = await runApp(app, ["child"]);
		expect(outcome.status === "completed" && outcome.result).toBeInstanceOf(CrustDefinitionError);
		expect(builds).toBe(0);

		const effective = defineCommand("cli")
			.provide(expected())
			.add(
				defineCommand("child")
					.provide(replacement())
					.use(replacement)
					.action(
						handler(function* () {
							return (yield* service(replacement)).label;
						}),
					),
			);
		const resolved = await runApp(effective, ["child"]);
		expect(resolved.status === "completed" && resolved.result).toBe("replacement");
		expect(builds).toBe(1);
	});

	it("accepts descendant same-factory .of shadowing", async () => {
		const config = defineContext("config").setup(() => ({ port: 80 }));
		const app = defineCommand("cli")
			.provide(config())
			.add(
				defineCommand("child")
					.provide(config.of({ port: 123 }))
					.use(config)
					.action(
						handler(function* () {
							return (yield* service(config)).port;
						}),
					),
			);
		const outcome = await runApp(app, ["child"]);
		expect(outcome.status === "completed" && outcome.result).toBe(123);
	});

	it("releases a Context pulled while a layer acquires before the layer itself", async () => {
		const log: Array<string> = [];
		let pullPlain: (() => void) | undefined;
		const plain = defineContext("plain").setup(({ defer }) => {
			defer(() => {
				log.push("release plain");
			});
			return "plain";
		});
		const db = layer(
			"db",
			Layer.effect(
				Db,
				Effect.acquireRelease(
					Effect.sync(() => {
						log.push("acquire db");
						pullPlain?.();
						return { query: (sql: string) => sql };
					}),
					() =>
						Effect.sync(() => {
							log.push("release db");
						}),
				),
			),
		);
		const app = defineCommand("cli")
			.provide(plain(), db())
			.use(plain, db)
			.action(async ({ ctx }) => {
				pullPlain = () => void ctx.plain;
				return Context.get(await ctx.db, Db).query("select 1");
			});

		const outcome = await runApp(app, []);

		expect(outcome.status === "completed" && outcome.result).toBe("select 1");
		expect(log).toEqual(["acquire db", "release plain", "release db"]);
	});
});

describe("handler under execute()", () => {
	it("renders a failing layer release after the program failure", async () => {
		const db = layer(
			"db",
			Layer.effect(
				Db,
				Effect.acquireRelease(Effect.succeed({ query: () => "row" }), () =>
					Effect.sync(() => {
						throw new Error("db release failed");
					}),
				),
			),
		);
		const app = defineCommand("cli")
			.provide(db())
			.use(db)
			.action(handler(() => Effect.fail(new Error("boom"))));

		const captured = await captureExecute(app, []);

		expect(captured.exitCode).toBe(1);
		expect(captured.stderr).toContain("Error: boom");
		expect(captured.stderr).toContain("Cleanup failed: ");
		expect(captured.stderr).toContain("db release failed");
	});

	it("names a message-less tagged error by its tag", async () => {
		class NotFound extends Data.TaggedError("NotFound") {}
		const app = defineCommand("cli").action(handler(() => Effect.fail(new NotFound())));

		const captured = await captureExecute(app, []);

		expect(captured).toMatchObject({ exitCode: 1, stderr: "Error: NotFound\n" });
	});

	it.each([new DOMException("Caller cancelled.", "AbortError"), new Error("deadline exceeded")])(
		"interrupts the program and finalizers regardless of the caller's abort reason: %s",
		async (reason) => {
			const { exits, db } = exitRecordingDb();
			const controller = new AbortController();
			const started = Promise.withResolvers<void>();
			const app = defineCommand("cli")
				.provide(db())
				.use(db)
				.action(
					handler(function* () {
						yield* Db;
						started.resolve();
						return yield* Effect.never;
					}),
				);
			const stderr: Array<string> = [];
			// Direct execute() (captureExecute has no signal option) sets process.exitCode; restore it.
			const previousExitCode = process.exitCode;
			try {
				const exitCode = execute(app, {
					argv: [],
					io: {
						stdout: { write() {} },
						stderr: { write: (chunk) => void stderr.push(String(chunk)) },
					},
					signal: controller.signal,
				});

				await started.promise;
				controller.abort(reason);

				expect(await exitCode).toBe(130);
			} finally {
				process.exitCode = previousExitCode;
			}
			expect(stderr).toEqual([]);
			expect(exits).toHaveLength(1);
			const exit = defined(exits[0], "an exit");
			expect(Exit.isFailure(exit) && Cause.hasInterruptsOnly(exit.cause)).toBe(true);
		},
	);

	it.each(["separate", "composed"])(
		"interrupts acquisition and releases acquired resources in %s Layers",
		async (arrangement) => {
			const exits: Array<Exit.Exit<unknown, unknown>> = [];
			const db = resource([], Db, "db", { query: (sql) => sql }, (exit) => exits.push(exit));
			const acquiring = Promise.withResolvers<void>();
			const cache = Layer.effect(
				Cache,
				Effect.gen(function* () {
					acquiring.resolve();
					return yield* Effect.never;
				}),
			);
			const controller = new AbortController();
			const options = { signal: controller.signal };
			const action = handler(() => Effect.succeed("unreachable"));
			const cli = defineCommand("cli");
			const start = () => {
				if (arrangement === "composed") {
					const both = layer("both", Layer.merge(db, cache));
					return runApp(cli.provide(both()).use(both).action(action), [], {}, options);
				}
				const database = layer("db", db);
				const caching = layer("cache", cache);
				return runApp(
					cli.provide(database(), caching()).use(database, caching).action(action),
					[],
					{},
					options,
				);
			};
			const outcome = start();

			await acquiring.promise;
			controller.abort(new DOMException("Caller cancelled.", "AbortError"));

			const result = await outcome;
			if (result.status !== "failed" || !(result.error instanceof Error)) {
				throw new Error(`Expected a failure with an Error, got ${result.status}`);
			}
			expect(result.error.name).toBe("AbortError");
			expect(exits).toHaveLength(1);
			const exit = defined(exits[0], "an exit");
			expect(Exit.isFailure(exit) && Cause.hasInterruptsOnly(exit.cause)).toBe(true);
		},
	);
});
