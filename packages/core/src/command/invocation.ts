import { isSignalIgnored } from "@crustjs/utils/signals";
import {
	readInput,
	withAmbientTerminalIO,
	withProcessTerminalSignal,
	writeProcessOutput,
} from "@crustjs/utils/terminal";

import { contextRuntimeIn, definingOf, emptyContextBag } from "../api/context-keys.ts";
import type { AnyContextInstance, ContextMap } from "../api/context.ts";
import type {
	BindTextInput,
	ExtensionData,
	ExtensionDefaults,
	ExtensionFlagsDef,
	ExtensionHandler,
	ExtensionHooks,
	ExtensionSetupContext,
	ExtensionContext,
	InvocationOutcome,
	OwnedKeyRegistration,
	OwnedKeyValidator,
	ParsedCommandArgv,
	Renderer,
} from "../api/extension.ts";
import { CrustError } from "../errors.ts";
import type { CaughtError } from "../errors.ts";
import {
	bindStructuredInput,
	convertStructuredInput,
	mergeConvertedInput,
	parseArgs,
	parseStructured,
	sourceRecord,
	validateParsed,
} from "../parsing/parser.ts";
import type { ArgvParseResult } from "../parsing/parser.ts";
import { applyOutputSchema, applySchemas, validateBoundSchemas } from "../parsing/schema.ts";
import { flagEntries, rememberFlagEntries } from "../parsing/spellings.ts";
import type {
	ArgDef,
	Awaitable,
	CommandMeta,
	ExecuteOptions,
	FlagDef,
	InputStream,
	InvocationIO,
	InvocationOptions,
	OutputSink,
	OutputStream,
	RunInputPayload,
} from "../types.ts";
import { createContextResolver } from "./context-resolver.ts";
import type { AnyCommandDefinition, CrustCommandContext } from "./crust.ts";
import { applyExtensionSections } from "./extensions-install.ts";
import type { ExtensionProvider, MaterializeCommandDefinition } from "./extensions-install.ts";
import {
	addedChildrenOf,
	checkReusedFlagShapes,
	childEntriesOf,
	cloneFlagRegistry,
	commandDefinitionInternal,
	commandPathOf,
	lazyChildRecord,
	registerFlag,
} from "./node.ts";
import type {
	AddedChild,
	ChildEntry,
	CommandNode,
	ExtensionRegistration,
	FlagShapes,
} from "./node.ts";
import { commandNotFound, missingCommand, resolveCommand, snapshotPaths } from "./router.ts";
import type { CommandRoute } from "./router.ts";
import {
	CORE_ARG_KEYS,
	CORE_COMMAND_KEYS,
	CORE_FLAG_KEYS,
	createSnapshotProjector,
	extraEntries,
} from "./snapshot.ts";
import type { CommandSnapshot } from "./snapshot.ts";
import type { CommandShape, ShapeRunOutcome } from "./typed-run.ts";

/**
 * False when one `fstat` proves `fd` is no terminal: `node:tty` loads `node:net` (Bun 1.4: about
 * 38 M instructions, Node 24: 11 M), which a pipe, a file or Linux's `/dev/null` (major 1) never
 * needs. Anything else, a failed `fstat` included, is left for `isatty` to answer.
 */
function mayBeTerminal(fd: 1 | 2): boolean {
	if (process.platform === "win32") {
		return true;
	}
	try {
		const stats = process.getBuiltinModule("node:fs").fstatSync(fd);
		// Linux encodes major 1 with a minor below 256 as 0x100–0x1ff: /dev/null, /dev/zero, /dev/full.
		return (
			stats.isCharacterDevice() &&
			!(process.platform === "linux" && Math.floor(stats.rdev / 256) === 1)
		);
	} catch {
		return true;
	}
}

const processOutputs: Array<OutputSink | undefined> = [];

/**
 * The process's stdout or stderr, made once: it holds no invocation state. Only a terminal has a
 * width, and reading it needs the stream.
 */
function processOutput(fd: 1 | 2): OutputSink {
	const isTTY = () => mayBeTerminal(fd) && process.getBuiltinModule("node:tty").isatty(fd);
	// Frozen, like the prototype below: both outlive the invocation that reaches them.
	return (processOutputs[fd] ??= Object.freeze<OutputSink>({
		write: (chunk) => writeProcessOutput(fd, chunk),
		get isTTY() {
			return isTTY();
		},
		get columns() {
			return isTTY() ? (fd === 1 ? process.stdout : process.stderr).columns : undefined;
		},
	}));
}

const streamState = Symbol("state");

/** What one OutputStream writes to. */
interface StreamState {
	readonly sink: OutputSink;
	readonly write: (chunk: string | Uint8Array) => void;
}

/**
 * Every OutputStream's `write`, `isTTY` and `columns`, read-only as before: an invocation makes
 * four streams, and defining the three on each fresh callable cost more than the rest of its setup.
 */
const outputStreamPrototype = {};
Object.setPrototypeOf(outputStreamPrototype, Function.prototype);
Object.defineProperties(outputStreamPrototype, {
	write: {
		get(this: { readonly [streamState]: StreamState }) {
			return this[streamState].write;
		},
	},
	isTTY: {
		get(this: { readonly [streamState]: StreamState }) {
			return this[streamState].sink.isTTY === true;
		},
	},
	columns: {
		get(this: { readonly [streamState]: StreamState }) {
			return this[streamState].sink.columns;
		},
	},
});
Object.freeze(outputStreamPrototype);

function outputStream(
	sink: OutputSink,
	write: (chunk: string | Uint8Array) => void = (chunk) => sink.write(chunk),
): OutputStream {
	const state: StreamState = { sink, write };
	const stream = (text: string) => write(`${text}\n`);
	Object.setPrototypeOf(stream, outputStreamPrototype);
	// Not enumerable, so a stream still has no own keys and spreads to nothing.
	// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the prototype supplies `write`, `isTTY` and `columns`, which TypeScript cannot see `Object.setPrototypeOf` add.
	return Object.defineProperty(stream, streamState, { value: state }) as OutputStream;
}

type InputSource = NonNullable<NonNullable<ExecuteOptions["io"]>["stdin"]>;

/** One invocation's stdin, and how to release the source it reads. */
interface InvocationStdin {
	readonly stdin: InputStream;
	close(): Promise<void>;
}

/**
 * The process's stdin when `input` is omitted. Each read continues where the last one stopped.
 * `close` ends an injected iterable the reads left unfinished, as leaving a `for await` loop
 * does: a generator runs its `finally`, and a Web stream is unlocked.
 */
function inputStream(input: InputSource | undefined, signal: AbortSignal): InvocationStdin {
	let iterator: AsyncIterator<string | Uint8Array> | undefined;
	let pulling = false;
	/** No pull is waiting on the source. */
	let idle = true;
	// One item per chunk a read asks for, copied before the next pull: a wrapping stream reads
	// ahead, so a failing or buffer-reusing source would act before the action asked.
	async function* pull(source: InputSource): AsyncGenerator<Uint8Array, void, undefined> {
		signal.throwIfAborted();
		if (pulling) {
			throw new Error("stdin is in use by another reader");
		}
		pulling = true;
		// The rejecter of the pull in flight: racing every pull against one promise that lives for
		// the whole read keeps each settled pull, and under Bun its chunk, until the read ends.
		let stop: ((reason: unknown) => void) | undefined;
		const onAbort = () => stop?.(signal.reason);
		signal.addEventListener("abort", onAbort);
		try {
			const reader = (iterator ??= source[Symbol.asyncIterator]());
			for (;;) {
				const next = await new Promise<IteratorResult<string | Uint8Array>>((resolve, reject) => {
					stop = reject;
					idle = false;
					reader.next().then(resolve, reject);
				});
				idle = true;
				if (next.done) {
					return;
				}
				yield Buffer.from(next.value);
				signal.throwIfAborted();
			}
		} finally {
			signal.removeEventListener("abort", onAbort);
			pulling = false;
		}
	}
	// A Node.js readable is read as it is, so the "in use" check sees its other consumers.
	const stream = () =>
		input &&
		// oxlint-disable-next-line @nkzw/no-instanceof -- `node:stream` has no brand check for `Readable`: `isReadable` reports a stream's state, and a duck-typed test would also accept the async iterables read through `pull`.
		!(input instanceof process.getBuiltinModule("node:stream").Readable)
			? pull(input)
			: readInput(input ?? process.stdin, signal);
	return {
		stdin: {
			get isTTY() {
				return input ? input.isTTY === true : process.getBuiltinModule("node:tty").isatty(0);
			},
			stream,
			async text() {
				const chunks: Array<Uint8Array> = [];
				for await (const chunk of stream()) {
					chunks.push(chunk);
				}
				return Buffer.concat(chunks).toString("utf8");
			},
		},
		async close() {
			// Nothing was read through `pull`: no source iterator to return.
			if (iterator === undefined) {
				return;
			}
			// shortcut: a throwing `return()` is swallowed, as the source is the caller's; report it
			// through the cleanup-failure path if a host needs to see it.
			const closing = (async () => iterator?.return?.())().catch(() => {});
			// Behind a pull that cancellation abandoned, `return()` settles only when that pull does.
			if (!idle || signal.aborted) {
				return;
			}
			// A source may hold `return()` open (a `tee()` branch waits for its sibling): an abort ends the wait.
			await new Promise<void>((resolve) => {
				// Removed either way: a listener left on a caller's long-lived signal keeps this invocation alive.
				const settle = () => {
					signal.removeEventListener("abort", settle);
					resolve();
				};
				signal.addEventListener("abort", settle);
				void closing.then(settle);
			});
		},
	};
}

