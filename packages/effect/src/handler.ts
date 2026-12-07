import { contextSources, CrustError } from "@crustjs/core";
import type {
	AnyContextFactory,
	ContextBag,
	ContextInstance,
	CrustCommandContext,
	FactoryValueOf,
} from "@crustjs/core";
import { Context, Effect } from "effect";

import { tryCrust, unwrapExit } from "./errors.ts";
import type { CrustTaggedError } from "./errors.ts";
import { actionExits, layerFactories } from "./layer.ts";
import type { LayerValue } from "./layer.ts";

type ActionInput = CrustCommandContext;

// Hoisted into a typed const: isolatedDeclarations rejects call expressions in an extends clause (TS9021).
const HandlerInputBase: Context.ServiceClass<
	HandlerInput,
	"@crustjs/effect/HandlerInput",
	ActionInput
> = /* @__PURE__ */ Context.Service<HandlerInput, ActionInput>()("@crustjs/effect/HandlerInput");

/** The invocation input, provided to every {@link handler} program so {@link service} can pull plain Contexts. */
export class HandlerInput extends HandlerInputBase {}

declare const ContextServiceBrand: unique symbol;

/**
 * The type-only requirement of {@link service}: the Crust Context named `Name` with value
 * `Value`. {@link handler} accepts it only when the command's `ctx` holds that Context.
 */
export interface ContextService<Name extends string, Value> {
	// A function-typed `value` makes the brand invariant, so a same-name factory with a wider value is rejected.
	readonly [ContextServiceBrand]: { readonly name: Name; readonly value: (value: Value) => Value };
}

/**
 * Union of what a {@link handler} program may require for an action input: the services
 * provided by the {@link layer} Contexts in its `ctx` bag, and a {@link ContextService} per
 * Context in that bag. Open-name bags (`Record<string, …>`) provide nothing: their entries
 * cannot be tied to a provider on the path.
 */
export type ServicesOf<Input> = Input extends { readonly ctx: infer Bag }
	? string extends keyof Bag
		? never
		: {
				[K in keyof Bag & string]-?: Bag[K] extends Promise<infer Value>
					? // A `never` or `any` value is assignable to every layer value and infers `S` as `unknown`.
						| ContextService<K, Value>
						| ([Value] extends [LayerValue<infer S>] ? (unknown extends S ? never : S) : never)
					: never;
			}[keyof Bag & string]
	: never;

/**
 * Adapt an Effect program to a Crust action. Every effective {@link layer} on
 * the command path (not shadowed by a same-name descendant provider) is built
 * up front and its services provided; `ctx` inference
 * is unchanged. A failure rethrows the original error so `execute()` renders
 * it unchanged, and interruption rethrows an `AbortError` so cancellation
 * exits with 130 (143 after SIGTERM, 141 after a closed stdout). Aborting the
 * invocation's `ctx.signal` interrupts the fiber.
 * A compile error saying a service is not assignable to `HandlerInput` means
 * no {@link layer} on the path provides that service; one naming `ContextService<"x", …>`
 * means the command's `ctx` has no Context `x` of that value type for {@link service}.
 */
export function handler<Input extends ActionInput, Out, E>(
	fn: (input: Input) => Effect.Effect<Out, E, ServicesOf<Input> | HandlerInput>,
): (input: Input) => Promise<Out>;
export function handler<
	Input extends ActionInput,
	Eff extends Effect.Effect<unknown, unknown, ServicesOf<Input> | HandlerInput>,
	Out,
>(fn: (input: Input) => Generator<Eff, Out, never>): (input: Input) => Promise<Out>;
export function handler<Input extends ActionInput, Out>(
	fn: (
		input: Input,
	) =>
		| Effect.Effect<Out, unknown, unknown>
		| Generator<Effect.Effect<unknown, unknown, unknown>, Out, never>,
): (input: Input) => Promise<Out> {
	return async (input) => {
		const ctx: ContextBag = input.ctx;
		// Drop shadowed providers before classifying, so a descendant plain Context
		// stays lazy and is never merged as a Layer.
		const builds = effectiveProviders(ctx)
			.filter(({ factory }) => layerFactories.has(factory))
			.map(({ name }) => readContext<Context.Context<unknown>>(ctx, name));
		// Builds and fn(input) run inside the Effect so a failed sibling build or a
		// synchronous throw still yields a failure Exit for the layers that did build.
		const program = Effect.gen(function* () {
			// allSettled: a failing build must not race a sibling still acquiring.
			const settled = yield* Effect.promise(() => Promise.allSettled(builds));
			const built = settled.flatMap((result) =>
				result.status === "fulfilled" ? [result.value] : [],
			);
			const rejected = settled.find((result) => result.status === "rejected");
			if (rejected) {
				return yield* tryCrust(() => Promise.reject(rejected.reason));
			}
			const returned = fn(input);
			return yield* Effect.provideContext(
				Effect.isEffect(returned) ? returned : Effect.gen(() => returned),
				Context.mergeAll(...built, Context.make(HandlerInput, input)),
			);
		});
		const exit = await Effect.runPromiseExit(program, { signal: input.signal });
		// Set Exits after the run: an interrupted fiber never reaches `built`, but the builds still finish.
		for (const result of await Promise.allSettled(builds)) {
			if (result.status === "fulfilled") {
				actionExits.set(result.value, exit);
			}
		}
		return unwrapExit(exit);
	};
}

/** Context providers Core resolves for this bag: the last same-name provider shadows earlier ones. */
function effectiveProviders(ctx: ContextBag): Array<ContextInstance> {
	const providers = (ctx[contextSources] ?? []).filter(
		(source): source is ContextInstance => "factory" in source,
	);
	return providers.filter(
		(source, i) => providers.findLastIndex(({ name }) => name === source.name) === i,
	);
}

function readContext<T>(ctx: ContextBag, name: string): Promise<T> {
	// SAFETY: callers pass an effective provider's name, and that provider's factory fixes the value type.
	// oxlint-disable-next-line typescript/no-non-null-assertion -- Core's resolver defines a property for every provider in `contextSources`, the only names callers pass; `ContextBag`'s erased keys cannot say so.
	return (ctx as Readonly<Record<string, Promise<T>>>)[name]!;
}

/**
 * Pull a plain Crust Context by factory from inside a {@link handler} program.
 * Lazy like `ctx.<name>`. Its {@link ContextService} requirement makes a `handler()`
 * whose command has no such Context in `ctx` a compile error. At runtime the effective
 * same-name provider must use the same factory (including its `.of()` doubles); a different
 * factory fails with Core's missing-context error as a `CrustDefinitionError`.
 */
export function service<F extends AnyContextFactory>(
	factory: F,
): Effect.Effect<
	FactoryValueOf<F>,
	CrustTaggedError,
	HandlerInput | ContextService<F["contextName"], FactoryValueOf<F>>
> {
	const name = factory.contextName;
	return Effect.flatMap(HandlerInput, (input) =>
		tryCrust((): Promise<FactoryValueOf<F>> => {
			const ctx: ContextBag = input.ctx;
			const provider = effectiveProviders(ctx).find((source) => source.name === name);
			if (provider?.factory === factory && Object.hasOwn(ctx, name)) {
				return readContext<FactoryValueOf<F>>(ctx, name);
			}
			throw new CrustError(
				"DEFINITION",
				`No matching provider for Context "${name}". Add .provide(${name}(...)) using the same factory passed to service(), or its .of() double, to the app or an ancestor command.`,
				{ subject: "context", name, reason: "missing-context" },
			);
		}),
	);
}
