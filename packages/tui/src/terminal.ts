import { getTerminalIO } from "@crustjs/utils/terminal";

/** Thrown when interaction is disabled or stdin/stdout is not a TTY. Match with `error.name === "NonInteractiveError"` (same convention as `@crustjs/prompts`). */
export class NonInteractiveError extends Error {
	override readonly name = "NonInteractiveError";
	/** Printed by `json()` and MCP, as for `@crustjs/prompts`' `NonInteractiveError`. */
	readonly code = "NON_INTERACTIVE";

	constructor(message = "TUI requires an interactive terminal (TTY).") {
		super(message);
	}
}

type Stream = { readonly isTTY?: boolean | undefined };

export function requireTerminal(input?: Stream, output?: Stream): void {
	if (getTerminalIO()?.interactive === false) {
		throw new NonInteractiveError("TUI interaction is disabled for this invocation.");
	}
	// oxlint-disable-next-line crust/no-process-is-tty -- the selected renderer reads these streams.
	if (!(input ?? process.stdin).isTTY || !(output ?? process.stdout).isTTY) {
		throw new NonInteractiveError();
	}
}