/** A flag handler with the Extension that registered it. */
interface BoundHandler extends ExtensionHandler<ExtensionFlagsDef, ContextMap> {
	readonly by: string;
	/** A `recursive: false` flag; a child may own an unrelated flag with the same name. */
	readonly rootOnly: boolean;
	/** Only a boolean can be negated; `false` or `[]` is a supplied value of any other type. */
	readonly boolean: boolean;
}

/** One cloned, extension-applied, frozen command tree; children are prepared on first access. */
interface PreparedInvocation {
	rootNode: CommandNode;
	extensions: ReadonlyArray<ExtensionData>;
	/** Handlers by flag name; Extension flags never collide, so each flag has at most one. */
	handlers: ReadonlyMap<string, BoundHandler>;
	noAction?: {
		readonly by: string;
		readonly run: ExtensionHandler<ExtensionFlagsDef, ContextMap>["run"];
	};
	renderer?: {
		readonly by: string;
		readonly select: NonNullable<ExtensionHooks<ExtensionFlagsDef, ContextMap>["renderer"]>;
	};
	/** Run a command of the same application as `app.run()` does: the action's `runCommand`. */
	runCommand: CrustCommandContext["runCommand"];
}

/**
 * Routes the Command Action's and Contexts' output through the invocation's Renderer.
 * Writes made before it is chosen, such as by a Context a setup pulled, wait in order.
 */
interface InvocationOutput {
	/** The invocation's IO, which Extensions write to directly. */
	readonly io: InvocationIO;
	/** What the Command Action and Contexts write through. */
	readonly routed: InvocationIO;
	/** `undefined` until {@link InvocationOutput.choose} runs. */
	readonly renderer: Renderer | undefined;
	/** Choose the renderer (`undefined` keeps the default) and flush waiting writes through it. */
	choose(renderer: Renderer | undefined): void;
}

function createInvocationOutput(io: InvocationIO): InvocationOutput {
	let waiting: Array<readonly [kind: "text" | "diag", chunk: string | Uint8Array]> = [];
	const write = (kind: "text" | "diag", chunk: string | Uint8Array) => {
		if (output.renderer) {
			output.renderer[kind](chunk);
		} else {
			waiting.push([kind, typeof chunk === "string" ? chunk : Buffer.from(chunk)]);
		}
	};
	// A plain field, not a getter: an accessor in an object literal costs more to create than the rest of it.
	const output: InvocationOutput & { renderer: Renderer | undefined } = {
		io,
		routed: {
			stdin: io.stdin,
			stdout: outputStream(io.stdout, (chunk) => write("text", chunk)),
			stderr: outputStream(io.stderr, (chunk) => write("diag", chunk)),
		},
		renderer: undefined,
		choose(selected) {
			const chosen = selected ?? { text: io.stdout.write, diag: io.stderr.write };
			output.renderer = chosen;
			const flushed = waiting;
			waiting = [];
			for (const [kind, chunk] of flushed) {
				chosen[kind](chunk);
			}
		},
	};
	return output;
}

/**
 * Snapshot subprocess protocol used by first-party build tooling.
 *
 * When set to a non-empty file path, `.execute()` prepares the command tree,
 * validates its documentation sections, optionally runs Extension build hooks when the
 * build output directory is set, writes its final JSON snapshot and Build Report, and exits
 * without dispatching a Command Action. In-process callers use `Crust.snapshot()`.
 *
 * Only source entries run by `crust build` honor it: finished Bun/Node bundles carry
 * `process.env.CRUST_INTERNAL_BUILD === "1"` as a literal and compile the protocol out.
 */
export const SNAPSHOT_PATH_ENV = "CRUST_INTERNAL_SNAPSHOT_PATH";

/** A signal this soon after the first is the same one relayed by a parent process or a group kill. */
const RELAYED_SIGNAL_WINDOW_MS = 50;
const EXIT_CODE_CANCELLED = 130;
/** 128 + SIGPIPE: what a process killed by the signal reports. Node and Bun ignore SIGPIPE, so none dies by it. */
const EXIT_CODE_STDOUT_CLOSED = 141;
/** Signals `execute()` turns into cancellation: the abort message and the 128+n exit code. */
const CANCELLING_SIGNAL_NAMES = ["SIGINT", "SIGTERM"] as const;
type CancellingSignal = (typeof CANCELLING_SIGNAL_NAMES)[number];
const CANCELLING_SIGNALS: Readonly<
	Record<CancellingSignal, { readonly message: string; readonly exitCode: number }>
> = {
	SIGINT: { message: "Interrupted by SIGINT.", exitCode: EXIT_CODE_CANCELLED },
	SIGTERM: { message: "Terminated by SIGTERM.", exitCode: 143 },
};

/** The signal the latest signal-cancelled `execute()` re-raises once the event loop drains. */
let pendingSignalExit: { name: CancellingSignal; exitCode: number } | undefined;

// `beforeExit` fires only when the event loop drains, never after `process.exit()`, so the
// caller's code after `execute()` runs first, and an explicit exit or a changed
// `process.exitCode` keeps the caller's choice.
function exitBySignal(): void {
	const pending = pendingSignalExit;
	pendingSignalExit = undefined;
	if (
		pending &&
		process.exitCode === pending.exitCode &&
		process.listenerCount(pending.name) === 0
	) {
		process.kill(process.pid, pending.name);
	}
}

function isAbortError(error: CaughtError): error is Error {
	if (!(error instanceof Error)) {
		return false;
	}
	return error.name === "AbortError";
}

/** The cancellation the process stdout writer throws once its reader is gone (`cli | head`). */
function stdoutClosed(error: CaughtError): Error | undefined {
	try {
		// The action's own `await using` may have failed while unwinding it: the cancellation is the suppressed side.
		const seen = new Set<object>();
		let current = error;
		while (isSuppressedError(current) && !seen.has(current)) {
			seen.add(current);
			current = current.suppressed;
		}
		if (isAbortError(current) && current.cause === "SIGPIPE") {
			return current;
		}
	} catch {
		// A throwing getter on an arbitrary thrown value makes it an ordinary failure.
	}
	return undefined;
}

/**
 * Structural: down-level bundles can implement `await using` with a plain `Error`
 * carrying `error`/`suppressed`, so `instanceof SuppressedError` cannot be used.
 */
function isSuppressedError(error: CaughtError): error is { error: unknown; suppressed: unknown } {
	return (
		isObjectLike(error) &&
		"error" in error &&
		"suppressed" in error &&
		// Callers guard the getter with try.
		"name" in error &&
		error.name === "SuppressedError"
	);
}

/**
 * A failure is cancellation when it is an `AbortError`, or a `SuppressedError` whose
 * `suppressed` side is cancellation: cleanup that failed while unwinding it. Returns
 * those cleanup failures (outermost first), or `undefined` when it is not cancellation.
 */
function cancellationCleanupFailures(error: CaughtError): Array<CaughtError> | undefined {
	const failures: Array<CaughtError> = [];
	const seen = new Set<object>();
	try {
		let current = error;
		while (!isAbortError(current)) {
			if (!isSuppressedError(current) || seen.has(current)) {
				return undefined;
			}
			seen.add(current);
			failures.push(current.error);
			current = current.suppressed;
		}
	} catch {
		// A throwing getter on an arbitrary thrown value makes it an ordinary failure.
		return undefined;
	}
	return failures;
}

function isObjectLike(value: CaughtError): value is object {
	return typeof value === "object" && value !== null;
}

/** Errors in how the CLI was called rather than in the work: exit 2, as `rg`, `grep`, and argparse do. */
const USAGE_ERROR_CODES: ReadonlySet<string> = new Set([
	"PARSE",
	"VALIDATION",
	"COMMAND_NOT_FOUND",
]);

/**
 * The exit code of a failed invocation: `cancelledExitCode` for cancellation, the thrown
 * value's own non-zero integer `exitCode` (e.g. a child process error), `2` for a usage error, else `1`.
 */
function failureExitCode(error: CaughtError, cancelledExitCode = EXIT_CODE_CANCELLED): number {
	if (cancellationCleanupFailures(error) !== undefined) {
		return cancelledExitCode;
	}
	try {
		// SAFETY: structural probe of an arbitrary thrown value; a throwing getter falls through to 1.
		const code = isObjectLike(error) ? (error as { exitCode?: unknown }).exitCode : undefined;
		// A failure never exits 0 (a shell keeps only the low byte, so 256 reads as 0), and
		// `process.exitCode` rejects anything but a safe integer.
		if (typeof code === "number" && Number.isSafeInteger(code) && code % 256 !== 0) {
			return code;
		}
		if (error instanceof CrustError && USAGE_ERROR_CODES.has(error.code)) {
			return 2;
		}
	} catch {
		// Not readable: the failure keeps the generic code.
	}
	return 1;
}

