import { defineContext } from "../api/context.ts";
import type { ContextInstance } from "../api/context.ts";
import { defineExtension } from "../api/extension.ts";
import type { ExtensionFactory } from "../api/extension.ts";
import type { AnyCommandDefinition, CommandDefinition } from "../command/crust.ts";
import type { CommandShape, RunInput } from "../command/typed-run.ts";
import type { NoKeys } from "../types.ts";
import type { RunInputPayload } from "../types.ts";

const NEXT_STEPS = "crust:next-steps";

/**
 * The typed `run()` input of the command added from definition `D`. An erased definition
 * (`AnyCommandDefinition`) has no shape to check input against, so it takes none.
 */
type DefinitionInput<D> =
	D extends CommandDefinition<
		string,
		ReadonlyArray<string>,
		infer Shape extends CommandShape,
		infer _Deps
	>
		? RunInput<Shape>
		: undefined;

/** A follow-up step to suggest: a command the application adds, or a command line as text. */
export type NextStep =
	| {
			/** The command's definition; the step names the command the application added from it. */
			readonly command: AnyCommandDefinition;
			/** Arguments and flags in the shape `run()` takes, rendered as argv. */
			readonly input?: RunInputPayload | undefined;
			/** What the step is for; printed above its command line. */
			readonly description?: string | undefined;
	  }
	| {
			/** A command line printed as written, such as `cd my-app` or `pnpm install`. */
			readonly command: string;
			readonly input?: undefined;
			/** What the step is for; printed above its command line. */
			readonly description?: string | undefined;
	  };

/** The `nextSteps` Context value: collects the steps to suggest after this invocation. */
export interface NextSteps {
	/** Suggest the command added from `definition`, with `input` typed from its arguments and flags. */
	add<D extends AnyCommandDefinition>(
		definition: D,
		input?: DefinitionInput<D>,
		description?: string,
	): void;
	/** Suggest a command line printed as written, such as `cd my-app` or `pnpm install`. */
	add(text: string, description?: string): void;
}

export interface NextStepsOptions {
	/**
	 * Recovery steps for a failed invocation, printed before the steps the action added.
	 * Receives the thrown value as-is; match it yourself, e.g. with `instanceof`.
	 */
	readonly onError?: (error: unknown) => ReadonlyArray<NextStep> | undefined;
}

// The postRun hook reads the steps through the Context value without exposing them on it.
const addedSteps = new WeakMap<NextSteps, Array<NextStep>>();

/** The arguments of either `NextSteps.add` overload. */
type AddArguments =
	| [
			definition: AnyCommandDefinition,
			input?: RunInputPayload | undefined,
			description?: string | undefined,
	  ]
	| [text: string, description?: string | undefined];

/** The first argument tells the overloads apart: only the text form starts with a string. */
function isTextStep(args: AddArguments): args is [text: string, description?: string | undefined] {
	return typeof args[0] === "string";
}

const nextStepsContext = /* @__PURE__ */ (() =>
	defineContext("nextSteps").setup(() => {
		const steps: Array<NextStep> = [];
		const next: NextSteps = {
			add: (...args: AddArguments) =>
				void steps.push(
					isTextStep(args)
						? { command: args[0], description: args[1] }
						: { command: args[0], input: args[1], description: args[2] },
				),
		};
		addedSteps.set(next, steps);
		return next;
	}))();

function errorMessage(error: unknown): string {
	return error instanceof Error ? error.message : String(error);
}

/**
 * Provides the `nextSteps` Context and, after an invocation completes or fails,
 * prints a `Next steps:` block to stderr: on failure the `onError` steps first,
 * then the steps the action added. A command declares the Context with
 * `.use(nextSteps)`, awaits `ctx.nextSteps`, and calls
 * `.add(definition, input?, description?)` or `.add(text, description?)` on it.
 * A step whose command the application does not add, or whose input does not match
 * it, is skipped with a note on stderr; printing never changes the invocation's result.
 */
export const nextSteps: ExtensionFactory<
	[options?: NextStepsOptions],
	{ nextSteps: NextSteps },
	readonly [ContextInstance<"nextSteps", NextSteps, NoKeys, NoKeys>],
	NoKeys,
	[],
	never,
	{ nextSteps: NextSteps },
	NoKeys,
	typeof NEXT_STEPS
> = /* @__PURE__ */ (() =>
	defineExtension(NEXT_STEPS).factory((extension, options: NextStepsOptions = {}) =>
		extension
			.use(nextStepsContext)
			.provide(nextStepsContext())
			// A throwing postRun turns a completed invocation into a failure, so every error stays here.
			.postRun(async (context, outcome) => {
				if (outcome.status === "handled") {
					return;
				}
				try {
					const steps: Array<NextStep> = [];
					if (outcome.status === "failed" && options.onError) {
						try {
							steps.push(...(options.onError(outcome.error) ?? []));
						} catch (error) {
							context.stderr(`nextSteps(): onError: ${errorMessage(error)}`);
						}
					}
					steps.push(...(addedSteps.get(await context.ctx.nextSteps) ?? []));
					if (steps.length === 0) {
						return;
					}
					const { renderNextSteps } = await import("./next-steps-render.ts");
					const { notes, advice } = renderNextSteps(
						context.rootCommand,
						steps,
						context.commandPathOf,
					);
					for (const note of notes) {
						context.stderr(`nextSteps(): ${note}`);
					}
					if (advice) {
						context.report(advice);
					}
				} catch (error) {
					try {
						context.stderr(`nextSteps(): ${errorMessage(error)}`);
					} catch {
						// The report itself may fail (e.g. a throwing stderr sink); it must not escape either.
					}
				}
			}),
	))();
