import { withAmbientTerminalIO } from "@crustjs/utils/terminal";

import type { Diagnostic } from "../diagnostic.ts";
import { parseStructured } from "../parsing/structured.ts";
import type { InvocationIO, InvocationOptions, RunInputPayload } from "../types.ts";
import type {
	BuilderState,
	ExplicitTypeArgumentsError,
	AppShape,
	StateSink,
} from "./crust-types.ts";
import type { CrustCommandContext } from "./crust.ts";
import { dispatch, resolveTypedPath } from "./dispatch.ts";
import type { ActionEventStream, ResolvedInput } from "./dispatch.ts";
import { failureStatus } from "./failure-status.ts";
import type { FailureStatus } from "./failure-status.ts";
import { applicationOf, prepareInvocation } from "./invocation.ts";
import type { RootBuilder } from "./invocation.ts";
import { ignoreRejection, inputStream, outputStream } from "./io.ts";
import type { CommandNode } from "./node.ts";
import type {
	CheckedRunInput,
	CommandHandle,
	CommandShape,
	CommandShapeAt,
	CompatibleRunInput,
	KnownCommandPath,
	OmittableRunInput,
	RunInput,
	ShapeEvent,
	ShapeRunOutcome,
	RunWithoutInputThis,
} from "./typed-run.ts";

/** The root shape of a builder state, as `run()` and `at()` read it off their receiver. */
type StateAppShape<State extends BuilderState> = AppShape<
	State["args"],
	State["flags"],
	State["tree"],
	State["result"],
	State["facts"],
	State["ctx"],
	State["meta"]
>;

type Runnable<State> = RootBuilder & {
	readonly _state: NoInfer<State>;
	readonly _stateIn: (state: NoInfer<State>) => void;
	readonly _stateSink: (sink: StateSink<State>) => void;
};

/**
 * Programmatically invoke a typed command, quietly capturing its output.
 * Returns completed, handled, or failed after cleanup without presenting errors.
 * Use `execute(app)` as the streaming terminal adapter.
 *
 * @param path - Typed path to the command to invoke (`[]` selects the root)
 * @param input - Structured argument and flag values
 * @param options - Optional `stdout(text)` / `stderr(text)` callbacks (also
 *                  exposed to Command Actions and Extensions), an `onEvent(event)`
 *                  callback for an async generator action's events, and an
 *                  `AbortSignal` that cancels the invocation
 */
// `Path` is only constrained to strings, and the parameter is not intersected with `Path`:
// either would erase the partial literal editors use for completions (see `KnownCommandPath`).
// `run()` and `at()` read the state off `app`, as the builder methods do (see `BuilderState`).
// A builder union must be rejected, not typed by its least restrictive branch: `State` is
// inferred from `_stateSink` alone (see `StateSink`), so a branch fails `_state` or `_stateIn`.
export function run<
	const Path extends ReadonlyArray<string>,
	State extends BuilderState = ExplicitTypeArgumentsError,
>(
	app: RunWithoutInputThis<CommandShapeAt<StateAppShape<State>, Path>, Runnable<State>>,
	path: KnownCommandPath<Path, State["tree"]>,
): Promise<ShapeRunOutcome<CommandShapeAt<StateAppShape<State>, Path>>>;
export function run<
	const Path extends ReadonlyArray<string>,
	State extends BuilderState = ExplicitTypeArgumentsError,
	// Resolving the shape once here keeps contextual typing of a literal `input` from
	// re-walking the whole tree on every pass.
	S extends CommandShapeAt<StateAppShape<State>, Path> = CommandShapeAt<StateAppShape<State>, Path>,
	const Input extends RunInput<S> | OmittableRunInput<S> = RunInput<S>,
>(
	// The reverse check also rejects explicit subtypes that narrow results or add flags.
	app: [CommandShapeAt<StateAppShape<State>, Path>] extends [S] ? Runnable<State> : never,
	path: KnownCommandPath<Path, State["tree"]>,
	input: CheckedRunInput<S, Input>,
	options?: InvocationOptions<ShapeEvent<S>>,
): Promise<ShapeRunOutcome<S>>;
export function run<
	const Path extends ReadonlyArray<string>,
	const Input,
	State extends BuilderState = ExplicitTypeArgumentsError,
>(
	app: Runnable<State>,
	path: KnownCommandPath<Path, State["tree"]>,
	input: Input,
	// Validate after inference: a recursive Input intersection exhausts contextual typing
	// even for a broad string supplied to a simple choice flag. Check the whole
	// input union so a valid branch cannot hide an invalid one.
	...validation: [Input] extends [
		CompatibleRunInput<CommandShapeAt<StateAppShape<State>, NoInfer<Path>>, Input>,
	]
		? readonly [
				options?: InvocationOptions<
					ShapeEvent<CommandShapeAt<StateAppShape<State>, NoInfer<Path>>>
				>,
			]
		: readonly [invalidInput: never]
): Promise<ShapeRunOutcome<CommandShapeAt<StateAppShape<State>, Path>>>;
export async function run(
	app: RootBuilder,
	path: ReadonlyArray<string>,
	...args: ReadonlyArray<unknown>
): Promise<ShapeRunOutcome<CommandShape>> {
	return await runAt(app, path, args);
}

/**
 * Bind a typed command path into a reusable {@link CommandHandle}.
 *
 * Validates the path eagerly against the prepared command tree, so an
 * unknown path throws `COMMAND_NOT_FOUND` here rather than on the first
 * `handle.run()`. The handle is bound to this builder's tree; commands added
 * afterwards belong to the new builder returned by `.add()`.
 *
 * @param path - Typed path to the command to bind (`[]` selects the root)
 * @throws {CrustError} COMMAND_NOT_FOUND when the path does not name a command
 */