/**
 * The underlying failures of one caught value: `SuppressedError` chains and
 * `AggregateError`s contribute their members, not their own boilerplate message,
 * so a disposal failure never renders as a bare `Error: `. A member that cannot be
 * read, and the cut-off when there are too many, become marker `Error`s.
 */
function failureMembers(error: CaughtError): Array<CaughtError> {
	const members: Array<CaughtError> = [];
	// Arbitrary thrown values: every read below may hit a throwing getter or Proxy
	// trap, and members may reference their container, so each node is visited
	// inside its own try with an identity guard. A shared node budget bounds both
	// depth and width without cutting off ordinary linear disposal chains. Reads
	// count too, so unreadable members cannot bypass the budget.
	const seen = new Set<object>();
	let remaining = 256;
	let truncated = false;
	const visitMember = (read: () => CaughtError): void => {
		if (truncated) {
			return;
		}
		if (remaining === 0) {
			truncated = true;
			members.push(new Error("[additional failures omitted]"));
			return;
		}
		remaining--;
		let member: CaughtError;
		try {
			member = read();
		} catch {
			members.push(new Error("[unreadable failure]"));
			return;
		}
		visit(member);
	};
	const visit = (value: CaughtError): void => {
		try {
			if (isObjectLike(value)) {
				if (seen.has(value)) {
					return;
				}
				seen.add(value);
			}
			const before = members.length;
			if (isSuppressedError(value)) {
				visitMember(() => value.error);
				visitMember(() => value.suppressed);
				if (members.length > before) {
					return;
				}
			} else if (value instanceof AggregateError) {
				// Only a genuine AggregateError expands: an ordinary error that happens to
				// carry an `errors` array keeps its own message. The property is writable,
				// so a hostile value may have replaced the array.
				const errors: unknown = value.errors;
				if (Array.isArray(errors)) {
					for (let index = 0; index < errors.length; index++) {
						visitMember(() => errors[index]);
						if (truncated) {
							break;
						}
					}
					if (members.length > before) {
						return;
					}
				}
			}
			// Empty containers stand for themselves rather than rendering nothing.
			members.push(value);
		} catch {
			members.push(new Error("[unreadable failure]"));
		}
	};
	visitMember(() => error);
	return members;
}

/** The text Core renders for one underlying failure. */
function failureMessage(failure: CaughtError): string {
	try {
		// Coerce inside the try: a message object's toString may throw.
		return String((failure instanceof Error && failure.message) || failure);
	} catch {
		return "[unreadable failure]";
	}
}

/** One `label: message` line per underlying failure (see {@link failureMembers}). */
function describeFailure(error: CaughtError, label = "Error"): string {
	return failureMembers(error)
		.map((failure) => `${label}: ${failureMessage(failure)}`)
		.join("\n");
}

function freezeNode(node: CommandNode): void {
	Object.freeze(node);
	Object.freeze(node.localFlags);
	Object.freeze(node.ownedFlags);
	Object.freeze(node.effectiveFlags);
	rememberFlagEntries(node.effectiveFlags);
	// Section objects are already frozen during normalization.
	if (node.meta.sections) {
		Object.freeze(node.meta.sections);
	}
	Object.freeze(node.meta);
	Object.freeze(node.contexts);
	Object.freeze(node.extensions);
	Object.freeze(node.args);
}

const preparedInvocations = new WeakMap<CommandNode, PreparedInvocation>();

/**
 * Root children materialized against Extension providers, by the builder's final
 * Extension registrations (each with its position), then `.add()` cell. Apps
 * derived from one builder that keep the list, such as `app.flags(...)` after
 * `.extend()`, run each recipe once.
 */
const providedChildren = new WeakMap<
	ReadonlyArray<ExtensionRegistration>,
	WeakMap<AddedChild, CommandNode>
>();

function checkExtensionCommandNames(
	entries: ReadonlyMap<string, ChildEntry>,
	extensions: ReadonlyArray<ExtensionData>,
): void {
	const spellings = new Set<string>();
	for (const { meta } of entries.values()) {
		spellings.add(meta.name);
		for (const alias of meta.aliases ?? []) {
			spellings.add(alias);
		}
	}
	for (const extension of extensions) {
		for (const definition of extension.commands) {
			const own = [definition.name, ...(definition[commandDefinitionInternal].meta.aliases ?? [])];
			if (own.some((spelling) => spellings.has(spelling))) {
				throw new CrustError(
					"DEFINITION",
					`Extension "${extension.id}" command "${definition.name}" collides with an existing command`,
					{ subject: "command", name: definition.name, reason: "command-collision" },
				);
			}
			for (const spelling of own) {
				spellings.add(spelling);
			}
		}
	}
}

interface OwnedSurfaceEntry<Def> {
	readonly owners: Array<{ readonly extensionId: string; shared: boolean }>;
	readonly validators: Array<OwnedKeyValidator<Def>>;
}

interface OwnedKeyRegistry {
	readonly commands: ReadonlyMap<string, OwnedSurfaceEntry<CommandMeta>>;
	readonly args: ReadonlyMap<string, OwnedSurfaceEntry<ArgDef>>;
	readonly flags: ReadonlyMap<string, OwnedSurfaceEntry<FlagDef>>;
}

function collectSurface<Def>(
	extensions: ReadonlyArray<ExtensionData>,
	surface: "command" | "argument" | "flag",
	entriesOf: (extension: ExtensionData) => ReadonlyArray<OwnedKeyRegistration<Def>>,
): ReadonlyMap<string, OwnedSurfaceEntry<Def>> {
	const map = new Map<string, OwnedSurfaceEntry<Def>>();
	for (const extension of extensions) {
		for (const registration of entriesOf(extension)) {
			const existing = map.get(registration.key);
			if (!existing) {
				map.set(registration.key, {
					owners: [{ extensionId: extension.id, shared: registration.shared }],
					validators: registration.validate ? [registration.validate] : [],
				});
				continue;
			}
			const other = existing.owners.find((owner) => owner.extensionId !== extension.id);
			if (other && !(other.shared && registration.shared)) {
				throw new CrustError(
					"DEFINITION",
					`Extensions "${other.extensionId}" and "${extension.id}" both own ${surface} key "${registration.key}"`,
					{ subject: "extension", name: extension.id, reason: "duplicate-owner" },
				);
			}
			const own = existing.owners.find((owner) => owner.extensionId === extension.id);
			if (own) {
				// One exclusive claim makes the Extension's ownership exclusive, in either order.
				own.shared &&= registration.shared;
			} else {
				existing.owners.push({ extensionId: extension.id, shared: registration.shared });
			}
			if (registration.validate) {
				existing.validators.push(registration.validate);
			}
		}
	}
	return map;
}

function collectOwnedKeys(extensions: ReadonlyArray<ExtensionData>): OwnedKeyRegistry {
	return {
		commands: collectSurface(extensions, "command", (ext) => ext.owns.commands),
		args: collectSurface(extensions, "argument", (ext) => ext.owns.args),
		flags: collectSurface(extensions, "flag", (ext) => ext.owns.flags),
	};
}

/**
 * Reject a definition key Core does not read that no installed Extension owns on that surface,
 * and run any Extension-registered validator for owned keys present on the definition.
 */
function checkOwnedKeys(node: CommandNode, path: string, owned: OwnedKeyRegistry): void {
	const check = <Def extends ArgDef | FlagDef | CommandMeta>(
		definition: Def,
		core: ReadonlySet<string>,
		surface: ReadonlyMap<string, OwnedSurfaceEntry<Def>>,
		subject: "command" | "argument" | "flag",
		name: string,
		label: string,
		exclusiveGroup?: string,
	) => {
		for (const [key, value] of extraEntries(definition, core)) {
			if (value === undefined) {
				continue;
			}
			const entry = surface.get(key);
			if (!entry) {
				throw new CrustError(
					"DEFINITION",
					`${label} sets "${key}", which no installed Extension owns`,
					{ subject, name, reason: "unowned-key" },
				);
			}
			for (const validate of entry.validators) {
				validate({
					definition,
					key,
					name,
					commandPath: path,
					...(exclusiveGroup !== undefined && { exclusiveGroup }),
				});
			}
		}
	};
	check(
		node.meta,
		CORE_COMMAND_KEYS,
		owned.commands,
		"command",
		node.meta.name,
		`Command "${path}"`,
	);
	for (const def of node.args) {
		check(
			def,
			CORE_ARG_KEYS,
			owned.args,
			"argument",
			def.name,
			`Argument "<${def.name}>" of command "${path}"`,
		);
	}
	for (const [name, def] of Object.entries(node.effectiveFlags)) {
		check(def, CORE_FLAG_KEYS, owned.flags, "flag", name, `Flag "--${name}" of command "${path}"`);
		if (def.type === "exclusive") {
			for (const [member, memberDef] of Object.entries(def.flags)) {
				check(
					memberDef,
					CORE_FLAG_KEYS,
					owned.flags,
					"flag",
					member,
					`Flag "--${member}" of command "${path}"`,
					name,
				);
			}
		}
	}
}

