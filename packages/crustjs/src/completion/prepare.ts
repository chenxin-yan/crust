import type { CommandSnapshot } from "../command/snapshot.ts";
import { CrustError } from "../errors.ts";
import { assertSafeBinName, sanitizeFreeText } from "./escape.ts";
import type { CompletionOptions } from "./index.ts";
import type { CompletionCommand } from "./spec.ts";
import { walkCommand } from "./walker.ts";

/** What a shell's template renders a script from. */
interface PreparedRender {
	readonly spec: CompletionCommand;
	readonly binName: string;
	readonly version: string;
	readonly command: string;
}

export function prepareRender(root: CommandSnapshot, options: CompletionOptions): PreparedRender {
	// Validate the root name before emitting anything so misconfigured CLIs fail loudly.
	// The walker also re-validates command/flag identifiers when it builds the spec.
	const binName = assertSafeBinName(root.meta.name);
	const version = options.version ?? root.meta.version;
	if (version === undefined) {
		throw new CrustError(
			"DEFINITION",
			"The completion extension requires a version in defineCommand(name, { version }) or completion({ version })",
		);
	}
	// `version` flows into header comments only; strip control characters so it
	// cannot break out of the comment line in the emitted script.
	return {
		spec: walkCommand(root),
		binName,
		version: sanitizeFreeText(version),
		command: options.commandName ?? "completion",
	};
}
