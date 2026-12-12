import { withAmbientTerminalIO } from "@crustjs/utils/terminal";

import type { CaughtError } from "../errors.ts";
import { parseStructured } from "../parsing/structured.ts";
import type { InvocationIO, InvocationOptions, RunInputPayload } from "../types.ts";
import type { CrustCommandContext } from "./crust.ts";
import { dispatch, eventsOf, resolveTypedPath } from "./dispatch.ts";
import type { ActionEventStream, ResolvedInput } from "./dispatch.ts";
import type { MaterializeCommandDefinition } from "./extensions-install.ts";
import { failureExitCode } from "./failure-status.ts";
import { prepareInvocation } from "./invocation.ts";
import { inputStream, outputStream } from "./io.ts";
import type { CommandNode } from "./node.ts";
import type { CommandShape, ShapeRunOutcome } from "./typed-run.ts";

export function bindRunCommand(
	node: CommandNode,
	materialize: MaterializeCommandDefinition,
): CrustCommandContext["runCommand"] {
	return (path, input = {}, options) => runInvocation(node, { path, input }, options, materialize);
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
export async function runInvocation(
	node: CommandNode,
	input: StructuredInvocationInput,
	options: InvocationOptions | undefined,
	materializeCommandDefinition: MaterializeCommandDefinition,
): Promise<ShapeRunOutcome<CommandShape>> {
	const stdout: Array<Buffer> = [];
	const stderr: Array<Buffer> = [];
	const stream: ActionEventStream = { onEvent: options?.onEvent };
	let failed: { error: CaughtError; exitCode: number } | undefined;
	try {
		// Keep the same per-invocation callback snapshot semantics as execute.
		const { signal = new AbortController().signal, stdin: given, ...live } = options ?? {};
		// Captured output is no terminal; input is only what the caller passed, never the process's.
		const resolvedIO: InvocationIO = {
			stdin: inputStream(
				(async function* () {
					if (given !== undefined) {
						yield given;
					}
				})(),
				signal,
			).stdin,
			stdout: outputStream({
				write(chunk) {
					stdout.push(Buffer.from(chunk));
					live.stdout?.(chunk);
				},
			}),
			stderr: outputStream({
				write(chunk) {
					stderr.push(Buffer.from(chunk));
					live.stderr?.(chunk);
				},
			}),
		};
		const outcome = await withAmbientTerminalIO(
			resolvedIO,
			async () => {
				const prepared = prepareInvocation(node, materializeCommandDefinition);
				const resolved = resolveStructuredInput(prepared.rootNode, input.path, input.input);
				return await dispatch(
					{ resolved },
					prepared,
					prepared.createOutput(resolvedIO),
					signal,
					stream,
					options?.provide,
					bindRunCommand(node, materializeCommandDefinition),
					undefined,
					// Recorded before `postRun` runs, as `execute()` does: a hook cannot rewrite the status.
					async (error) => {
						failed = { error, exitCode: failureExitCode(error) };
						return undefined;
					},
				);
			},
			signal,
		);
		return { ...outcome, stdout: capturedText(stdout), stderr: capturedText(stderr) };
	} catch (error) {
		return {
			status: "failed",
			error,
			exitCode: failed && Object.is(error, failed.error) ? failed.exitCode : failureExitCode(error),
			...eventsOf(stream),
			stdout: capturedText(stdout),
			stderr: capturedText(stderr),
		};
	}
}