/**
 * Clone the builder tree and apply the final Extension list: providers, commands,
 * and flags reach every command alike, whenever it was added. Nodes are built on
 * first access (see `lazyChildRecord`): an invocation prepares only the path it
 * routes through, while whole-tree readers (snapshots, docs) still build every
 * node. Each node gets its Context sections and is frozen as it is built.
 */
export function buildExtensionTree(
	node: CommandNode,
	materializeCommandDefinition: MaterializeCommandDefinition,
): PreparedInvocation {
	const extensions = Object.freeze(node.extensions.map(({ extension }) => extension));
	// By name, not `.extend()` order, so help lists Extension flags the same for every order.
	const extensionFlags = extensions.flatMap((extension) =>
		Object.entries(extension.flags).map(([name, { recursive = true, ...def }]) => ({
			name,
			def,
			recursive,
			by: extension.id,
		})),
	);
	extensionFlags.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
	const flagOwners = (isRoot: boolean): ReadonlyMap<string, string> =>
		new Map(
			extensionFlags
				.filter(({ recursive }) => isRoot || recursive)
				.map(({ name, by }) => [name, by] as const),
		);
	const rootFlagOwners = flagOwners(true);
	const childFlagOwners = flagOwners(false);
	const handlers = new Map<string, BoundHandler>();
	let noAction: PreparedInvocation["noAction"];
	let renderer: PreparedInvocation["renderer"];
	for (const extension of extensions) {
		for (const [flag, handler] of Object.entries(extension.handlers)) {
			const def = extension.flags[flag];
			handlers.set(flag, {
				...handler,
				by: extension.id,
				rootOnly: def?.recursive === false,
				boolean: def?.type === "boolean",
			});
		}
		if (extension.hooks.renderer) {
			// Two renderers could only be ranked by `.extend()` order.
			if (process.env.CRUST_INTERNAL_BUILD !== "1" && renderer) {
				throw new CrustError(
					"DEFINITION",
					`Extensions "${renderer.by}" and "${extension.id}" both set renderer; an application can have one`,
					{ subject: "extension", name: extension.id, reason: "duplicate-renderer" },
				);
			}
			renderer = { by: extension.id, select: extension.hooks.renderer };
		}
		if (!extension.hooks.noAction) {
			continue;
		}
		// Two fallbacks could only be ranked by `.extend()` order.
		if (process.env.CRUST_INTERNAL_BUILD !== "1" && noAction) {
			throw new CrustError(
				"DEFINITION",
				`Extensions "${noAction.by}" and "${extension.id}" both set noAction; an application can have one`,
				{ subject: "extension", name: extension.id, reason: "duplicate-no-action" },
			);
		}
		noAction = { by: extension.id, run: extension.hooks.noAction };
	}
	const providers: Array<ExtensionProvider> = node.extensions.flatMap(({ extension, position }) =>
		extension.provide.map((instance) => ({ instance, position, extension: extension.id })),
	);
	const hookContexts = extensions.flatMap((extension) => extension.use);
	// The definitions of one `.add()` call share its parent.
	const installed = new Map<CommandNode, CommandNode>();
	const providerRuntime = contextRuntimeIn(providers.map(({ instance }) => instance));
	const withProviders = (parent: CommandNode): CommandNode => {
		if (!providerRuntime) {
			return parent;
		}
		let seeded = installed.get(parent);
		if (!seeded) {
			installed.set(
				parent,
				(seeded = providerRuntime.installExtensionProviders(parent, providers)),
			);
		}
		return seeded;
	};
	// A root child's recipe runs against its `.add()`-time parent plus the providers;
	// descendants inherit them from it.
	const rootChild = (cell: AddedChild): CommandNode => {
		// Without providers, the builder's own once-per-`.add()` materialization applies.
		if (providers.length === 0) {
			return cell.resolve();
		}
		let built = providedChildren.get(node.extensions);
		if (!built) {
			providedChildren.set(node.extensions, (built = new WeakMap()));
		}
		let child = built.get(cell);
		if (!child) {
			child = materializeCommandDefinition(cell.definition, withProviders(cell.parent));
			built.set(cell, child);
		}
		return child;
	};

	const ownedKeys =
		process.env.CRUST_INTERNAL_BUILD !== "1" ? collectOwnedKeys(extensions) : undefined;
	const prepare = (
		source: CommandNode,
		path: string,
		isRoot: boolean,
		contributor?: string,
		ancestorFlagShapes?: FlagShapes,
	): CommandNode => {
		// Extension providers are application-wide, so an extended Extension's Contexts reach every command.
		for (const id of source.usedExtensions) {
			if (!extensions.some((extension) => extension.id === id)) {
				throw new CrustError(
					"DEFINITION",
					`Command "${path}" uses Extension "${id}", which the application does not extend`,
					{ subject: "extension", name: id, reason: "missing-extension" },
				);
			}
		}
		const entries = new Map<string, ChildEntry>(
			isRoot
				? addedChildrenOf(source).map((cell) => [
						cell.name,
						{
							name: cell.name,
							meta: cell.meta,
							resolve: () => rootChild(cell),
							definition: cell.definition,
						},
					])
				: childEntriesOf(source).map((entry) => [entry.name, entry]),
		);
		const contributedBy = new Map<string, string>();
		if (isRoot) {
			// A collision would silently replace or shadow a command. Recipes stay unevaluated.
			if (process.env.CRUST_INTERNAL_BUILD !== "1") {
				checkExtensionCommandNames(entries, extensions);
			}
			for (const extension of extensions) {
				for (const definition of extension.commands) {
					const meta = { name: definition.name, ...definition[commandDefinitionInternal].meta };
					contributedBy.set(definition.name, extension.id);
					let child: CommandNode | undefined;
					entries.set(definition.name, {
						name: definition.name,
						meta,
						resolve: () =>
							(child ??= materializeCommandDefinition(definition, source, extension.id)),
						definition,
					});
				}
			}
		}
		// Set by the definition check once this node's flags are final; children build later.
		let flagShapes: FlagShapes | undefined;
		const prepared: CommandNode = {
			...source,
			meta: { ...source.meta },
			...cloneFlagRegistry(source),
			args: [...source.args],
			subCommands: lazyChildRecord(entries.values(), (entry) =>
				prepare(
					entry.resolve(),
					`${path} ${entry.name}`,
					false,
					contributor ?? contributedBy.get(entry.name),
					flagShapes,
				),
			),
			addedChildren: undefined,
			contexts: source.contexts.map((context) => ({ ...context })),
			providedContexts: [...source.providedContexts],
			demands: [...source.demands],
			extensions: [...source.extensions],
			extensionFlags: isRoot ? rootFlagOwners : childFlagOwners,
			rootOnlyFlags: isRoot
				? new Set(extensionFlags.filter(({ recursive }) => !recursive).map(({ name }) => name))
				: undefined,
			extension: contributor,
		};
		for (const { name, def, recursive } of extensionFlags) {
			if (isRoot || recursive) {
				registerFlag(prepared, name, def, "owned");
			}
		}
		// Extension hooks run on every command, so the Contexts they use parse their flags everywhere.
		contextRuntimeIn(hookContexts)?.installFlags(prepared, hookContexts);
		// Its providers and flags are final only now: the recipe may `.provide()` after `.use()`,
		// and hook-used Contexts' flags are parsed by every command.
		if (process.env.CRUST_INTERNAL_BUILD !== "1") {
			contextRuntimeIn([
				...prepared.inheritedDemands,
				...prepared.demands,
				...hookContexts,
			])?.checkProvidedFlags(prepared, prepared.inheritedDemands, prepared.demands, hookContexts);
			flagShapes = checkReusedFlagShapes(prepared, path, ancestorFlagShapes ?? new Map());
			if (ownedKeys) {
				checkOwnedKeys(prepared, path, ownedKeys);
			}
		}
		contextRuntimeIn(
			isRoot ? prepared.contexts.map(({ instance }) => instance) : prepared.providedContexts,
		)?.applyNodeContextSections(prepared, path, isRoot);
		freezeNode(prepared);
		return prepared;
	};

	const root = withProviders(node);
	const extensionDemands = extensions.flatMap((extension) => [
		...extension.use,
		...extension.provide,
	]);
	contextRuntimeIn(extensionDemands)?.validateAvailability(
		root.contexts.map(({ instance }) => instance),
		extensionDemands,
	);
	return {
		rootNode: prepare(root, node.meta.name, true),
		extensions,
		handlers,
		...(noAction && { noAction }),
		...(renderer && { renderer }),
		runCommand: (path, input = {}, options) =>
			runInvocation(node, { path, input }, options, materializeCommandDefinition),
	};
}

/** Clone, apply Extensions and sections, freeze, and cache ordinary invocation preparation. */
export function prepareInvocation(
	node: CommandNode,
	materializeCommandDefinition: MaterializeCommandDefinition,
): PreparedInvocation {
	const cached = preparedInvocations.get(node);
	if (cached) {
		return cached;
	}

	const prepared = buildExtensionTree(node, materializeCommandDefinition);
	applyExtensionSections(prepared.rootNode, prepared.extensions);
	preparedInvocations.set(node, prepared);
	return prepared;
}

