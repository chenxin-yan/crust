import { isJsonObject, JsonValueError, parseJsonText, parseJsonValue } from "@crustjs/utils/json";
import type { JsonValue } from "@crustjs/utils/json";

import { CrustError } from "../errors.ts";
import { coerceUrl } from "../parsing/coercers.ts";
import type { CommandValues, RunInputPayload, RunInputValue } from "../types.ts";
import type { Writable } from "../validation/shared.ts";
import type { ArgSnapshot, CommandSnapshot, FlagSnapshot } from "./snapshot.ts";

/** A JSON Schema `type` name. */
type JsonSchemaTypeName = "string" | "number" | "integer" | "boolean" | "array" | "object" | "null";

/**
 * JSON Schema fragment for one property of a command's JSON input. Schema-backed
 * definitions may carry any further keywords their JSON Schema declares.
 */
// An intersection: beside an index signature of JSON values, an optional keyword is an error
// (TS2411) for a consumer without `exactOptionalPropertyTypes`, where its type includes `undefined`.
export type CommandInputPropertySchema = {
	readonly type?: JsonSchemaTypeName | ReadonlyArray<JsonSchemaTypeName>;
	readonly description?: string;
	readonly format?: string;
	readonly enum?: ReadonlyArray<JsonValue>;
	readonly items?: CommandInputPropertySchema;
	readonly default?: JsonValue;
} & { readonly [keyword: string]: JsonValue };

/** JSON Schema for a command's input as one flat object keyed by arg and flag names. */
export interface CommandInputSchema {
	readonly type: "object";
	readonly properties: Readonly<Record<string, CommandInputPropertySchema>>;
	readonly required?: ReadonlyArray<string>;
}

function valueSchema(def: ArgSnapshot | FlagSnapshot): CommandInputPropertySchema {
	if (def.choices) {
		return { type: "string", enum: [...def.choices] };
	}
	const valueType = def.type;
	switch (valueType) {
		case "json":
			return {};
		case "url":
			return { type: "string", format: "uri" };
		case "count":
			return { type: "integer", minimum: 0 };
		case "number":
		case "integer": {
			const schema: Writable<CommandInputPropertySchema> = { type: valueType };
			// Each bound read once, so the value published is the value checked.
			const { min, max } = def;
			if (min !== undefined && Number.isFinite(min)) {
				schema.minimum = min;
			}
			if (max !== undefined && Number.isFinite(max)) {
				schema.maximum = max;
			}
			return schema;
		}
		case "boolean":
			return { type: "boolean" };
		case "exclusive":
			return exclusiveSchema(def.flags ?? {});
		default:
			// Only schema-backed args omit `type`; custom `parse` and schemas without a usable
			// `inputSchema` map by their token type. A new value type fails to compile here.
			valueType satisfies "string" | "path" | undefined;
			return { type: "string" };
	}
}

/** One object per listed member: `{ flag, value }`, or `{ flag }` for a boolean. */
function exclusiveSchema(
	members: Readonly<Record<string, FlagSnapshot>>,
): CommandInputPropertySchema {
	return {
		oneOf: Object.entries(members)
			.filter(([, member]) => member.hidden !== true)
			.map(([flag, member]) => {
				const { description, deprecated, ...value } = propertySchema(member, false, member);
				const boolean = member.type === "boolean";
				const schema: Writable<CommandInputPropertySchema> = { type: "object" };
				if (description !== undefined) {
					schema.description = description;
				}
				if (deprecated !== undefined) {
					schema.deprecated = deprecated;
				}
				schema.properties = boolean ? { flag: { const: flag } } : { flag: { const: flag }, value };
				schema.required = boolean ? ["flag"] : ["flag", "value"];
				schema.additionalProperties = false;
				return schema;
			}),
	};
}

/** Whether an `env` binding, or a group member's, may supply the definition. */
function hasEnv(flag: FlagSnapshot): boolean {
	return flag.env !== undefined || Object.values(flag.flags ?? {}).some(hasEnv);
}

/** Keywords whose keys are names; only their values are schemas. */
const NAMED_SCHEMA_KEYWORDS = /* @__PURE__ */ new Set([
	"properties",
	"patternProperties",
	"definitions",
	"dependentSchemas",
]);
/** Keywords whose values are data, not schemas. */
const DATA_KEYWORDS = /* @__PURE__ */ new Set(["const", "enum", "default", "examples"]);

/** `$ref`, `$defs`, `$id`, … resolve against the schema's own root, which nesting would move. */
function hasRootKeyword(schema: JsonValue): boolean {
	if (typeof schema !== "object" || schema === null) {
		return false;
	}
	if (Array.isArray(schema)) {
		return schema.some(hasRootKeyword);
	}
	return Object.entries(schema).some(([key, entry]) => {
		if (key.startsWith("$")) {
			return key !== "$comment";
		}
		if (DATA_KEYWORDS.has(key)) {
			return false;
		}
		if (NAMED_SCHEMA_KEYWORDS.has(key) && typeof entry === "object" && entry !== null) {
			return Object.values(entry).some(hasRootKeyword);
		}
		return hasRootKeyword(entry);
	});
}