export function at<
	const Path extends ReadonlyArray<string>,
	State extends BuilderState = ExplicitTypeArgumentsError,
>(
	app: Runnable<State>,
	path: KnownCommandPath<Path, State["tree"]>,
): CommandHandle<CommandShapeAt<StateAppShape<State>, Path>>;

export function at(app: RootBuilder, path: ReadonlyArray<string>): CommandHandle<CommandShape> {
	const source = applicationOf(app);
	resolveTypedPath(prepareInvocation(source).rootNode, path);
	const boundPath = Object.freeze([...path]);
	return {
		path: boundPath,
		async run(...args: ReadonlyArray<unknown>): Promise<ShapeRunOutcome<CommandShape>> {
			return await runAt(app, boundPath, args);
		},
	};
}

/** Shared runtime body of `run` and `CommandHandle.run`. */
async function runAt(
	app: RootBuilder,
	path: ReadonlyArray<string>,
	args: ReadonlyArray<unknown>,
): Promise<ShapeRunOutcome<CommandShape>> {
	// SAFETY: the public overloads constrain structured input to this runtime value union.
	const input = (args[0] ?? {}) as RunInputPayload;
	// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- `run` and bound `handle.run` forward erased argument lists; their public signatures constrain this slot to options for the selected command's event type.
	const options = args[1] as InvocationOptions | undefined;
	// Programmatic calls capture failures and never change process status.
	return await runInvocation(app, { path, input }, options);
}

/**
 * Run a command of this application by path, as `run(app, path, input, options)` does: a fresh
 * invocation with its own Contexts, Extension hooks, and captured output, which resolves to its
 * outcome and never throws. Untyped, because a command is defined before its application.
 * It is cancelled with this invocation unless `options.signal` is given.
 *
 * @param path - Canonical names below the root, as for `run()` (`[]` selects the root)
 */
export function runCommand(
	context: CrustCommandContext,
	path: ReadonlyArray<string>,
	input: RunInputPayload = {},
	options?: InvocationOptions,
): Promise<ShapeRunOutcome<CommandShape>> {
	return runInvocation(
		context,
		{ path, input },
		{ ...options, signal: options?.signal ?? context.signal },
	);
}

interface StructuredInvocationInput {
	readonly path: ReadonlyArray<string>;
	readonly input: RunInputPayload;
}

function resolveStructuredInput(
	root: CommandNode,
	path: ReadonlyArray<string>,
	input: RunInputPayload,
): ResolvedInput {
	const route = resolveTypedPath(root, path);
	// Copied: hooks read it after awaits, when `run()`'s caller may have changed its array.
	return { argv: [...path], route, parsed: parseStructured(route.command, input, process.env) };
}

/** `run()`'s captured text: every chunk as UTF-8, exactly as written. */
function capturedText(chunks: ReadonlyArray<Buffer>): string {
	return Buffer.concat(chunks).toString("utf8");
}

/** Quiet programmatic boundary: capture output and the failure escaping the complete lifecycle. */
async function runInvocation(
	owner: RootBuilder | CrustCommandContext,
	input: StructuredInvocationInput,
	options: InvocationOptions | undefined,
): Promise<ShapeRunOutcome<CommandShape>> {
	const stdout: Array<Buffer> = [];
	const stderr: Array<Buffer> = [];
	const diagnostics: Array<Diagnostic> = [];
	let events: Array<unknown> | undefined;
	const stream: ActionEventStream = {
		onEvent: options?.onEvent,
		capture() {
			events = [];
			return events;
		},
	};
	const captured = () => ({
		...(events && { events: Object.freeze(events) }),
		stdout: capturedText(stdout),
		stderr: capturedText(stderr),
		// A callback can outlive the invocation. Freeze the outcome, not its writer's buffer.
		diagnostics: Object.freeze([...diagnostics]),
	});
	let failed: FailureStatus | undefined;
	try {
		const app = applicationOf(owner);
		// Keep the same per-invocation callback snapshot semantics as execute.
		const { signal = new AbortController().signal, stdin: given, ...live } = options ?? {};
		// Captured output is no terminal; input is only what the caller passed, never the process's.
		const resolvedIO: Omit<InvocationIO, "report"> = {
			stdin: inputStream(
				(async function* () {
					if (given !== undefined) {
						yield given;
					}
				})(),
				signal,
			).stdin,
			stdout: outputStream(
				{ write: (chunk) => void stdout.push(Buffer.from(chunk)) },
				undefined,
				(chunk) => ignoreRejection(live.stdout?.(chunk)),
			),
			stderr: outputStream(
				{ write: (chunk) => void stderr.push(Buffer.from(chunk)) },
				undefined,
				(chunk) => ignoreRejection(live.stderr?.(chunk)),
			),
		};
		const outcome = await withAmbientTerminalIO(
			{ stdout: resolvedIO.stdout, stderr: resolvedIO.stderr, interactive: false },
			async () => {
				const prepared = prepareInvocation(app);
				const resolved = resolveStructuredInput(prepared.rootNode, input.path, input.input);
				return await dispatch(
					{ resolved },
					prepared,
					prepared.createOutput(resolvedIO, diagnostics),
					signal,
					stream,
					options?.provide,
					app,
					undefined,
					// Recorded before `postRun` runs, as `execute()` does: a hook cannot rewrite the status.
					async (error) => {
						failed = failureStatus(error);
						return undefined;
					},
				);
			},
			signal,
		);
		return { ...outcome, ...captured() };
	} catch (error) {
		return {
			status: "failed",
			error,
			exitCode: failureStatus(error, failed).exitCode,
			...captured(),
		};
	}
}
