// ────────────────────────────────────────────────────────────────────────────
// Create Style — Configurable style instance factory
// ────────────────────────────────────────────────────────────────────────────

import type { AnsiPair, StyleMethodName } from "./ansi-codes.ts";
import {
	isModifierName,
	styleMethodNames,
	styleMethodPairs,
	styleMethodRecord,
} from "./ansi-codes.ts";
import {
	resolveColorCapability,
	resolveColorDepth,
	resolveModifierCapability,
} from "./capability.ts";
import { colorPair, paint } from "./color.ts";
import { renderLink } from "./hyperlinks.ts";
import { applyStyle, callText } from "./style-engine.ts";
import type {
	ChainableStyleFn,
	ColorDepth,
	ColorInput,
	StyleInput,
	StyleInstance,
	StyleMethodMap,
	StyleOptions,
} from "./types.ts";

const dynamicColorKinds = ["fg", "bg"] as const;

// A single step in a chainable style: a registered method or a color
// resolved against the active terminal depth when the chain is called.
type ChainStep =
	| { readonly kind: "named"; readonly name: StyleMethodName }
	| {
			readonly kind: "fg" | "bg";
			readonly input: ColorInput;
			readonly key: string;
			depth: ColorDepth;
			pair: AnsiPair;
	  };

function stepPair(step: ChainStep, colorDepth: ColorDepth): AnsiPair {
	if (step.kind === "named") {
		return styleMethodPairs[step.name];
	}
	// A saved chain follows terminal changes without parsing the same color on every call.
	if (step.depth !== colorDepth) {
		step.pair = colorPair(step.kind, step.input, colorDepth);
		step.depth = colorDepth;
	}
	return step.pair;
}

// Validates now; depth resolves when the chain is called. Validated tuples are
// copied so caller mutation cannot change retained chains or their cache keys.
function colorStep(kind: "fg" | "bg", input: ColorInput): ChainStep {
	const pair = colorPair(kind, input, "truecolor");
	return {
		kind,
		input: Array.isArray(input) ? [input[0], input[1], input[2]] : input,
		// Extending a chain must not reset its cached depth to build the key.
		key: `~${pair.open}`,
		depth: "truecolor",
		pair,
	};
}

interface ResolvedStyleCapabilities {
	readonly modifiersEnabled: boolean;
	readonly colorDepth: ColorDepth;
	readonly colorsEnabled: boolean;
}

function applyChain(
	text: StyleInput,
	steps: ReadonlyArray<ChainStep>,
	fixed: ResolvedStyleCapabilities | undefined,
): string {
	// Defensive: nullish in → nullish out, never crash. JS callers passing
	// `undefined` previously hit `text.includes` and threw a TypeError; we
	// follow ansis here and return "".
	if (text === null || text === undefined) {
		return "";
	}
	let result = String(text);
	if (result === "") {
		return result;
	}

	// The default instance follows the terminal on every call. Only fg/bg need its depth.
	let colorDepth = fixed?.colorDepth;
	let colorsEnabled = fixed?.colorsEnabled;
	let modifiersEnabled = fixed?.modifiersEnabled;
	for (let i = steps.length - 1; i >= 0; i--) {
		const step = steps[i];
		if (step === undefined) {
			continue;
		}
		if (step.kind !== "named") {
			colorDepth ??= resolveColorDepth();
			colorsEnabled = colorDepth !== "none";
			if (colorsEnabled) {
				result = applyStyle(result, stepPair(step, colorDepth));
			}
			continue;
		}
		// NO_COLOR can disable colors alone, but enabled colors always imply modifiers.
		const enabled = isModifierName(step.name)
			? (modifiersEnabled ??= colorsEnabled || resolveModifierCapability())
			: (colorsEnabled ??= resolveColorCapability());
		if (enabled) {
			result = applyStyle(result, styleMethodPairs[step.name]);
		}
	}

	return result;
}

const chainSteps = /* @__PURE__ */ Symbol("crust.style.steps");
type ChainFunction = ChainableStyleFn & { readonly [chainSteps]: ReadonlyArray<ChainStep> };

