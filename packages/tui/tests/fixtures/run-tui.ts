// Runs one runTui scenario on Bun and prints what it observed; src/index.test.ts
// spawns this per test and owns every assertion. @crustjs/tui supports Bun only,
// while the test runner lives on Node.
import { PassThrough, Writable } from "node:stream";

import { KeyEvent } from '@opentui/core';
import type { CliRenderer, CliRendererConfig, ParsedKey } from '@opentui/core';

import { runTui } from "../../src/index.ts";

class TtyInput extends PassThrough {
	readonly isTTY = true;
	isRaw = false;

	setRawMode(mode: boolean): this {
		this.isRaw = mode;
		return this;
	}
}

function asReadStream(stream: PassThrough): NodeJS.ReadStream {
	// SAFETY: TtyInput implements the tty.ReadStream surface OpenTUI uses (isTTY, setRawMode, data events).
	return stream as unknown as NodeJS.ReadStream;
}

function key(overrides: Partial<ParsedKey> & Pick<ParsedKey, "name">): KeyEvent {
	return new KeyEvent({
		ctrl: false,
		meta: false,
		shift: false,
		option: false,
		sequence: "",
		number: false,
		raw: "",
		eventType: "press",
		source: "raw",
		...overrides,
	});
}

function createTtyConfig(
	overrides: CliRendererConfig = {},
	write: Writable["_write"] = (_chunk, _encoding, callback) => callback(),
) {
	const stdin = new TtyInput();
	const stdout = Object.assign(
		new Writable({ write }),
		{ isTTY: true, columns: 80, rows: 24 },
	);

	return {
		stdin,
		config: {
			stdin: asReadStream(stdin),
			// oxlint-disable-next-line typescript/no-unsafe-class-instance-assignment -- a tty.WriteStream needs a terminal's file descriptor; the Writable carries the isTTY/columns/rows fields OpenTUI reads from one
			stdout: stdout as NodeJS.WriteStream,
			width: 80,
			height: 24,
			bufferedOutput: "memory",
			...overrides,
		} satisfies CliRendererConfig,
	};
}

/** How the runTui promise settled; identity is checked here because it cannot cross the process. */
export type TuiOutcome =
	| { status: "resolved"; valueType: string }
	| { status: "rejected"; name: string; message: string; isMountFailure: boolean };

export type TuiObservation = {
	outcome: TuiOutcome;
	rendererDestroyed?: boolean | undefined;
	manualTeardownReached?: boolean;
	keypressListenersBefore?: number;
	stdinDataListeners?: number;
	closedOnSettle?: boolean;
	mounts?: number;
};

async function settle(result: Promise<void>, mountFailure?: Error): Promise<TuiOutcome> {
	try {
		return { status: "resolved", valueType: typeof (await result) };
	} catch (error) {
		// SAFETY: every scenario rejects with an Error (the mount failure, AbortError or NonInteractiveError).
		const { name, message } = error as Error;
		return { status: "rejected", name, message, isMountFailure: error === mountFailure };
	}
}

export type TuiScenario =
	| "mount-failure"
	| "ctrl-c-aborts"
	| "destroy-during-pending-mount"
	| "ctrl-shift-c"
	| "ctrl-c-base-code-99"
	| "ctrl-c-base-code-67"
	| "ctrl-j-latin-base-code-99"
	| "ctrl-c-without-exit"
	| "waits-for-close"
	| "output-failure"
	| "signal-aborts"
	| "signal-aborts-during-creation";

/** Ctrl+C on a non-Latin (Cyrillic) layout, where only `baseCode` identifies the physical C key. */
function baseCodeCtrlC(baseCode: 99 | 67) {
	return async (): Promise<TuiObservation> => {
		const { config } = createTtyConfig();
		return {
			outcome: await settle(
				runTui((renderer) => {
					renderer.keyInput.emit("keypress", key({ name: "с", ctrl: true, baseCode }));
					setTimeout(() => renderer.destroy(), 10);
				}, config),
			),
		};
	};
}