/**
 * A schema-backed definition's `inputSchema` without `$schema`, when `run()`
 * accepts what it describes: schema-backed values bind as their token, a string
 * (a boolean for `type: "boolean"`), in an array for variadic and `multiple`;
 * a json flag binds the JSON value itself, so any JSON Schema describes it.
 */
function schemaPropertySchema(
	def: ArgSnapshot | FlagSnapshot,
	list: boolean,
): CommandInputPropertySchema | undefined {
	if (def.inputSchema === undefined) {
		return undefined;
	}
	const { $schema: _dialect, ...schema } = def.inputSchema;
	if (def.type === "json") {
		return hasRootKeyword(schema) ? undefined : schema;
	}
	const token = def.type === "boolean" ? "boolean" : "string";
	const value = list ? schema.items : schema;
	// `prefixItems` constrains leading elements that `items` does not cover.
	if (list && (schema.type !== "array" || "prefixItems" in schema)) {
		return undefined;
	}
	if (typeof value !== "object" || value === null || !("type" in value)) {
		return undefined;
	}
	if (value.type !== token || hasRootKeyword(schema)) {
		return undefined;
	}
	return schema;
}

/** `flag` is `def` when it is a flag: an argument's same-named keys belong to a package. */
function propertySchema(
	def: ArgSnapshot | FlagSnapshot,
	list: boolean,
	flag?: FlagSnapshot,
): CommandInputPropertySchema {
	const value = valueSchema(def);
	const schema: CommandInputPropertySchema =
		schemaPropertySchema(def, list) ?? (list ? { type: "array", items: value } : value);
	let defaultValue: JsonValue | undefined;
	if (def.default !== undefined) {
		try {
			defaultValue = parseJsonText(
				JSON.stringify(def.default, (_key, entry: unknown) => {
					// JSON would publish a non-finite number as `null`, misstating the default.
					if (entry === Infinity || entry === -Infinity || Number.isNaN(entry)) {
						throw new TypeError("Non-finite number");
					}
					return entry;
				}),
			);
		} catch {
			// Advisory metadata must not break discovery; run() still owns the actual default.
		}
	}
	const env = flag?.env ? [flag.env].flat().map((variable) => `$${variable}`) : [];
	const declared = "description" in schema ? schema.description : def.description;
	const description =
		env.length === 0
			? declared
			: typeof declared === "string"
				? `${declared} (falls back to ${env.join(", ")})`
				: `Falls back to ${env.join(", ")}`;
	const property: Writable<CommandInputPropertySchema> = { ...schema };
	if (description !== undefined) {
		property.description = description;
	}
	if (defaultValue !== undefined && !("default" in schema)) {
		property.default = defaultValue;
	}
	if (flag?.deprecated !== undefined) {
		property.deprecated = true;
	}
	return property;
}

/** Extension flags (`--help`, `--json`, `--input`, …) configure the invocation, not the command. */
function commandInputFlags(command: CommandSnapshot): Array<[string, FlagSnapshot]> {
	return Object.entries(command.flags).filter(([, flag]) => flag.extension === undefined);
}

function formatPath(path: ReadonlyArray<string>): string {
	return path.length === 0 ? "<root>" : path.join(" ");
}

/**
 * JSON Schema for a command's input as one flat object: each arg and flag by
 * name (variadic and `multiple` as arrays).
 * Flags an Extension declares (`--help`, `--json`, `--input`, …; see
 * {@link FlagSnapshot.extension}) are left out; Context-owned flags such as
 * `--yes` stay. Mapped from the snapshot's
 * declared types, so custom `parse` definitions appear as their token type, and
 * only declared `required` definitions are required, except flags with an `env`
 * binding: the variable may supply them, so they are optional and their
 * description names it. A Standard Schema definition appears as its `inputSchema` (without
 * `$schema`, filling in a missing `description`) when that describes what
 * `run()` accepts for it: top-level `type` `"string"` (`"boolean"` for
 * `type: "boolean"` flags), or `"array"` with such `items` (and no `prefixItems`)
 * for variadic and `multiple`, and no `$ref`, `$defs`, or other `$` keyword. Otherwise, e.g.
 * `z.coerce.number()` (JSON Schema `number`), it appears as its token type.
 * Defaults are `JSON.stringify` copies (`URL`s become
 * strings; nested `undefined`, functions, and symbols are dropped); defaults
 * that fail to serialize or hold non-finite numbers are omitted. `path` names the command in the error thrown when an arg and a flag
 * share a name.
 */