function buildChainableStyleFactory(fixed: ResolvedStyleCapabilities | undefined) {
	// Bounded so long-running TUI processes styling unbounded user colors cannot
	// grow the cache forever. Map insertion order gives FIFO eviction for free;
	// evicted chains rebuild lazily and already-held references keep working.
	const cache = new Map<string, ChainableStyleFn>();

	const pairDepth = fixed?.colorDepth ?? "truecolor";

	// Chain methods live on one shared prototype instead of being defined on every
	// chain function: the default instance builds ~40 chains at import, and
	// per-function properties made importing @crustjs/style cost ~25M instructions.
	const chainPrototype = { __proto__: Function.prototype };
	for (const name of styleMethodNames) {
		Object.defineProperty(chainPrototype, name, {
			enumerable: true,
			get(this: ChainFunction) {
				return createChainableStyle([...this[chainSteps], { kind: "named", name }]);
			},
		});
	}
	for (const kind of dynamicColorKinds) {
		Object.defineProperty(chainPrototype, kind, {
			enumerable: true,
			get(this: ChainFunction) {
				const steps = this[chainSteps];
				return (input: ColorInput): ChainableStyleFn =>
					createChainableStyle([...steps, colorStep(kind, input)]);
			},
		});
	}

	function createChainableStyle(steps: ReadonlyArray<ChainStep>): ChainableStyleFn {
		const key = steps.map((step) => (step.kind === "named" ? step.name : step.key)).join("|");
		const cached = cache.get(key);
		if (cached) {
			return cached;
		}

		// Dispatcher: handles three call shapes
		//   chain(text)                          — direct
		//   chain`tagged ${value} template`      — tagged template
		//   chain(undefined | null)               — defensive (returns "")
		// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the chain methods come from `chainPrototype` through `Object.setPrototypeOf` below, which TypeScript cannot type; `open` and `close` are attached below too.
		const styleFn = ((first?: StyleInput | TemplateStringsArray, ...rest: Array<unknown>) =>
			applyChain(callText(first, rest), steps, fixed)) as ChainableStyleFn;

		for (const oldest of cache.keys()) {
			if (cache.size < 1024) {
				break;
			}
			cache.delete(oldest);
		}
		cache.set(key, styleFn);

		// `open` / `close` let a chain double as an `AnsiPair`. Composition rule: open
		// in declaration order, close in reverse, matching what `applyChain` emits.
		// Own data properties, not prototype getters, so reads stay cheap and
		// `{ ...chain }` copies a plain pair; plain assignment keeps import cost flat.
		let open = "";
		let close = "";
		for (const step of steps) {
			const pair = stepPair(step, pairDepth);
			open += pair.open;
			close = pair.close + close;
		}
		Object.assign(styleFn, { open, close });
		Object.defineProperty(styleFn, chainSteps, { value: steps });
		Object.setPrototypeOf(styleFn, chainPrototype);
		return Object.freeze(styleFn);
	}

	return createChainableStyle;
}

function buildStyleMethods(
	createChainableStyle: (steps: ReadonlyArray<ChainStep>) => ChainableStyleFn,
): StyleMethodMap {
	return styleMethodRecord((name) => createChainableStyle([{ kind: "named", name }]));
}

function createStyleInstance(fixed?: ResolvedStyleCapabilities): StyleInstance {
	const createChainableStyle = buildChainableStyleFactory(fixed);
	const methods = buildStyleMethods(createChainableStyle);

	function dynamicColor(kind: (typeof dynamicColorKinds)[number]): StyleInstance["fg"] {
		function color(input: ColorInput): ChainableStyleFn;
		function color(text: string, input: ColorInput): string;
		function color(...args: [input: ColorInput] | [text: string, input: ColorInput]) {
			if (args.length === 1) {
				return createChainableStyle([colorStep(kind, args[0])]);
			}
			return paint(kind, args[0], args[1], fixed?.colorDepth ?? resolveColorDepth());
		}
		return color;
	}

	const instance: StyleInstance = {
		get enabled() {
			return fixed?.modifiersEnabled ?? resolveModifierCapability();
		},
		get colorsEnabled() {
			return fixed?.colorsEnabled ?? resolveColorCapability();
		},
		get colorDepth() {
			return fixed?.colorDepth ?? resolveColorDepth();
		},

		link(text, url, hyperlinkOptions) {
			return renderLink(
				text,
				url,
				hyperlinkOptions,
				fixed?.modifiersEnabled ?? resolveModifierCapability(),
			);
		},

		fg: dynamicColor("fg"),
		bg: dynamicColor("bg"),
		...methods,
	};

	return Object.freeze(instance);
}

/**
 * Create a configured style instance with mode-aware styling functions.
 *
 * The returned instance provides the full set of modifier, foreground color,
 * and background color functions. In `"never"` mode, all functions return
 * plain text without ANSI codes. In `"always"` mode, ANSI codes are always
 * emitted. In `"auto"` mode, color methods respect the TTY state of `output` (`process.stdout` without one),
 * `TERM=dumb`, and `NO_COLOR`, non-color modifiers (bold, italic, etc.)
 * follow TTY and `TERM=dumb` only, and `FORCE_COLOR`, when set, decides
 * unconditionally for both.
 *
 * @param options - Configuration options. Defaults to `{ mode: "auto" }`.
 * @returns A frozen {@link StyleInstance} with all styling functions.
 *
 * @example
 * ```ts
 * // Auto-detect terminal capabilities
 * const s = createStyle();
 * console.log(s.bold("hello"));
 *
 * // Force color output
 * const color = createStyle({ mode: "always" });
 * console.log(color.red("error"));
 * console.log(color.bold.red("critical"));
 *
 * // Disable all styling
 * const plain = createStyle({ mode: "never" });
 * console.log(plain.red("error")); // "error"
 *
 * // Deterministic testing
 * const test = createStyle({
 *   mode: "auto",
 *   output: { isTTY: true },
 *   overrides: { noColor: undefined },
 * });
 * ```
 */
export function createStyle(options?: StyleOptions): StyleInstance {
	const colorDepth = resolveColorDepth(options);
	const colorsEnabled = colorDepth !== "none";
	return createStyleInstance({
		colorDepth,
		colorsEnabled,
		modifiersEnabled: colorsEnabled || resolveModifierCapability(options),
	});
}

/**
 * Default style instance using `"auto"` mode.
 *
 * Emits color ANSI codes when stdout is a TTY, `TERM` is not `dumb`, and
 * `NO_COLOR` is not set. Non-color modifiers (bold, italic, etc.) follow TTY
 * and `TERM=dumb` only; `FORCE_COLOR`, when set, decides unconditionally for
 * both.
 * Import this for convenient access without explicit configuration.
 *
 * @example
 * ```ts
 * import { style } from "@crustjs/style";
 *
 * console.log(style.bold("hello"));
 * console.log(style.red("error"));
 * ```
 */
export const style: StyleInstance = /* @__PURE__ */ createStyleInstance();