const scenarios = {
	"mount-failure": async () => {
		const failure = new Error("mount failed");
		let renderer: CliRenderer | undefined;
		const { config } = createTtyConfig();
		const outcome = await settle(
			runTui((created) => {
				renderer = created;
				throw failure;
			}, config),
			failure,
		);
		return { outcome, rendererDestroyed: renderer?.isDestroyed };
	},
	"ctrl-c-aborts": async () => {
		const { config, stdin } = createTtyConfig();
		return {
			outcome: await settle(
				runTui(() => {
					stdin.write("\u0003");
				}, config),
			),
		};
	},
	"destroy-during-pending-mount": async () => {
		const { config } = createTtyConfig();
		let listeners = -1;
		const outcome = await settle(
			runTui(async (renderer) => {
				setTimeout(() => {
					listeners = renderer.keyInput.listenerCount("keypress");
					renderer.destroy();
				}, 10);
				await new Promise<never>(() => {});
			}, config),
		);
		return {
			outcome,
			keypressListenersBefore: listeners,
			stdinDataListeners: config.stdin.listenerCount("data"),
		};
	},
	"ctrl-shift-c": async () => {
		const { config } = createTtyConfig();
		return {
			outcome: await settle(
				runTui((renderer) => {
					renderer.keyInput.emit("keypress", key({ name: "c", ctrl: true, shift: true }));
					setTimeout(() => renderer.destroy(), 10);
				}, config),
			),
		};
	},
	"ctrl-c-base-code-99": baseCodeCtrlC(99),
	"ctrl-c-base-code-67": baseCodeCtrlC(67),
	// Ctrl+J on Dvorak reports the physical (QWERTY C) key as baseCode 99; OpenTUI does not exit.
	"ctrl-j-latin-base-code-99": async () => {
		const { config } = createTtyConfig();
		return {
			outcome: await settle(
				runTui((renderer) => {
					renderer.keyInput.emit("keypress", key({ name: "j", ctrl: true, baseCode: 99 }));
					setTimeout(() => renderer.destroy(), 10);
				}, config),
			),
		};
	},
	"waits-for-close": async () => {
		// Slow writes keep the terminal restoration pending after onDestroy.
		const { config } = createTtyConfig({}, (_chunk, _encoding, callback) => {
			setTimeout(callback, 5);
		});
		let closed = false;
		const outcome = await settle(
			runTui((renderer) => {
				void (async () => {
					await renderer.closed;
					closed = true;
				})();
				setTimeout(() => renderer.destroy(), 10);
			}, config),
		);
		return { outcome, closedOnSettle: closed };
	},
	"output-failure": async () => {
		let failing = false;
		// Streams frames to stdout, where a write error reaches the renderer; "memory" output does not.
		const {
			config: { bufferedOutput: _memory, ...config },
		} = createTtyConfig({}, (_chunk, _encoding, callback) => {
			callback(failing ? new Error("output failed") : null);
		});
		return {
			outcome: await settle(
				runTui((renderer) => {
					failing = true;
					renderer.requestRender();
				}, config),
			),
		};
	},
	"ctrl-c-without-exit": async () => {
		const { config, stdin } = createTtyConfig({ exitOnCtrlC: false });
		let renderer: CliRenderer | undefined;
		let manualTeardownReached = false;
		const outcome = await settle(
			runTui((created) => {
				renderer = created;
				stdin.write("\u0003");
				setTimeout(() => {
					manualTeardownReached = true;
					created.destroy();
				}, 10);
			}, config),
		);
		return { outcome, rendererDestroyed: renderer?.isDestroyed, manualTeardownReached };
	},
	"signal-aborts": async () => {
		const { config } = createTtyConfig();
		const controller = new AbortController();
		let renderer: CliRenderer | undefined;
		const outcome = await settle(
			runTui(
				(created) => {
					renderer = created;
					setTimeout(() => controller.abort(), 10);
				},
				{ ...config, signal: controller.signal },
			),
		);
		return { outcome, rendererDestroyed: renderer?.isDestroyed };
	},
	"signal-aborts-during-creation": async () => {
		const { config } = createTtyConfig();
		const controller = new AbortController();
		let mounts = 0;
		const result = runTui(
			() => {
				mounts++;
			},
			{ ...config, signal: controller.signal },
		);
		// runTui is now awaiting createCliRenderer.
		controller.abort(new Error("cancelled"));
		return { outcome: await settle(result), mounts };
	},
} satisfies Record<TuiScenario, () => Promise<TuiObservation>>;

// SAFETY: src/index.test.ts passes a TuiScenario; any other value fails on the undefined call.
const scenario = process.argv[2] as TuiScenario;
console.log(`OBSERVATION ${JSON.stringify(await scenarios[scenario]())}`);
