import { definingOf } from "../api/context-keys.ts";
import { resultHandlers } from "../api/extension-keys.ts";
import type { ResultHandler } from "../api/extension-keys.ts";
import { defineExtension } from "../api/extension.ts";
import type { ExtensionFactory } from "../api/extension.ts";
import type { NoKeys } from "../types.ts";

const ID = "crust:on-result";

/**
 * Set a default exit code for completed actions and optionally return a fallback printer.
 * An explicit action status wins, including zero. A result Renderer or the command's
 * `.print()` skips the printer, not the handler. Register once per application.
 */
export const onResult: ExtensionFactory<
	[handler: ResultHandler],
	NoKeys,
	[],
	NoKeys,
	[],
	never,
	NoKeys,
	NoKeys,
	typeof ID
> = /* @__PURE__ */ Object.assign(
	(handler: ResultHandler) => {
		const extension = defineExtension(ID);
		resultHandlers.set(definingOf(extension), handler);
		return extension;
	},
	{ id: ID } as const,
);