/** An invocation starts from terminal argv or a typed path plus structured values. */
type InvocationInput =
	| { readonly argv: ReadonlyArray<string> }
	| { readonly path: ReadonlyArray<string>; readonly input: RunInputPayload };

interface ResolvedInput {
	argv: ReadonlyArray<string>;
	route: CommandRoute;
	parsed: ArgvParseResult;
}

function resolveArgvInput(root: CommandNode, argv: ReadonlyArray<string>): ResolvedInput {
	const route = resolveCommand(root, argv, true);
	return { argv, route, parsed: parseArgs(route.command, route.argv) };
}

/** Resolve a typed path, rejecting any element the router cannot consume as a command. */
export function resolveTypedPath(root: CommandNode, path: ReadonlyArray<string>): CommandRoute {
	const route = resolveCommand(root, path);
	// An unconsumed path element, a hole included, would otherwise silently run the nearest
	// resolved ancestor: the first one is the command not found.
	for (const unconsumed of route.argv) {
		throw commandNotFound(route.command, unconsumed, route.commandPath);
	}
	return route;
}

/** `argv` as the command at `path` (root name first) would receive it, without running anything. */
async function parseCommandArgv(
	root: CommandNode,
	path: ReadonlyArray<string>,
	argv: ReadonlyArray<string>,
	snapshotAt: SnapshotAt,
): Promise<ParsedCommandArgv> {
	if (path[0] !== root.meta.name) {
		throw new CrustError(
			"PARSE",
			`A command path starts with the root command "${root.meta.name}".`,
		);
	}
	const { command, commandPath } = resolveTypedPath(root, path.slice(1));
	const parsed = parseArgs(command, [...argv]);
	validateParsed(command, parsed);
	const { args, flags } = await applySchemas(command, parsed);
	return {
		path: Object.freeze([...commandPath]),
		args,
		flags,
		get command() {
			return snapshotAt(command, commandPath);
		},
	};
}

function resolveStructuredInput(
	root: CommandNode,
	path: ReadonlyArray<string>,
	input: RunInputPayload,
): ResolvedInput {
	const route = resolveTypedPath(root, path);
	return { argv: path, route, parsed: parseStructured(route.command, input, process.env) };
}

/** One invocation's snapshots, each projected when first read. */
interface LazySnapshots {
	readonly rootCommand: () => ExtensionContext["rootCommand"];
	readonly command: () => ExtensionContext["command"];
	readonly at: SnapshotAt;
}

/**
 * Lazy `rootCommand` / `command` projections. Most invocations read only the routed
 * command (help checks `hasAction`) or root metadata (version, update checks), so
 * `rootCommand` projects its children, and runs their pending recipes, only when they
 * are read. Both share one cache, so the routed snapshot is the same object inside
 * the root projection.
 */
function lazySnapshots(
	prepared: PreparedInvocation,
	command: CommandNode,
	commandPath: ReadonlyArray<string>,
): LazySnapshots {
	const project = createSnapshotProjector(prepared.rootNode);
	const at: SnapshotAt = (node, path) => {
		const snapshot = project(node);
		// `unknownCommand(command, name)` reads it.
		snapshotPaths.set(snapshot, path);
		return snapshot;
	};
	return {
		rootCommand: () => project(prepared.rootNode),
		command: () => at(command, commandPath),
		at,
	};
}

/** The snapshot of a prepared command at its canonical path, from one invocation's projection. */
type SnapshotAt = (node: CommandNode, commandPath: ReadonlyArray<string>) => CommandSnapshot;

/**
 * The flag handler that takes the invocation: eager handlers first, then the flag given
 * first. A negated boolean (`--no-preview`, or only negations of a repeatable one) or a
 * value that failed conversion selects nothing.
 */
function selectHandler(
	handlers: ReadonlyMap<string, BoundHandler>,
	parsed: ArgvParseResult,
	isRoot: boolean,
): BoundHandler | undefined {
	let first: BoundHandler | undefined;
	for (const flag of parsed.flagOrder) {
		const handler = handlers.get(flag);
		const value = parsed.flags[flag];
		if (!handler || (handler.rootOnly && !isRoot) || value === undefined) {
			continue;
		}
		if (
			handler.boolean &&
			(value === false || (Array.isArray(value) && value.every((item) => item === false)))
		) {
			continue;
		}
		if (handler.eager) {
			return handler;
		}
		first ??= handler;
	}
	return first;
}

/** One invocation's action events: the caller's live callback, and every event once a generator action starts. */
interface ActionEventStream {
	readonly onEvent?: ExecuteOptions["onEvent"];
	events?: Array<unknown>;
}

/** One stderr warning for each deprecated command on the route and each deprecated flag argv gave. */
function warnDeprecated(route: CommandRoute, parsed: ArgvParseResult, stderr: OutputStream): void {
	for (const [index, node] of route.commands.entries()) {
		const { deprecated } = node.meta;
		if (deprecated !== undefined) {
			stderr(
				`Warning: command "${route.commandPath.slice(0, index + 1).join(" ")}" is deprecated. ${deprecated}`,
			);
		}
	}
	for (const [name, def] of flagEntries(route.command.effectiveFlags)) {
		if (parsed.sources.flags[name] !== "argv") {
			continue;
		}
		const value = parsed.flags[name];
		// A group's member is the flag given.
		const member =
			def.flags && typeof value === "object" && value !== null && "flag" in value
				? String(value.flag)
				: undefined;
		const deprecated = member === undefined ? def.deprecated : def.flags?.[member]?.deprecated;
		if (deprecated !== undefined) {
			stderr(`Warning: flag "--${member ?? name}" is deprecated. ${deprecated}`);
		}
	}
}

/**
 * Resolve, parse, and run one invocation without rendering failures: {@link dispatchIn} inside
 * `await using disposal = new AsyncDisposableStack()`, written out by hand.
 *
 * TODO: declare the stack here with `await using` again once `bun build --target node` can keep
 * it (https://github.com/oven-sh/bun/issues/49938). It lowers `using` to a helper runtime, 300
 * to 400 B gzip in every Node package, although Node 24 runs the declaration natively.
 */
async function dispatch(
	...args: Parameters<typeof dispatchIn> extends [unknown, ...infer Rest] ? Rest : never
): ReturnType<typeof dispatchIn> {
	const disposal = new AsyncDisposableStack();
	// Read now, as `await using` reads the disposer when the resource is declared.
	const dispose = disposal[Symbol.asyncDispose].bind(disposal);
	let result: Awaited<ReturnType<typeof dispatchIn>>;
	try {
		result = await dispatchIn(disposal, ...args);
	} catch (error) {
		try {
			await dispose();
		} catch (disposeError) {
			throw new SuppressedError(disposeError, error, "An error was suppressed during disposal");
		}
		throw error;
	}
	await dispose();
	return result;
}

async function dispatchIn(
	// One resource scope and resolver span pre-run, the action, and post-run.
	disposal: AsyncDisposableStack,
	input: InvocationInput,
	prepared: PreparedInvocation,
	output: InvocationOutput,
	signal: AbortSignal,
	stream: ActionEventStream,
	// The caller's `provide` option: replaces the same-name Contexts for this invocation.
	provide: ReadonlyArray<AnyContextInstance> | undefined,
	onExtensionContext?: (context: () => ExtensionContext) => void,
	onFailure?: (error: CaughtError, context: () => ExtensionContext) => Promise<string | undefined>,
): Promise<
	| { status: "completed"; result: unknown; exitCode: number; events?: ReadonlyArray<unknown> }
	| { status: "handled"; by: string; exitCode: 0 }
