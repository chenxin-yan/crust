import { artifactPath, isSourceRun } from "@crustjs/utils/artifacts";
import { isJsonObject, parseJsonText } from "@crustjs/utils/json";
import type { JsonObject, JsonValue } from "@crustjs/utils/json";

import type { SpecDocument } from "./api-command.ts";

/** The file `crust build` writes the spec of a URL `spec` to, below the artifact directory `id`. */
export const BUILT_SPEC_FILE = "spec.json";

/**
 * JSONC text (JSON with comments and trailing commas) parsed as JSON, read as inspex reads it: a
 * leading byte order mark is skipped, and a line comment ends at CR or LF.
 */
function parseJsonc(text: string): JsonValue {
	const strings = /"(?:[^"\\]|\\.)*"/.source;
	const withoutComments = text
		.replace(/^\uFEFF/, "")
		.replaceAll(
			new RegExp(`(${strings})|//[^\\r\\n]*|/\\*[\\s\\S]*?\\*/`, "g"),
			(match, string?: string) => string ?? " ",
		);
	return parseJsonText(
		withoutComments.replaceAll(
			new RegExp(`(${strings})|,(?=\\s*[}\\]])`, "g"),
			(match, string?: string) => string ?? "",
		),
	);
}

/**
 * Reads the spec at `url`: the pinned file itself when running from source, else the plain JSON
 * copy `crust build` wrote to the artifact directory `id`.
 */
export function readSpec(url: URL, id: string): SpecDocument {
	// `crust build` defines `__CRUST_BUILT__` in a built CLI, which then drops the JSONC reader.
	return typeof __CRUST_BUILT__ === "undefined" && isSourceRun()
		? readObject(process.getBuiltinModule("node:url").fileURLToPath(url), parseJsonc)
		: readBuiltFile(id, BUILT_SPEC_FILE);
}

/**
 * Reads the JSON object `crust build` wrote to `file` (such as `"index.json"`) below the artifact
 * directory `id`, in a built CLI.
 */
export function readBuiltFile(id: string, file: string): JsonObject {
	return readObject(builtFilePath(id, file), parseJsonText, id);
}

/** Where a built CLI finds `file` below the artifact directory `id`. */
export function builtFilePath(id: string, file: string): string {
	return process.getBuiltinModule("node:path").join(artifactPath(id), file);
}

/** The JSON object in `file`, read with `parse`; `artifact` names the directory a built file comes from. */
function readObject(
	file: string,
	parse: (text: string) => JsonValue,
	artifact?: string,
): JsonObject {
	let spec: JsonValue;
	try {
		spec = parse(process.getBuiltinModule("node:fs").readFileSync(file, "utf8"));
	} catch (error) {
		if (
			artifact !== undefined &&
			error instanceof Error &&
			"code" in error &&
			error.code === "ENOENT"
		) {
			// oxlint-disable-next-line eslint/preserve-caught-error -- no `cause`: a runtime or renderer may print an error's cause (a raw ENOENT), and this message already says what is missing.
			throw new Error(
				`api: the OpenAPI data was not found at "${file}". Run \`crust build\` first, and ship its "${artifact}" directory with the CLI.`,
			);
		}
		const reason = error instanceof Error ? error.message : String(error);
		throw new Error(`api: cannot read the OpenAPI document "${file}" (${reason})`, {
			cause: error,
		});
	}
	if (!isJsonObject(spec)) {
		throw new Error(`api: the OpenAPI document "${file}" is not a JSON object`);
	}
	return spec;
}
