import type { BuildArtifacts, CommandSnapshot } from "@crustjs/core";

import type { CompletionOptions, CompletionShell } from "./index.ts";
import { prepareRender } from "./prepare.ts";
import { renderBash } from "./templates/bash.ts";
import { renderFish } from "./templates/fish.ts";
import { renderPowerShell } from "./templates/powershell.ts";
import { renderZsh } from "./templates/zsh.ts";

/** Filename convention for each shell's drop-in completion file. */
const SHELL_FILENAMES = {
	// bash-completion expects the file named exactly after the command
	// (no extension) under
	// `~/.local/share/bash-completion/completions/`.
	bash: (binName) => binName,
	// zsh's `compinit` autoloads files named `_<command>` from $fpath.
	zsh: (binName) => `_${binName}`,
	// fish auto-loads `~/.config/fish/completions/<command>.fish`.
	fish: (binName) => `${binName}.fish`,
	// PowerShell autoloads no completion files; `$PROFILE` dot-sources the script.
	powershell: (binName) => `${binName}.ps1`,
} satisfies Record<CompletionShell, (binName: string) => string>;

const SHELL_RENDERERS = {
	bash: renderBash,
	zsh: renderZsh,
	fish: renderFish,
	powershell: renderPowerShell,
} satisfies Record<CompletionShell, typeof renderBash>;

/** Every supported shell's drop-in file, named by its autoload convention. */
export function renderCompletionFiles(
	root: CommandSnapshot,
	options: CompletionOptions,
	shells: ReadonlyArray<CompletionShell>,
): BuildArtifacts {
	const { spec, binName, version, command } = prepareRender(root, options);
	return shells.map((shell) => ({
		path: SHELL_FILENAMES[shell](binName),
		content: SHELL_RENDERERS[shell](spec, binName, version, command),
	}));
}

export function renderCompletionScript(
	shell: CompletionShell,
	root: CommandSnapshot,
	options: CompletionOptions = {},
): string {
	const { spec, binName, version, command } = prepareRender(root, options);
	return SHELL_RENDERERS[shell](spec, binName, version, command);
}

/** Write every supported shell's drop-in file into `outputDir`, an absolute path. */
export async function writeCompletionFiles(
	outputDir: string,
	root: CommandSnapshot,
	options: CompletionOptions,
	shells: ReadonlyArray<CompletionShell>,
): Promise<void> {
	const { lstat, mkdir, open, rename, rm } = process.getBuiltinModule("node:fs/promises");
	const { join } = process.getBuiltinModule("node:path");
	const files = renderCompletionFiles(root, options, shells);
	await mkdir(outputDir, { recursive: true });
	for (const file of files) {
		const path = join(outputDir, file.path);
		// A new file renamed over the entry replaces a link there instead of writing to its target.
		// Its name stays short whatever the entry's, so it fits the filename length limit too.
		const tempPath = join(outputDir, `.${crypto.randomUUID()}.tmp`);
		const handle = await open(tempPath, "wx");
		try {
			try {
				// The file it replaces keeps its permissions, as one written in place would.
				const existing = await lstat(path).catch(() => undefined);
				if (existing?.isFile()) {
					await handle.chmod(existing.mode & 0o777);
				}
				await handle.writeFile(file.content);
			} finally {
				await handle.close();
			}
			await rename(tempPath, path);
		} catch (error) {
			await rm(tempPath, { force: true });
			throw error;
		}
	}
}
