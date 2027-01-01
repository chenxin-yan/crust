import { BUILD_OUT_DIR_ENV } from "@crustjs/utils/artifacts";

import type { BuildReport, ExtensionData, ExtensionScope } from "../api/extension.ts";
import type { OutputStream } from "../types.ts";
import type { AnyCommandDefinition } from "./crust.ts";
import { buildExtensionTree } from "./invocation.ts";
import { outputStream } from "./io.ts";
import { commandDefinitionInternal } from "./node.ts";
import type { CommandNode } from "./node.ts";
import { snapshotCommand } from "./snapshot.ts";

function normalizeArtifactPath(path: string): string {
	const { posix, win32 } = process.getBuiltinModule("node:path");
	const normalized = posix.normalize(path.replaceAll("\\", "/"));
	const drivePrefix = /^[A-Za-z]:/;
	if (
		posix.isAbsolute(normalized) ||
		win32.isAbsolute(path) ||
		win32.isAbsolute(normalized) ||
		drivePrefix.test(path) ||
		drivePrefix.test(normalized)
	) {
		throw new Error(`Artifact path "${path}" must be relative to outDir.`);
	}
	if (normalized === ".." || normalized.startsWith("../")) {
		throw new Error(`Artifact path "${path}" escapes outDir.`);
	}
	if (normalized === "." || normalized === "./") {
		throw new Error(`Artifact path "${path}" must name a file inside outDir.`);
	}
	return normalized;
}

/**
 * Writes which file defines each command, as `defineCommand()` recorded it, beside the snapshot
 * (`command-sources.json`): the build prints its command tree from it.
 */
async function writeCommandSources(root: CommandNode, dir: string): Promise<void> {
	const { writeFile } = process.getBuiltinModule("node:fs/promises");
	const pathModule = process.getBuiltinModule("node:path");
	const sources: Array<{ path: Array<string>; file: string }> = [];
	const walk = (node: CommandNode, path: Array<string>): void => {
		for (const entry of node.children.byName.values()) {
			const at = [...path, entry.name];
			const file = entry.definition[commandDefinitionInternal].source;
			if (file !== undefined) {
				sources.push({ path: at, file });
			}
			walk(node.children.resolve(entry), at);
		}
	};
	walk(root, []);
	await writeFile(pathModule.join(dir, "command-sources.json"), JSON.stringify(sources));
}

/** One hook call per placement, even when a shared definition occurs under two names. */
function* buildHooks(
	node: CommandNode,
	scope: ExtensionScope,
): Generator<{
	extension: ExtensionData;
	scope: ExtensionScope;
}> {
	for (const extension of node.extensions) {
		yield { extension, scope };
	}
	for (const entry of node.children.byName.values()) {
		const snapshot = scope.command.subCommands[entry.name];
		if (snapshot) {
			yield* buildHooks(
				node.children.resolve(entry),
				Object.freeze({
					path: Object.freeze<[string, ...Array<string>]>([...scope.path, entry.name]),
					command: snapshot,
				}),
			);
		}
	}
}

/** Write the Command Snapshot and, when a build output directory is set, Extension artifacts and the Build Report. */
export async function writeSnapshotProtocol(
	definition: AnyCommandDefinition,
	snapshotPath: string,
	stderr: OutputStream,
): Promise<void> {
	const { mkdir, writeFile } = process.getBuiltinModule("node:fs/promises");
	const pathModule = process.getBuiltinModule("node:path");
	const { rootNode } = buildExtensionTree(definition);
	// Every build hook sees this one snapshot, so no section may read a file a build hook writes.
	const snapshot = snapshotCommand(rootNode);
	// On failure the parent uses all of this subprocess's stderr as the error message.
	const notes: Array<string | Uint8Array> = [];
	const buildStderr = outputStream(stderr, (chunk) => {
		notes.push(typeof chunk === "string" ? chunk : Buffer.from(chunk));
	});
	const buildOutDir = process.env[BUILD_OUT_DIR_ENV];
	if (buildOutDir) {
		const extensions: Array<BuildReport["extensions"][number]> = [];
		// Keyed case-insensitively: the tree may land on a case-insensitive filesystem
		// where `Config.json` and `config.json` are one file and the second write wins.
		const owners = new Map<
			string,
			{ extension: ExtensionData; path: string; bytes: Buffer; lastScope: ExtensionScope }
		>();
		const rootScope = Object.freeze({
			path: Object.freeze<[string]>([rootNode.meta.name]),
			command: snapshot,
		});
		for (const { extension, scope } of buildHooks(rootNode, rootScope)) {
			if (!extension.build) {
				continue;
			}
			try {
				const artifacts = await extension.build({ snapshot, scope, stderr: buildStderr });
				// Every path is checked before any file is written, so a rejected hook leaves nothing behind.
				const files = artifacts
					.map((file) => {
						const path = normalizeArtifactPath(file.path);
						const key = path.toLowerCase();
						const bytes = Buffer.from(file.content);
						const previous = owners.get(key);
						// A repeated placement can share a file, not override one. Duplicates
						// inside one hook result still indicate a malformed contribution.
						if (
							previous?.extension === extension &&
							previous.lastScope !== scope &&
							previous.path === path &&
							previous.bytes.equals(bytes)
						) {
							// Sharing claims the path for this result too. A second entry must collide.
							previous.lastScope = scope;
							return undefined;
						}
						// A file and a directory cannot share a name, so an ancestor or descendant
						// of an owned path collides just like an equal one.
						for (const [ownedKey, owner] of owners) {
							if (
								ownedKey === key ||
								ownedKey.startsWith(`${key}/`) ||
								key.startsWith(`${ownedKey}/`)
							) {
								throw new Error(
									`Artifact path "${path}" collides with "${owner.path}" produced by Extension "${owner.extension.id}".`,
								);
							}
						}
						owners.set(key, { extension, path, bytes, lastScope: scope });
						return { path, content: bytes };
					})
					.filter((file) => file !== undefined);
				for (const file of files) {
					const target = pathModule.join(buildOutDir, file.path);
					await mkdir(pathModule.dirname(target), { recursive: true });
					await writeFile(target, file.content);
				}
				extensions.push({ id: extension.id, files: files.map((file) => file.path) });
			} catch (error) {
				const message = error instanceof Error ? error.message : String(error);
				throw new Error(`Extension "${extension.id}" build failed: ${message}`, {
					cause: error,
				});
			}
		}
		await writeFile(
			pathModule.join(pathModule.dirname(snapshotPath), "build-report.json"),
			JSON.stringify({ extensions } satisfies BuildReport),
		);
	}
	let json: string;
	try {
		json = JSON.stringify(snapshot);
	} catch (error) {
		const message = error instanceof Error ? error.message : String(error);
		throw new Error(
			`The Command Snapshot cannot be written as JSON: ${message}\nA default, or a definition key an Extension owns, holds a value JSON cannot carry, such as a BigInt or a cyclic object.`,
			{ cause: error },
		);
	}
	await writeFile(snapshotPath, json);
	await writeCommandSources(rootNode, pathModule.dirname(snapshotPath));
	for (const note of notes) {
		stderr.write(note);
	}
}
