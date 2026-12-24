import { defineContext } from "../api/context.ts";
import type { ContextInstance } from "../api/context.ts";
import { defineExtension } from "../api/extension.ts";
import type { ExtensionFactory } from "../api/extension.ts";
import type { NoKeys } from "../types.ts";

const CONFIRMATION = "crust:confirmation";

const yesFlags = {
	yes: {
		type: "boolean",
		short: "y",
		description: "Confirm without asking",
	},
} as const;

/** Asks the user to confirm `message`; resolves when confirmed, throws otherwise. */
type Confirm = (message: string) => Promise<void>;

/** Confirmation was needed without `--yes` where no confirmation prompt can be shown. */
export class ConfirmationRequiredError extends Error {
	override name = "ConfirmationRequiredError";
	/** Printed by `json()` and MCP, so an agent can tell this failure from others without reading the message. */
	readonly code = "CONFIRMATION_REQUIRED";

	constructor(message: string) {
		super(`Confirmation required: ${message} Pass --yes to confirm.`);
	}
}

const confirmContext = /* @__PURE__ */ (() =>
	defineContext("confirm")
		.flags(yesFlags)
		.setup(({ flags }): Confirm => async (message) => {
			if (flags.yes === true) {
				return;
			}
			const confirmed = await (
				await import("./confirmation-prompt.ts")
			).promptConfirmation(message);
			if (confirmed === undefined) {
				throw new ConfirmationRequiredError(message);
			}
			if (!confirmed) {
				throw new Error(`Not confirmed: ${message} Nothing was changed.`);
			}
		}))();

/**
 * Provides the `confirm` Context, which owns the `--yes` (`-y`) flag. Commands that
 * `.use(confirmation)` await `ctx.confirm` for the function, then await it with the
 * message before a destructive change.
 */
export const confirmation: ExtensionFactory<
	[],
	NoKeys,
	readonly [ContextInstance<"confirm", Confirm, typeof yesFlags, NoKeys>],
	NoKeys,
	[],
	never,
	NoKeys,
	NoKeys,
	typeof CONFIRMATION
> = /* @__PURE__ */ (() =>
	defineExtension(CONFIRMATION).factory((extension) => extension.provide(confirmContext())))();
