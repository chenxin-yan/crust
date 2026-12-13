import { artifactPath } from "@crustjs/core";
import type { BuildArtifacts, CommandSnapshot } from "@crustjs/core";
import { isListed } from "@crustjs/core/tooling";
import {
	INSTALLED_COMMAND_NAME_RULE,
	isInstalledCommandName,
} from "@crustjs/utils/installed-command-name";
import { isStringArray, parseJsonText } from "@crustjs/utils/json";
import type { JsonValue } from "@crustjs/utils/json";
import { commandSearchItem } from "@crustjs/utils/search";

type Entry = readonly [
	path: ReadonlyArray<string>,
	hasAction: boolean,
	description: string | null,
	otherNames: ReadonlyArray<string>,
	details: ReadonlyArray<string>,
];

function catalogPath(bin: string): string {
	return `search/v1-${bin}.json`;
}

/** Only the texts search indexes and the fields it returns, in tie-breaking order. */
function projectCatalog(root: CommandSnapshot): ReadonlyArray<Entry> {
	const entries: Array<Entry> = [];
	const visit = (command: CommandSnapshot, path: ReadonlyArray<string>) => {
		if (!isListed(command)) {
			return;
		}
		const { names, descriptions, details } = commandSearchItem(path, command);
		entries.push([
			path,
			command.hasAction,
			descriptions[0] ?? null,
			// The index scores sets of words. Store the path only once, even for the leaf name.
			names.filter((text): text is string => text !== undefined && !path.includes(text)),
			details.filter((text) => text !== undefined),
		]);
		for (const [name, sub] of Object.entries(command.subCommands)) {
			visit(sub, [...path, name]);
		}
	};
	visit(root, []);
	return entries;
}

export function buildSearchCatalog(snapshot: CommandSnapshot): BuildArtifacts {
	const bin = snapshot.meta.name;
	if (!isInstalledCommandName(bin)) {
		throw new Error(
			`Invalid search catalog name ${JSON.stringify(bin)}. Use ${INSTALLED_COMMAND_NAME_RULE}.`,
		);
	}
	return [{ path: catalogPath(bin), content: JSON.stringify(projectCatalog(snapshot)) }];
}

function isEntry(row: JsonValue): row is Entry {
	return (
		Array.isArray(row) &&
		row.length === 5 &&
		isStringArray(row[0]) &&
		typeof row[1] === "boolean" &&
		(row[2] === null || typeof row[2] === "string") &&
		isStringArray(row[3]) &&
		isStringArray(row[4])
	);
}

export function searchCatalog(root: CommandSnapshot | string): ReadonlyArray<Entry> {
	if (typeof root !== "string") {
		return projectCatalog(root);
	}
	const path = artifactPath(catalogPath(root));
	try {
		const entries = parseJsonText(process.getBuiltinModule("node:fs").readFileSync(path, "utf8"));
		if (!Array.isArray(entries) || !entries.every(isEntry) || entries[0]?.[3][0] !== root) {
			throw new Error("Invalid search catalog");
		}
		return entries;
	} catch (error) {
		throw new Error(
			`Cannot read the search catalog at "${path}". Reinstall the CLI or run \`crust build\` again.`,
			{ cause: error },
		);
	}
}