export function commandInputSchema(
	command: CommandSnapshot,
	path: ReadonlyArray<string>,
): CommandInputSchema {
	// Null prototype: core allows definitions named `constructor` or `__proto__`,
	// which `in` and plain assignment would confuse with Object.prototype.
	const properties: Record<string, CommandInputPropertySchema> = {};
	Object.setPrototypeOf(properties, null);
	const required: Array<string> = [];
	const claim = (
		name: string,
		def: ArgSnapshot | FlagSnapshot,
		list: boolean,
		listed: boolean,
		flag?: FlagSnapshot,
	) => {
		if (Object.hasOwn(properties, name)) {
			throw new Error(
				`Command "${formatPath(path)}" declares "${name}" more than once across args and flags; command input is one flat object`,
			);
		}
		if (!listed) {
			return;
		}
		properties[name] = propertySchema(def, list, flag);
		if (def.required === true && !(flag && hasEnv(flag))) {
			required.push(name);
		}
	};
	for (const arg of command.args) {
		claim(arg.name, arg, arg.variadic !== undefined, true);
	}
	for (const [name, flag] of commandInputFlags(command)) {
		// A hidden flag is still input, so it collides with an argument; it is only left unpublished,
		// as is a group with no listed member (`oneOf: []` is not a valid schema).
		const listed =
			flag.hidden !== true &&
			(flag.flags === undefined ||
				Object.values(flag.flags).some((member) => member.hidden !== true));
		claim(name, flag, flag.multiple === true, listed, flag);
	}
	return required.length === 0
		? { type: "object", properties }
		: { type: "object", properties, required };
}

/** How a command's flat JSON input splits back into `run()` input. */
export interface CommandInputFields {
	/** Arg and flag names declared as `type: "url"`; their strings become `URL`s before `run()`. */
	readonly urlFields: ReadonlyArray<string>;
	/** Arg names; every other input property is a flag. */
	readonly argNames: ReadonlyArray<string>;
}

/** Not "Unknown flag": help lists the flag and argv takes it. */
function notCommandInput(name: string): CrustError {
	return new CrustError(
		"PARSE",
		`Flag "--${name}" is not command input: set it on the command line`,
		{ flag: name, reason: "unknown-flag" },
	);
}

/** Arg names and `url` field names of a command's flat JSON input, in declaration order. */
export function commandInputFields(command: CommandSnapshot): CommandInputFields {
	return {
		urlFields: [
			...command.args.filter((arg) => arg.type === "url").map((arg) => arg.name),
			...commandInputFlags(command)
				.filter(([, flag]) => flag.type === "url")
				.map(([name]) => name),
		],
		argNames: command.args.map((arg) => arg.name),
	};
}

function isString(value: JsonValue): value is string {
	return typeof value === "string";
}

/** A group's `{ flag, value }`, with a `url` member's string as a `URL`. */
function groupInput(
	members: Readonly<Record<string, FlagSnapshot>>,
	given: JsonValue,
): RunInputValue {
	if (!isJsonObject(given)) {
		return given;
	}
	const { flag, value } = given;
	if (typeof flag !== "string" || typeof value !== "string") {
		return given;
	}
	const member = Object.hasOwn(members, flag) ? members[flag] : undefined;
	if (member?.type !== "url") {
		return given;
	}
	return { ...given, flag, value: coerceUrl(value, `--${flag}`) };
}

/**
 * Split flat JSON command input (the shape {@link commandInputSchema}
 * describes) into structured `run()` input. Arg names fill `args`; any other
 * name goes to `flags`, where `run()` rejects unknown ones. Strings for `url`
 * definitions become `URL`s, and `undefined` entries are skipped. A key naming
 * a flag an Extension declares, and no arg, is rejected, since command
 * input leaves it out, so such a key never selects a flag handler or reaches its Extension.
 *
 * @throws {CrustError} `PARSE` when a key names an Extension flag, a value is not JSON data,
 *   or a `url` value is not a valid URL
 */
export function parseCommandInput(
	command: CommandSnapshot,
	values: CommandValues,
): RunInputPayload {
	// Null prototypes so a `__proto__` definition binds as an own property.
	const args: Record<string, RunInputValue> = {};
	Object.setPrototypeOf(args, null);
	const flags: Record<string, RunInputValue> = {};
	Object.setPrototypeOf(flags, null);
	const { argNames, urlFields } = commandInputFields(command);
	for (const [name, value] of Object.entries(values)) {
		if (value === undefined) {
			continue;
		}
		const isArg = argNames.includes(name);
		// Args win over a same-named Extension flag, matching commandInputSchema.
		const flag = !isArg && Object.hasOwn(command.flags, name) ? command.flags[name] : undefined;
		if (flag?.extension !== undefined) {
			throw notCommandInput(name);
		}
		let given: JsonValue;
		try {
			given = parseJsonValue(value);
		} catch (error) {
			// Another error, such as one a getter in the value throws, is passed on.
			if (!(error instanceof JsonValueError)) {
				throw error;
			}
			throw new CrustError("PARSE", `Expected a JSON value for "${name}"`);
		}
		const label = isArg ? `<${name}>` : `--${name}`;
		const toUrl = (item: JsonValue) => (isString(item) ? coerceUrl(item, label) : item);
		const members = isArg ? undefined : command.flags[name]?.flags;
		(isArg ? args : flags)[name] = urlFields.includes(name)
			? Array.isArray(given)
				? given.map(toUrl)
				: toUrl(given)
			: members
				? groupInput(members, given)
				: given;
	}
	return { args, flags };
}
