import { defineExtension } from "../api/extension.ts";
import type { ExtensionContext, ExtensionFactory } from "../api/extension.ts";
import { CrustError } from "../errors.ts";
import type { NoKeys } from "../types.ts";

const NO_COLOR = "crust:no-color";

// Overlapping execute() calls share process.env, so per-run snapshots would
// capture each other's temporary overrides and restores would race. Instead,
// the first active run captures the ambient values and the last one out
// restores them.
let activeRuns = 0;
let activeFlag: boolean | undefined;
let baseForceColor: string | undefined;
let baseNoColor: string | undefined;

const colorFlags = {
	color: {
		type: "boolean",
		negatable: true,
		description: "Enable colored output (--no-color to disable it)",
	},
} as const;

/** Set the color variables for `--color` (`true`) or `--no-color` (`false`); returns their restore. */
function applyColorFlag(flagValue: boolean): () => void {
	if (activeRuns > 0 && activeFlag !== flagValue) {
		throw new CrustError(
			"DEFINITION",
			"noColor: cannot start a --color run while a --no-color run is in flight (or vice versa); opposing overlapping runs share process.env",
			{ subject: "extension", name: NO_COLOR, reason: "opposing-overlap" },
		);
	}
	activeFlag = flagValue;

	if (activeRuns === 0) {
		baseForceColor = process.env.FORCE_COLOR;
		baseNoColor = process.env.NO_COLOR;
	}
	activeRuns++;

	if (flagValue) {
		delete process.env.NO_COLOR;
		process.env.FORCE_COLOR = "3";
	} else {
		delete process.env.FORCE_COLOR;
		process.env.NO_COLOR = "1";
	}
	return () => {
		activeRuns--;
		if (activeRuns > 0) {
			return;
		}
		activeFlag = undefined;
		if (baseForceColor === undefined) {
			delete process.env.FORCE_COLOR;
		} else {
			process.env.FORCE_COLOR = baseForceColor;
		}
		if (baseNoColor === undefined) {
			delete process.env.NO_COLOR;
		} else {
			process.env.NO_COLOR = baseNoColor;
		}
	};
}

/**
 * Invocations whose setup applied their flag until its cleanup restores it, or refused it: what
 * prints for a failure then needs no flag applied again, or refused twice.
 */
const setUp = /* @__PURE__ */ new WeakSet<ExtensionContext>();

/**
 * Scope FORCE_COLOR and NO_COLOR to the invocation and its children. `--color` forces
 * truecolor; `--no-color` leaves non-color modifiers and links to TTY detection.
 * Overlapping invocations can share a setting but cannot request opposite settings.
 */
export const noColor: ExtensionFactory<
	[],
	NoKeys,
	[],
	{ global: typeof colorFlags },
	[],
	never,
	NoKeys,
	NoKeys,
	typeof NO_COLOR,
	"root"
> = /* @__PURE__ */ (() =>
	defineExtension(NO_COLOR, { scope: "root" }).factory((extension) =>
		extension
			.globalFlags(colorFlags)
			// A setup, so the variables apply before any flag handler renders.
			.setup((context) => {
				const flagValue = context.flags.color;
				if (flagValue !== true && flagValue !== false) {
					return;
				}
				setUp.add(context);
				const restore = applyColorFlag(flagValue);
				context.defer(() => {
					setUp.delete(context);
					restore();
				});
			})
			// Routing or reading argv failed, an earlier setup threw, or the failure came after cleanup
			// restored the variables: what prints follows the typed flag too.
			.onError((_error, context) => {
				const flagValue = context.flags.color;
				if (
					setUp.has(context) ||
					context.input.sources.flags.color !== "argv" ||
					(flagValue !== true && flagValue !== false)
				) {
					return;
				}
				try {
					context.defer(applyColorFlag(flagValue));
				} catch {
					// An opposing run is in flight: the failure prints in the colors the environment has.
				}
			}),
	))();
