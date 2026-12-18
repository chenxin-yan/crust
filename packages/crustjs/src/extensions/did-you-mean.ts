import { defineExtension } from "../api/extension.ts";
import type { ExtensionFactory } from "../api/extension.ts";
import { CrustError } from "../errors.ts";

/**
 * Adds the closest visible sibling to an unknown command's error message, and the closest
 * long flag to an unknown flag's. A name matches when it starts with the typed word or is
 * within two edits of it; an empty word matches nothing. It prints nothing: the error then
 * renders as any other, through Core's `Error:` line or the selected Renderer.
 */
export const didYouMean: ExtensionFactory = /* @__PURE__ */ (() =>
	defineExtension("crust:did-you-mean").factory((extension) =>
		extension.onError(async (error, context) => {
			if (!(error instanceof CrustError)) {
				return;
			}
			// The suggestion search loads only on these error paths.
			if (error.is("COMMAND_NOT_FOUND")) {
				const { suggestCommand } = await import("./did-you-mean-report.ts");
				suggestCommand(error);
			} else if (error.is("PARSE") && error.details?.reason === "unknown-flag") {
				const { suggestFlag } = await import("./did-you-mean-report.ts");
				suggestFlag(error, context.command);
			}
		}),
	))();
