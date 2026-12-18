import { artifactPath } from "@crustjs/utils/artifacts";
import { isErrnoException } from "@crustjs/utils/error";

import type { BuildArtifacts } from "../api/extension.ts";
import type { CommandSnapshot } from "../command/snapshot.ts";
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

/** Read only the selected shell, or prepare the live tree once when writing all four. */
export function completionFile(
	root: () => CommandSnapshot,
	options: CompletionOptions,
	entry?: string,
): (shell: CompletionShell) => { path: string; content: string } {
	let prepared: ReturnType<typeof prepareRender> | undefined;
	return (shell) => {
		if (typeof __CRUST_ENTRY__ !== "undefined" && entry !== undefined) {
			const path = SHELL_FILENAMES[shell](entry);
			try {
				const content = process
					.getBuiltinModule("node:fs")
					.readFileSync(artifactPath(`completions/${path}`), "utf8");
				return { path, content };
			} catch (error) {
				// npm omits some valid script names, including ones ending in .orig.
				if (!isErrnoException(error) || error.code !== "ENOENT") {
					throw error;
				}
			}
		}
		const { spec, binName, version, command } = (prepared ??= prepareRender(root(), options));
		return {
			path: SHELL_FILENAMES[shell](binName),
			content: SHELL_RENDERERS[shell](spec, binName, version, command),
		};
	};
}

/** Write every supported shell's drop-in file into `outputDir`, an absolute path. */
export async function writeCompletionFiles(
	outputDir: string,
	files: BuildArtifacts,
): Promise<void> {
	const { lstat, mkdir, open, rename, rm } = process.getBuiltinModule("node:fs/promises");
	const pathModule = process.getBuiltinModule("node:path");
	const { getSystemErrorMessage } = process.getBuiltinModule("node:util");
	await mkdir(outputDir, { recursive: true });
	for (const file of files) {
		const path = pathModule.join(outputDir, file.path);
		// A new file renamed over the entry replaces a link there instead of writing to its target.
		// Its name stays short whatever the entry's, so it fits the filename length limit too.
		const tempPath = pathModule.join(outputDir, `.${crypto.randomUUID()}.tmp`);
		// The file it replaces keeps its permissions, as one written in place would. Created with
		// them, the new file is never open to more readers than the old one, even before the chmod.
		const existing = await lstat(path).catch((error: unknown) => {
			if (isErrnoException(error) && error.code === "ENOENT") {
				return undefined;
			}
			throw error;
		});
		const mode = existing?.isFile() ? existing.mode & 0o777 : undefined;
		try {
			const handle = await open(tempPath, "wx", mode);
			try {
				if (mode !== undefined) {
					// Undoes the umask, which `open` applies.
					await handle.chmod(mode);
				}
				await handle.writeFile(file.content);
			} finally {
				await handle.close();
			}
			await rename(tempPath, path);
		} catch (error) {
			await rm(tempPath, { force: true });
			// The system's message names the temporary file, which is gone; name the one asked for.
			const reason =
				isErrnoException(error) && error.errno !== undefined
					? getSystemErrorMessage(error.errno)
					: String(error);
			throw new Error(`Cannot write ${path}: ${reason}`, { cause: error });
		}
	}
}
