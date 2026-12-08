import { readFileSync } from "node:fs";

import { isJsonObject, isStringArray, parseJsonText } from "@crustjs/utils/json";

/** The `notes` list the store file at `file` holds. */
export function readNotes(file: string): Array<string> {
	const document = parseJsonText(readFileSync(file, "utf8"));
	if (!isJsonObject(document) || !isStringArray(document.notes)) {
		throw new Error(`Expected a list of notes in ${file}`);
	}
	return document.notes;
}
