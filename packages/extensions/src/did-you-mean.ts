import { CrustError, defineExtension } from "@crustjs/core";
import type { ExtensionFactory } from "@crustjs/core";

/**
 * Adds the closest visible sibling to an unknown command's error message, and the closest
 * long flag to an unknown flag's. A name matches when it starts with the typed word or is
 * within two edits of it; an empty word matches nothing. It prints nothing: the error then
 * renders as any other, through Core's `Error:` line or the selected Renderer.
 */
export const didYouMean: ExtensionFactory = /* @__PURE__ */ (() =>
	defineExtension("crust:did-you-mean").factory((extension) =>
		extension.onError((error, context) => {
			if (!(error instanceof CrustError)) {
				return undefined;
			}
			// The suggestion search loads only on these error paths.
			if (error.is("COMMAND_NOT_FOUND")) {
				return (async () => {
					const { suggestCommand } = await import("./did-you-mean-report.ts");
					suggestCommand(error);
				})();
			}
			if (error.is("PARSE") && error.details?.reason === "unknown-flag") {
				return (async () => {
					const { suggestFlag } = await import("./did-you-mean-report.ts");
					suggestFlag(error, context.command);
				})();
			}
			return undefined;
		}),
	))();
