import { CrustError, defineExtension } from "@crustjs/core";
import type { ExtensionFactory } from "@crustjs/core";

import { renderHelp } from "./help.ts";
import { jsonRequested } from "./json.ts";
import { withTypedColorFlag } from "./no-color.ts";

export interface DidYouMeanOptions {
	/**
	 * Presentation mode for command-not-found errors.
	 *
	 * `"error"` writes the message and visible commands to stderr. `"help"`
	 * writes the message and parent command help to stdout.
	 *
	 * @default "error"
	 */
	mode?: "error" | "help" | undefined;
}

/**
 * Presents an unknown command with the closest visible sibling, and adds the closest
 * long flag to an unknown-flag error's message. A name matches when it starts with the
 * typed word or is within two edits of it; an empty word matches nothing.
 */
export const didYouMean: ExtensionFactory<[options?: DidYouMeanOptions]> =
	/* @__PURE__ */ defineExtension("crust:did-you-mean").factory((extension, options = {}) => {
		const mode = options.mode ?? "error";

		return extension.onError(async (error, context) => {
			if (!(error instanceof CrustError)) {
				return undefined;
			}
			if (error.is("COMMAND_NOT_FOUND")) {
				// The suggestion search and help renderer load only on this error path.
				const { reportUnknownCommand, suggestCommand } = await import("./did-you-mean-report.ts");
				if (jsonRequested(context)) {
					// json() prints it, so the suggestion goes into the message, as for flags.
					suggestCommand(error);
					return undefined;
				}
				return () =>
					reportUnknownCommand(
						error,
						context,
						mode === "help"
							? (command, path) =>
									withTypedColorFlag(context, () =>
										renderHelp(command, path, {
											columns: context.stdout.columns,
											output: context.stdout,
										}),
									)
							: undefined,
					);
			}
			if (error.is("PARSE") && error.details?.reason === "unknown-flag") {
				const { suggestFlag } = await import("./did-you-mean-report.ts");
				suggestFlag(error, context.command);
			}
			return undefined;
		});
	});
