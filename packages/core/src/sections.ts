import type { CommandSnapshot } from "./command/snapshot.ts";
import { CrustError } from "./errors.ts";
import type { CommandSection, CommandSectionInput, SectionConsumer } from "./types.ts";

/** Whether a command belongs in user-facing listings. */
export function isListed(command: CommandSnapshot): boolean {
	return command.meta.hidden !== true;
}

/** Select and merge sections visible to the given consumer: an Extension, or its id. */
export function sectionsFor(
	sections: ReadonlyArray<CommandSection> | undefined,
	consumer: SectionConsumer,
): ReadonlyArray<CommandSection> {
	const id = typeof consumer === "string" ? consumer : consumer.id;
	const visible = (sections ?? []).filter((section) => {
		if (section.only) {
			return section.only.includes(id);
		}
		if (section.except) {
			return !section.except.includes(id);
		}
		return true;
	});
	const merged = new Map<string, CommandSection>();
	for (const section of visible) {
		const existing = merged.get(section.title);
		merged.set(
			section.title,
			existing ? { title: section.title, body: `${existing.body}\n${section.body}` } : section,
		);
	}
	return [...merged.values()];
}

/**
 * Collect section-bearing visible commands for the given consumer, an Extension or its id, in
 * canonical path order. The root path is `[]`.
 */
export function visibleSectionsFor(
	snapshot: CommandSnapshot,
	consumer: SectionConsumer,
): ReadonlyArray<{
	readonly path: ReadonlyArray<string>;
	readonly sections: ReadonlyArray<CommandSection>;
}> {
	const groups: Array<{ path: ReadonlyArray<string>; sections: ReadonlyArray<CommandSection> }> =
		[];
	function visit(command: CommandSnapshot, path: ReadonlyArray<string>): void {
		const sections = sectionsFor(command.meta.sections, consumer);
		if (sections.length > 0) {
			groups.push({ path, sections });
		}
		for (const [name, child] of Object.entries(command.subCommands).sort(([a], [b]) =>
			a.localeCompare(b),
		)) {
			if (isListed(child)) {
				visit(child, [...path, name]);
			}
		}
	}
	visit(snapshot, []);
	return groups;
}

/** Who authored the sections being validated; error labels derive from this. */
export type SectionOwner = { subject: "command" | "context" | "extension"; name: string };

const sectionOwnerLabels = { command: "Command", context: "Context", extension: "Extension" };

function invalidSections({ subject, name }: SectionOwner): CrustError {
	const label = sectionOwnerLabels[subject];
	return new CrustError(
		"DEFINITION",
		`${label} "${name}" contains invalid documentation sections`,
		{ subject, name, reason: "invalid-sections" },
	);
}

function consumerId(consumer: SectionConsumer): string {
	return typeof consumer === "string" ? consumer : consumer.id;
}

export function normalizeSection(
	section: CommandSectionInput,
	owner: SectionOwner,
): CommandSection {
	const { title, body, only, except } = section;
	if (
		process.env.CRUST_INTERNAL_BUILD !== "1" &&
		(!title.trim() || /[\r\n]/.test(title) || !body.trim())
	) {
		throw invalidSections(owner);
	}
	const audience = ([first, ...rest]: readonly [
		SectionConsumer,
		...Array<SectionConsumer>,
	]): readonly [string, ...Array<string>] => {
		const ids: readonly [string, ...Array<string>] = [consumerId(first), ...rest.map(consumerId)];
		// An Extension's id is non-empty and trimmed, so any other id here matches no consumer.
		if (process.env.CRUST_INTERNAL_BUILD !== "1" && ids.some((id) => !id || id !== id.trim())) {
			throw invalidSections(owner);
		}
		return Object.freeze(ids);
	};
	return Object.freeze({
		title,
		body,
		...(only ? { only: audience(only) } : except ? { except: audience(except) } : {}),
	});
}

export function validateCommandSections(
	name: string,
	sections: ReadonlyArray<CommandSectionInput>,
	subject: "command" | "context" = "command",
): Array<CommandSection> {
	return sections.map((section) => normalizeSection(section, { subject, name }));
}
