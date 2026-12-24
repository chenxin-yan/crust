import { artifactPath, isSourceRun } from "@crustjs/utils/artifacts";
import { isJsonObject, isPlainObject, parseJsonText } from "@crustjs/utils/json";
import type { JsonObject, JsonValue } from "@crustjs/utils/json";
import { isUrl } from "@crustjs/utils/url";

import { CrustError } from "../errors.ts";
import type { ClientOptions } from "./api-client.ts";
import type { SpecDocument } from "./api-command.ts";
import { operationLabel, operations } from "./operations.ts";
import type { Operation } from "./operations.ts";
import { givenJson } from "./schema.ts";

/** The file `crust build` writes the spec of a URL `spec` to, below the artifact directory `id`. */
export const BUILT_SPEC_FILE = "spec.json";

export const API = "crust:openapi";

export interface SpecSource {
	readonly id: string;
	/** Whether `spec` is a file: URL, whose document `crust build` copies into the build. */
	readonly isUrl: boolean;
	readonly baseUrl: string;
	readonly fetch?: ClientOptions["fetch"];
	readonly findOperation: (operationId: string) => Promise<Operation>;
	/** The spec, read once. */
	readonly document: () => SpecDocument;
}

/** Each service shares the pinned document and operation lookup, never request or auth state. */
export function specSource(options: ClientOptions, caller: "defineApi" | "apiClient"): SpecSource {
	const { spec, id = "openapi", baseUrl, fetch } = options;
	if (
		typeof __CRUST_BUILT__ === "undefined" &&
		!/^https?:$/.test(URL.parse(baseUrl)?.protocol ?? "")
	) {
		throw new CrustError(
			"DEFINITION",
			`${caller}: \`baseUrl\` must be an http: or https: URL, such as "https://api.example.com/v1"; got ${JSON.stringify(baseUrl)}`,
			{ subject: "extension", name: API, reason: "invalid-base-url" },
		);
	}
	const fromUrl = isUrl(spec);
	if (
		typeof __CRUST_BUILT__ === "undefined" &&
		(fromUrl ? spec.protocol !== "file:" : !isPlainObject(spec))
	) {
		throw new CrustError(
			"DEFINITION",
			`${caller}: \`spec\` must be a file: URL or the OpenAPI document as an object; specs are pinned, never fetched`,
			{ subject: "extension", name: API, reason: "invalid-spec" },
		);
	}

	let loaded: SpecDocument | undefined;
	const document = (): SpecDocument => (loaded ??= fromUrl ? readSpec(spec, id) : givenJson(spec));
	let byId: Map<string, Array<Operation>> | undefined;
	const findOperation = async (operationId: string): Promise<Operation> => {
		byId ??= Map.groupBy(operations(document()).operations, (op) => op.id);
		const found = byId.get(operationId) ?? [];
		const [operation] = found;
		if (operation === undefined || found.length > 1) {
			throw new Error(
				operation === undefined
					? `api: no operation "${operationId}" in the OpenAPI document`
					: `api: the operationId "${operationId}" is ambiguous (${found.map((op) => operationLabel(op.method, op.path)).join(", ")})`,
			);
		}
		return operation;
	};

	return { id, isUrl: fromUrl, baseUrl, fetch, findOperation, document };
}

/** The whole document for `call()`, even when no commands were generated. */
export function specArtifact(source: SpecSource): { path: string; content: string } {
	const { id } = source;
	// `id` names one directory; `artifactPath` alone would accept `a/b`.
	if (/[\\/]/.test(id)) {
		throw new Error(`\`id\` must be a single directory name, got ${JSON.stringify(id)}.`);
	}
	// Fails for an `id` the built CLI could not look up, by the lookup's own rule.
	artifactPath(id);
	return { path: `${id}/${BUILT_SPEC_FILE}`, content: JSON.stringify(source.document()) };
}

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
function readSpec(url: URL, id: string): SpecDocument {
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