> {
	const { rootNode, extensions } = prepared;
	// Nothing to wait for without a selector: action-side output stays immediate and in order.
	if (!prepared.renderer) {
		output.choose(undefined);
	}

	// Routing and syntax parsing — failures flow directly to the caller. Value errors
	// wait in `parsed.valueErrors` for `terminal()`, so a `--help` handler still wins.
	const { argv, route, parsed } =
		"argv" in input
			? resolveArgvInput(rootNode, input.argv)
			: resolveStructuredInput(rootNode, input.path, input.input);
	const resolvedNode = route.command;
	if ("argv" in input) {
		warnDeprecated(route, parsed, output.io.stderr);
	}
	// `bindInput` and `bindText` add to this; hooks and `terminal()` read it live.
	let bound = parsed;
	// Set by the action's `exitCode(n)`; the last call wins.
	let actionExitCode = 0;

	// The resolver takes the last instance of a name, so a replacement wins.
	const contexts = resolvedNode.contexts.map(({ instance }) => instance);
	const replacements = (provide ?? []).map(definingOf);
	contextRuntimeIn(replacements)?.mergeProvideReplacements(contexts, replacements);
	const resolver = createContextResolver(
		contexts,
		resolvedNode.flagContexts,
		output.routed,
		disposal,
		signal,
	);

	const snapshots = lazySnapshots(prepared, resolvedNode, route.commandPath);
	const commandPath: readonly [string, ...Array<string>] = Object.freeze([...route.commandPath]);
	// Setups register cleanup only while they run; one shared object keeps per-invocation
	// identity (e.g. WeakMap keys) from setup through onError.
	let settingUp = false;
	// Copied now: the context below is built later, and the caller's array may have changed by then.
	const contextArgv = [...argv];
	function bindText(payload: BindTextInput): void;
	function bindText(payload: BindTextInput, options: { readonly validate: true }): Promise<void>;
	function bindText(
		payload: BindTextInput,
		options?: { readonly validate?: true | undefined },
	): void | Promise<void> {
		if (options?.validate) {
			return (async () => {
				// Converted once, before the schemas run: what they check is what gets bound.
				const converted = convertStructuredInput(resolvedNode, bound, payload, true);
				await validateBoundSchemas(resolvedNode, mergeConvertedInput(bound, converted), payload);
				// Merged over the current state: a binding made while the schemas ran stays.
				bound = mergeConvertedInput(bound, converted);
			})();
		}
		bound = bindStructuredInput(resolvedNode, bound, payload, true);
	}
	// Built on first use: an invocation no hook, handler, or renderer reads never pays for it.
	let builtExtensionContext: ExtensionSetupContext | undefined;
	const extensionContext = (): ExtensionSetupContext =>
		(builtExtensionContext ??= Object.freeze({
			argv: contextArgv,
			get rootCommand() {
				return snapshots.rootCommand();
			},
			get command() {
				return snapshots.command();
			},
			commandPath,
			commandPathOf: (definition: AnyCommandDefinition) => commandPathOf(rootNode, definition),
			parseCommandArgv: (path: ReadonlyArray<string>, commandArgv: ReadonlyArray<string>) =>
				parseCommandArgv(rootNode, path, commandArgv, snapshots.at),
			get args() {
				return bound.args;
			},
			get flags() {
				return bound.flags;
			},
			get sources() {
				return bound.sources;
			},
			signal,
			ctx: resolver.bag(extensions.flatMap((extension) => extension.use)),
			bindInput(payload: RunInputPayload) {
				bound = bindStructuredInput(resolvedNode, bound, payload);
			},
			bindText,
			stdin: output.io.stdin,
			stdout: output.io.stdout,
			stderr: output.io.stderr,
			defer(cleanup: () => void | PromiseLike<void>) {
				if (!settingUp) {
					throw new CrustError(
						"DEFINITION",
						"Extension cleanup can only be registered while Extension setups run.",
						{ subject: "extension", reason: "extension-defer-after-setup" },
					);
				}
				disposal.defer(cleanup);
			},
		}));
	onExtensionContext?.(extensionContext);

	const validate = async () => {
		validateParsed(resolvedNode, bound);

		// Standard Schemas on arg/flag definitions own value validation and
		// transformation; actions and flag-owning Contexts receive schema outputs.
		const validated = await applySchemas(resolvedNode, bound);
		resolver.setValidatedFlags(validated.flags);
		return validated;
	};

	const terminal = async () => {
		const validated = await validate();

		let result: unknown;
		if (resolvedNode.run) {
			const context = {
				args: validated.args,
				flags: validated.flags,
				ctx: resolver.bag(contexts),
				signal,
				get command() {
					return snapshots.command();
				},
				get rootCommand() {
					return snapshots.rootCommand();
				},
				stdin: output.routed.stdin,
				stdout: output.routed.stdout,
				stderr: output.routed.stderr,
				exitCode: (code: number) => {
					if (!Number.isSafeInteger(code)) {
						throw new RangeError(`exitCode(${code}): not an integer.`);
					}
					actionExitCode = code;
				},
				// A fresh invocation, cancelled with this one unless given its own signal.
				runCommand: (path, payload, options) =>
					prepared.runCommand(path, payload, { ...options, signal: options?.signal ?? signal }),
			} satisfies CrustCommandContext;
			// Streams exactly when the action's type says so: it returns an async generator itself,
			// not a promise of one, so `async () => watch()` returns the generator as its result.
			const returned = resolvedNode.run(context);
			result = isAsyncGenerator(returned)
				? await drain(returned, (stream.events = []))
				: await returned;
		}
		// An actionless command's `undefined` result still meets its `.output()` contract.
		const checked = resolvedNode.outputSchema
			? await applyOutputSchema(resolvedNode.outputSchema, result)
			: result;
		// A renderer only sees results of an action that ran.
		if (resolvedNode.run) {
			output.renderer?.result?.(checked);
		}
		return checked;
	};

	/** Deliver each yielded event live and return the generator's `return` value. */
	// oxlint-disable-next-line quality/no-unknown-returns -- `drain` returns the erased generator's completion value, not one of its yielded events; dispatch may further validate or replace that value.
	const drain = async (generator: AsyncGenerator, events: Array<unknown>): Promise<unknown> => {
		let done = false;
		try {
			output.renderer?.stream?.();
			for (;;) {
				signal.throwIfAborted();
				const step = await generator.next();
				done = step.done === true;
				// Also after the step: an abort during the final step must not complete the invocation.
				signal.throwIfAborted();
				if (step.done) {
					return step.value;
				}
				events.push(step.value);
				output.renderer?.event?.(step.value);
				await stream.onEvent?.(step.value);
			}
		} catch (error) {
			if (done) {
				throw error;
			}
			// Runs the generator's own `finally` on abort or a throwing consumer; a no-op once it threw.
			// A `finally` that yields suspends `return()`, so resume it to the end; values it
			// yields while closing are not events.
			try {
				for (let step = await generator.return(undefined); !step.done;) {
					step = await generator.next();
				}
			} catch (closeError) {
				// Same shape as a failed disposal: the cleanup failure wraps the original as `suppressed`.
				throw new SuppressedError(closeError, error, "Closing the action's generator failed.");
			}
			throw error;
		}
	};

	let outcome: InvocationOutcome;
	try {
		try {
			// Setups only configure, so their order cannot change what runs. Their cleanups share
			// the disposal stack with Contexts: a Context a setup pulled is disposed after it.
			settingUp = true;
			try {
				for (const extension of extensions) {
					if (extension.hooks.setup) {
						await extension.hooks.setup(extensionContext());
					}
				}
			} catch (error) {
				settingUp = false;
				// Flags are bound, so the selector still chooses how a setup failure renders. The setup
				// failure is the root cause: a failing selector or flush must not replace it.
				try {
					if (prepared.renderer) {
						output.choose(await prepared.renderer.select(extensionContext()));
					}
				} catch {
					// No renderer yet means the default below; a chosen one still renders the failure.
				}
				throw error;
			} finally {
				settingUp = false;
			}
			// After every setup, so the selector sees what setups bound; before any handler output.
			if (prepared.renderer) {
				output.choose(await prepared.renderer.select(extensionContext()));
			}
			const handler = selectHandler(prepared.handlers, parsed, resolvedNode === rootNode);
			const isGroup = Object.keys(resolvedNode.subCommands).length > 0;
			if (handler) {
				await handler.run(extensionContext());
				outcome = { status: "handled", by: handler.by };
			} else if (!resolvedNode.run && (prepared.noAction || isGroup)) {
				// A command without an action checks its input as one with an action does. A group typed
				// bare shows help or names its commands, as cobra does, even when a required value is
				// missing; typed `run()` input is code, whose required values TypeScript enforces.
				const bareGroup = isGroup && "argv" in input && route.argv.length === 0;
				if (!bareGroup) {
					await validate();
				}
				if (!prepared.noAction) {
					throw missingCommand(resolvedNode);
				}
				await prepared.noAction.run(extensionContext());
				outcome = { status: "handled", by: prepared.noAction.by };
			} else {
				// Gates such as login checks precede only an action, never `--help` or a fallback.
				if (resolvedNode.run) {
					// Arguments are bound once every hook has returned: a positional cannot follow an
					// omitted one, and two hooks may each supply one of a pair, in either order.
					const args = new Map<string, NonNullable<RunInputPayload["args"]>[string]>();
					for (const extension of extensions) {
						if (!extension.hooks.defaults) {
							continue;
						}
						const defaults = await extension.hooks.defaults(extensionContext());
						if (!defaults) {
							continue;
						}
						const unset = unsetDefaults(resolvedNode, bound, defaults);
						bound = bindStructuredInput(resolvedNode, bound, { flags: unset.flags }, true);
						for (const [name, value] of Object.entries(unset.args ?? {})) {
							// The first listed wins.
							if (!args.has(name)) {
								args.set(name, value);
							}
						}
					}
					// Checked again: a later hook may have bound one of them itself meanwhile.
					const unset = [...args].filter(([name]) => {
						const source = bound.sources.args[name];
						return source === undefined || source === "default";
					});
					if (unset.length > 0) {
						bound = bindStructuredInput(
							resolvedNode,
							bound,
							{ args: Object.fromEntries(unset) },
							true,
						);
					}
					// Every check passes before what a hook left for afterwards, such as a question.
					const afterChecks: Array<() => Awaitable<void>> = [];
					for (const extension of extensions) {
						if (!extension.hooks.preRun) {
							continue;
						}
						const after = await extension.hooks.preRun(extensionContext());
						if (typeof after === "function") {
							afterChecks.push(after);
						}
					}
					for (const after of afterChecks) {
						await after();
					}
				}
				const result = await terminal();
				outcome = { status: "completed", result, ...eventsOf(stream) };
			}
		} catch (error) {
			// A failing selector leaves no renderer: the failure and the output waiting for it render by default.
			if (!output.renderer) {
				output.choose(undefined);
			}
			const by = await onFailure?.(error, extensionContext);
			outcome =
				by === undefined
					? { status: "failed", error, ...eventsOf(stream) }
					: { status: "failed", error, by, ...eventsOf(stream) };
		}

		// Frozen so a mutating post-run hook cannot rewrite the outcome Core
		// trusts below (e.g. flipping "failed" to "completed" to mask an error).
		Object.freeze(outcome);

		let postRunFailure: { error: CaughtError } | undefined;
		for (let index = extensions.length - 1; index >= 0; index--) {
			const extension = extensions[index];
			try {
				if (extension?.hooks?.postRun) {
					await extension.hooks.postRun(extensionContext(), outcome);
				}
			} catch (error) {
				if (outcome.status !== "failed") {
					postRunFailure ??= { error };
				}
			}
		}

		if (outcome.status === "failed") {
			throw outcome.error;
		}
		if (postRunFailure) {
			throw postRunFailure.error;
		}
	} finally {
		// A rejected sibling pull can leave another setup in flight; wait for it
		// so its value registers its disposer before the disposal scope exits.
		await resolver.settle();
	}
	return outcome.status === "handled"
		? { status: "handled", by: outcome.by, exitCode: 0 }
		: {
				status: "completed",
				result: outcome.result,
				exitCode: actionExitCode,
				...eventsOf(stream),
			};
}

