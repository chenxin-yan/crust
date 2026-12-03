import type { AnyContextInstance } from "../api/context.ts";
import type { ExtensionData } from "../api/extension.ts";
import { CrustError } from "../errors.ts";
import { normalizeSection } from "../sections.ts";
import type { SectionOwner } from "../sections.ts";
import type { AnyCommandDefinition } from "./crust.ts";
import type { CommandNode } from "./node.ts";
import { contributeSection, createSnapshotProjector } from "./snapshot.ts";

export type MaterializeCommandDefinition = (
	definition: AnyCommandDefinition,
	parent: CommandNode,
	extensionId?: string,
) => CommandNode;

function contributionTarget(
	root: CommandNode,
	command: ReadonlyArray<string>,
	extension: ExtensionData,
): CommandNode {
	let target = root;
	for (const segment of command) {
		// hasOwn: plain-object lookup would resolve inherited keys like "constructor"
		const next = Object.hasOwn(target.subCommands, segment)
			? target.subCommands[segment]
			: undefined;
		if (process.env.CRUST_INTERNAL_BUILD !== "1" && !next) {
			throw new CrustError(
				"DEFINITION",
				`Extension "${extension.id}" section target "${command.join(" ")}" is not a canonical command path`,
				{
					subject: "extension",
					name: extension.id,
					reason: "invalid-section-path",
				},
			);
		}
		// oxlint-disable-next-line typescript/no-non-null-assertion -- Source and validated builds reject an unresolved segment above; shipped code deliberately trusts the authored canonical path and compiles out that check.
		target = next!;
	}
	return target;
}

/**
 * Evaluate Extension section callbacks and record their contributions beside the
 * target nodes. Callbacks share one lazily projected authored snapshot, so each
 * builds only the commands it reads and none sees Extension sections.
 */
export function applyExtensionSections(
	root: CommandNode,
	extensions: ReadonlyArray<ExtensionData>,
): void {
	if (!extensions.some((extension) => extension.sections !== undefined)) {
		return;
	}
	const authored = createSnapshotProjector(root, true)(root);
	for (const extension of extensions) {
		if (!extension.sections) {
			continue;
		}
		const owner: SectionOwner = { subject: "extension", name: extension.id };
		for (const contribution of extension.sections(authored)) {
			const section = normalizeSection(contribution, owner);
			contributeSection(contributionTarget(root, contribution.command, extension), section);
		}
	}
}

/** An Extension-provided Context and its Extension's registration position. */
export interface ExtensionProvider {
	readonly instance: AnyContextInstance;
	readonly position: number;
	readonly extension: string;
}