/**
 * The values a `defaults` hook returned that the command takes and that have no value yet or only
 * their default, as text: anything the run gave, or an earlier hook bound, wins.
 */
function unsetDefaults(
	command: CommandNode,
	parsed: ArgvParseResult,
	defaults: ExtensionDefaults,
): RunInputPayload {
	return {
		args: unsetDefaultValues(
			defaults.args,
			(name) => command.args.some((arg) => arg.name === name),
			parsed.sources.args,
		),
		flags: unsetDefaultValues(
			defaults.flags,
			(name) => Object.hasOwn(command.effectiveFlags, name),
			parsed.sources.flags,
		),
	};
}

function unsetDefaultValues(
	values: ExtensionDefaults["args"],
	takes: (name: string) => boolean,
	sources: Readonly<Record<string, string>>,
) {
	return Object.fromEntries(
		Object.entries(values ?? {}).flatMap(([name, value]) =>
			value !== undefined &&
			takes(name) &&
			(sources[name] === undefined || sources[name] === "default")
				? [[name, Array.isArray(value) ? value.map(String) : String(value)]]
				: [],
		),
	);
}

// Brand check, not `Symbol.asyncIterator`: an action returning another async iterable is not streamed.
function isAsyncGenerator(value: unknown): value is AsyncGenerator {
	return Object.prototype.toString.call(value) === "[object AsyncGenerator]";
}

/** `events` only after a generator action started: its presence is what marks one. */
function eventsOf(stream: ActionEventStream): { readonly events?: ReadonlyArray<unknown> } {
	return stream.events ? { events: Object.freeze(stream.events) } : {};
}

function noopBindText(payload: BindTextInput): void;
function noopBindText(payload: BindTextInput, options: { readonly validate: true }): Promise<void>;
function noopBindText(
	_payload: BindTextInput,
	options?: { readonly validate?: true | undefined },
): void | Promise<void> {
	if (options?.validate) {
		return Promise.resolve();
	}
}

/** The context onError hooks see for a failure before dispatch built one. */
function unavailableExtensionContext(
	argv: ReadonlyArray<string>,
	prepared: PreparedInvocation,
	output: InvocationOutput,
	signal: AbortSignal,
): ExtensionContext {
	// A hook can only name a Context its Extension uses, so with none there is none to refuse.
	const unavailableContext =
		contextRuntimeIn(
			prepared.extensions.flatMap((extension) => extension.use),
		)?.unavailableContext() ?? emptyContextBag();
	// Routing is pure, so redoing it recovers the command whose argv failed to parse.
	let route: CommandRoute | undefined;
	try {
		route = resolveCommand(prepared.rootNode, argv);
	} catch {
		// Routing itself failed: the root stands in, as documented on `ExtensionContext.command`.
	}
	const snapshots = lazySnapshots(
		prepared,
		route?.command ?? prepared.rootNode,
		route?.commandPath ?? [prepared.rootNode.meta.name],
	);
	const commandPath: readonly [string, ...Array<string>] = Object.freeze(
		route ? [...route.commandPath] : [prepared.rootNode.meta.name],
	);
	return Object.freeze({
		argv: [...argv],
		get rootCommand() {
			return snapshots.rootCommand();
		},
		get command() {
			return snapshots.command();
		},
		commandPath,
		commandPathOf: (definition: AnyCommandDefinition) =>
			commandPathOf(prepared.rootNode, definition),
		parseCommandArgv: (path, commandArgv) =>
			parseCommandArgv(prepared.rootNode, path, commandArgv, snapshots.at),
		args: Object.freeze({}),
		flags: Object.freeze({}),
		sources: Object.freeze({ args: sourceRecord([]), flags: sourceRecord([]) }),
		signal,
		stdin: output.io.stdin,
		stdout: output.io.stdout,
		stderr: output.io.stderr,
		// No action runs after a failure this early, so there is nothing to bind.
		bindInput() {},
		bindText: noopBindText,
		ctx: unavailableContext,
	} satisfies ExtensionContext);
}

/** Render one failure through Extension onError hooks, ending in the Renderer's `error` or Core's default. */
async function renderFailure(
	error: CaughtError,
	argv: ReadonlyArray<string>,
	prepared: PreparedInvocation,
	output: InvocationOutput,
	signal: AbortSignal,
	extensionContext: (() => ExtensionContext) | undefined,
): Promise<string | undefined> {
	// Reuse the dispatch context so per-invocation identity (e.g. WeakMap keys
	// set in preRun) survives into onError. During dispatch its Contexts remain
	// live through postRun; errors raised after cleanup see the closed resolver.
	// The synthetic fallback exists only for failures before a context was built.
	let fallbackContext: ExtensionContext | undefined;
	// Built only when an onError hook is there to read it.
	const context =
		extensionContext ??
		(() => (fallbackContext ??= unavailableExtensionContext(argv, prepared, output, signal)));

	try {
		// Every hook sees the error before anything prints it; the first function returned prints.
		let print: { by: string; run: () => Awaitable<void> } | undefined;
		for (const extension of prepared.extensions) {
			if (!extension.hooks?.onError) {
				continue;
			}
			const run = await extension.hooks.onError(error, context());
			if (typeof run === "function") {
				print ??= { by: extension.id, run };
			}
		}
		if (print) {
			await print.run();
			return print.by;
		}
	} catch {
		// Rendering must not hide the original invocation failure.
	}
	// A user abort is not an error to report unless an onError hook prints it. Cleanup
	// that failed while unwinding it goes to the Renderer's `cleanup`: its `error` never
	// receives a cancellation.
	const cleanupFailures = cancellationCleanupFailures(error);
	if (cleanupFailures) {
		for (const failure of cleanupFailures) {
			renderCleanupFailure(failure, output, "Error");
		}
		return undefined;
	}
	const renderer = output.renderer;
	if (renderer?.error) {
		try {
			renderer.error(error);
			return undefined;
		} catch {
			// As with onError: rendering must not hide the original invocation failure.
		}
	}
	output.io.stderr(describeFailure(error));
	return undefined;
}

/** Render each underlying cleanup failure through the Renderer's `cleanup`, else as Core's `label: message` lines. */
function renderCleanupFailure(error: CaughtError, output: InvocationOutput, label: string): void {
	const renderer = output.renderer;
	if (!renderer?.cleanup) {
		output.io.stderr(describeFailure(error, label));
		return;
	}
	for (const failure of failureMembers(error)) {
		try {
			renderer.cleanup(failure);
		} catch {
			// A failing renderer must never hide the cleanup failure.
			output.io.stderr(`${label}: ${failureMessage(failure)}`);
		}
	}
}

/** Explicitly injected IO opts an invocation into the ambient terminal scope. */
function hasInjectedIO(io: ExecuteOptions["io"]): boolean {
	return io !== undefined && Object.keys(io).length > 0;
}

/** `run()`'s captured text: every chunk as UTF-8, exactly as written. */
function capturedText(chunks: ReadonlyArray<Buffer>): string {
	return Buffer.concat(chunks).toString("utf8");
}

/** Quiet programmatic boundary: capture output and the failure escaping the complete lifecycle. */
export async function runInvocation(
	node: CommandNode,
	input: InvocationInput,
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
				return await dispatch(
					input,
					prepared,
					createInvocationOutput(resolvedIO),
					signal,
					stream,
					options?.provide,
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

/** Terminal CLI boundary: render failures and set the process exit status. */
/** Terminal CLI boundary: render failures and set the process exit status. */
export async function executeInvocation(
	node: CommandNode,
	options: ExecuteOptions | undefined,
	materializeCommandDefinition: MaterializeCommandDefinition,
): Promise<number> {
	// TODO: Bun drops a leading `--` from process.argv when running a script, so `bun cli.ts -- --x`
	// arrives as `--x` (https://github.com/oven-sh/bun/issues/13984). Crust cannot recover it here;
	// guide/arguments-and-flags.mdx documents the `-- --` workaround. Drop that callout once fixed.
	const argv = options?.argv ?? process.argv.slice(2);
	const stdoutSink = options?.io?.stdout ?? processOutput(1);
	const stderr = outputStream(options?.io?.stderr ?? processOutput(2));
	// One controller per invocation so SIGINT, SIGTERM and a caller signal share `ctx.signal`.
	const controller = new AbortController();
	const signal = options?.signal
		? AbortSignal.any([options.signal, controller.signal])
		: controller.signal;
	// Literal property access, tested by the `if` itself: `crust build` defines the marker as
	// `"1"`, and a bundler drops the branch with its import. Through a variable, esbuild keeps it.
	if (process.env.CRUST_INTERNAL_BUILD !== "1") {
		const snapshotPath = process.env[SNAPSHOT_PATH_ENV];
		if (snapshotPath) {
			try {
				// Build-only (crust build sets the path), so every other run skips loading it.
				const { writeSnapshotProtocol } = await import("./snapshot-protocol.ts");
				await writeSnapshotProtocol(node, snapshotPath, materializeCommandDefinition);
			} catch (error) {
				const message = error instanceof Error ? error.message : String(error);
				stderr(message);
				return process.exit(1);
			}
			return process.exit(0);
		}
	}

	// Injected `io` marks an in-process host (tests, `@crustjs/testing`): it must survive a
	// cancelling signal, so it gets only the exit code.
	const inProcess = hasInjectedIO(options?.io);
	// The latest execute() decides how the process ends.
	pendingSignalExit = undefined;
	process.removeListener("beforeExit", exitBySignal);
	const invoke = async (): Promise<number> => {
		let prepared: PreparedInvocation;
		try {
			prepared = prepareInvocation(node, materializeCommandDefinition);
		} catch (error) {
			// Extension-application failures render directly: hooks belong to
			// Extensions that just failed to apply.
			if (!isAbortError(error)) {
				stderr(describeFailure(error));
			}
			return failureExitCode(error);
		}

		// Persistent, not `once`: spinner-style one-shot listeners re-raise SIGINT only when nobody listens.
		let interruptedAt = Number.NEGATIVE_INFINITY;
		// A caller's `options.signal` abort keeps 130 even when a signal arrives after it.
		let cancelledExitCode: number = EXIT_CODE_CANCELLED;
		let cancelledBy: CancellingSignal | "SIGPIPE" | undefined;
		const cancel = (name: CancellingSignal | "SIGPIPE", reason: Error): void => {
			if (!signal.aborted) {
				cancelledBy = name;
				cancelledExitCode =
					name === "SIGPIPE" ? EXIT_CODE_STDOUT_CLOSED : CANCELLING_SIGNALS[name].exitCode;
			}
			controller.abort(reason);
		};
		const onSignal = (name: CancellingSignal): void => {
			if (!controller.signal.aborted) {
				// Only a real signal opens the relay window: a Ctrl-C right after a closed stdout is not a duplicate.
				interruptedAt = performance.now();
				const { message } = CANCELLING_SIGNALS[name];
				cancel(name, Object.assign(new DOMException(message, "AbortError"), { cause: name }));
				return;
			}
			// `npm run`, `npx`, `bun run`, and pnpm relay the terminal's SIGINT to their child as well
			// (npm/cli#8164), and a forwarded SIGTERM can meet a process-group kill, so one signal
			// arrives twice within a millisecond; a person pressing twice takes far longer.
			if (performance.now() - interruptedAt < RELAYED_SIGNAL_WINDOW_MS) {
				return;
			}
			// An in-process host survives its first real signal, also after a closed stdout cancelled the run.
			if (inProcess && interruptedAt === Number.NEGATIVE_INFINITY) {
				interruptedAt = performance.now();
				return;
			}
			process.removeListener(name, onSignal);
			if (process.listenerCount(name) === 0) {
				process.kill(process.pid, name);
			}
		};
		// An inherited ignore (background job, `nohup`) stays: listening would make the signal fatal again.
		for (const name of CANCELLING_SIGNAL_NAMES) {
			if (!isSignalIgnored(name)) {
				process.on(name, onSignal);
			}
		}

		// The reader of stdout is gone (`cli | head`): cancel the run, as SIGPIPE ends a C program.
		const onStdoutClosed = (error: CaughtError): void => {
			const closed = controller.signal.aborted ? undefined : stdoutClosed(error);
			if (closed) {
				cancel("SIGPIPE", closed);
			}
		};
		const input = inputStream(options?.io?.stdin, signal);
		const output = createInvocationOutput({
			stdin: input.stdin,
			stdout: outputStream(stdoutSink, (chunk) => {
				try {
					stdoutSink.write(chunk);
				} catch (error) {
					onStdoutClosed(error);
					throw error;
				}
			}),
			stderr,
		});
		let extensionContext: (() => ExtensionContext) | undefined;
		let rendered: { error: CaughtError; exitCode: number } | undefined;
		let exitCode = 0;
		try {
			({ exitCode } = await dispatch(
				{ argv },
				prepared,
				output,
				signal,
				{ onEvent: options?.onEvent },
				options?.provide,
				(context) => {
					extensionContext = context;
				},
				async (error, context) => {
					// A writer that bypasses `stdout()` (raw bytes to fd 1): cancel before hooks and cleanup run.
					onStdoutClosed(error);
					// Recorded before the hooks run: an `onError` hook that rewrites `exitCode` changes only the output.
					rendered = { error, exitCode: failureExitCode(error, cancelledExitCode) };
					return renderFailure(error, argv, prepared, output, signal, context);
				},
			));
		} catch (error) {
			// A writer that bypasses `stdout()`, such as raw bytes to the process's stdout.
			onStdoutClosed(error);
			// Disposal wraps the failure rendered above as `suppressed` (Object.is: the
			// body may have thrown NaN or any primitive). Render only the cleanup side;
			// onError hooks and the Renderer's `error` already ran and never see it.
			let cleanupFailure: { error: unknown } | undefined;
			try {
				if (
					rendered &&
					!Object.is(error, rendered.error) &&
					isSuppressedError(error) &&
					Object.is(error.suppressed, rendered.error)
				) {
					cleanupFailure = { error: error.error };
				}
			} catch {
				// A throwing getter on an arbitrary thrown value must not replace the failure.
			}
			if (cleanupFailure) {
				renderCleanupFailure(cleanupFailure.error, output, "Cleanup failed");
			}
			// Cancellation keeps its exit code (130, 143 after SIGTERM, 141 after a closed stdout) even when cleanup failed
			// while unwinding it (callers such as shell loops must still see the interrupt).
			exitCode =
				rendered && Object.is(error, rendered.error)
					? rendered.exitCode
					: failureExitCode(error, cancelledExitCode);
			if (!rendered) {
				await renderFailure(error, argv, prepared, output, signal, extensionContext);
			}
		} finally {
			await input.close();
			// A signal that arrived while synchronous work blocked the event loop is still pending,
			// and Node and Bun drop it once no listener remains: one macrotask turn delivers it.
			// The module's timer, not the global: a test's fake `setImmediate` never fires.
			if (!inProcess) {
				const { setImmediate } = process.getBuiltinModule("node:timers");
				await new Promise((resolve) => {
					setImmediate(resolve);
				});
			}
			for (const name of CANCELLING_SIGNAL_NAMES) {
				process.removeListener(name, onSignal);
			}
		}
		if (cancelledBy === undefined) {
			return exitCode;
		}

		// SIGINT/SIGTERM cancelled the run: the process ends by that signal whether the action threw,
		// failed, or ignored the abort and completed, so supervisors never read success and shells
		// see WIFSIGNALED (bash stops a loop only for a child killed by SIGINT). The re-raise waits
		// for the event loop to drain, so `execute()` still resolves 130/143 to the caller. The exit
		// code stays as the fallback when the re-raise can't kill: another listener owns the signal,
		// or Windows, where `process.kill` on self is a forced kill without the 128+n status.
		if (cancelledBy !== "SIGPIPE" && !inProcess && process.platform !== "win32") {
			pendingSignalExit = { name: cancelledBy, exitCode: cancelledExitCode };
			process.once("beforeExit", exitBySignal);
		}
		return cancelledExitCode;
	};

	// Prompts, spinners and `runSteps()` cancel with the invocation unless given their own signal.
	const code = await (inProcess
		? withAmbientTerminalIO({ stdout: outputStream(stdoutSink), stderr }, invoke, signal)
		: withProcessTerminalSignal(signal, invoke));
	// The one write: hooks and the action cannot change the status by assigning `process.exitCode`.
	process.exitCode = code;
	return code;
}
