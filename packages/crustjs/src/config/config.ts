import type { AsyncLocalStorage } from "node:async_hooks";

// Types only: the store loads when a command first reads the files, never at start-up.
import type { StoreFileObject, StoreFormat } from "@crustjs/store";
import type { JsonObject, JsonValue } from "@crustjs/utils/json";

import { defineExtension } from "../api/extension.ts";
import type { Extension, ExtensionContext } from "../api/extension.ts";
import { defineCommand } from "../command/crust.ts";
import type { AnyCommandDefinition, CommandDefinition } from "../command/crust.ts";
import { formatDescription } from "../command/documentation.ts";
import { bindDefaults } from "../command/input-binding.ts";
import type { CommandSnapshot } from "../command/snapshot.ts";
import type { CommandShape } from "../command/typed-run.ts";
import { CrustError } from "../errors.ts";
import { parseValue } from "../parsing/parser.ts";
import type { FlagDef, FlagsDef, NoKeys, ValidatedInput } from "../types.ts";
import type { KeysOfAnyBranch, LocalValueBrand } from "../validation/shared.ts";

declare const settingKey: unique symbol;

/** A setting's key on a flag, as only `config.flag()` writes it: a string literal is not one. */
export type SettingKey = string & { readonly [settingKey]: true };

declare module "crustjs" {
	interface FlagExtras {
		/**
		 * The setting whose file value this flag takes when the run gives it none. Written only by
		 * `config.flag(key)` from `crustjs/config`, and read only by `configFlags(config)`.
		 */
		config?: SettingKey | undefined;
	}
}

/**
 * One setting: the definition of a string, number, integer or boolean flag. Every command that
 * takes the setting as a flag (`config.flag(key)`) uses it as is.
 */
export type ConfigSetting = Extract<
	FlagDef,
	{ type: "string" | "number" | "integer" | "boolean"; schema?: never }
> & {
	/** A setting is shared by every command that takes it, so it requires no flag of one. */
	readonly requires?: never;
	/** Written by `config.flag(key)`. */
	readonly config?: never;
};

/** Settings keyed by name: the key in the files and in `config.flag()`, `get()` and `set()`. */
export type ConfigSettings = Record<string, ConfigSetting>;

type UnknownSettingKeys<D> = Exclude<keyof D, KeysOfAnyBranch<ConfigSetting>>;

/** A property no setting has, which a generic record of settings would otherwise admit. */
type KnownPropertiesBrand<D> = [UnknownSettingKeys<D>] extends [never]
	? unknown
	: {
			readonly FIX_UNKNOWN_PROPERTY: `a setting has no property "${UnknownSettingKeys<D> & string}"`;
		};

/** `$schema` is a file's pointer to its JSON Schema. */
type ReservedNameBrand<S> = [Extract<keyof S, "$schema">] extends [never]
	? unknown
	: { readonly FIX_RESERVED_NAME: "no setting may be named $schema" };

/** A setting's value, as its flag's would be: `required`, `default`, `choices`, `parse`. */
export type SettingValue<D> = D extends unknown
	? { value: D } extends infer R extends FlagsDef
		? ValidatedInput<[], R>["flags"]["value"]
		: never
	: never;

/** One item of a setting as a file holds it: what the user types for a `parse` setting. */
type FileItem<D> = D extends { parse: (text: string) => infer _Output }
	? string
	: D extends { choices: ReadonlyArray<infer C> }
		? C
		: D extends { type: "number" | "integer" }
			? number
			: D extends { type: "boolean" }
				? boolean
				: string;

/** A setting as a file holds it: a list for a `multiple` setting. */
export type SettingFileValue<D> = D extends unknown
	? D extends { multiple: true }
		? ReadonlyArray<FileItem<D>>
		: FileItem<D>
	: never;

/** Values to save, by setting; `undefined` removes a setting from the file. */
export type ConfigValues<S extends ConfigSettings, K extends keyof S> = {
	readonly [P in K]?: SettingFileValue<S[P]> | undefined;
};

/** Where a setting's value comes from, as `config.list()` reports it. */
export type ConfigSource =
	| { readonly kind: "env"; readonly name: string }
	| { readonly kind: "file"; readonly path: string }
	| { readonly kind: "default" }
	| { readonly kind: "unset" };

/** One setting in `config.list()`: its value, `undefined` when unset, and where it comes from. */
export type ConfigEntry<S extends ConfigSettings> = {
	readonly [K in keyof S & string]: {
		readonly key: K;
		readonly value: SettingValue<S[K]> | undefined;
		readonly source: ConfigSource;
	};
}[keyof S & string];

/** The names of the files of {@link defineConfig}, without their extension. */
export interface ConfigFiles {
	/** The user's own file, in the app's configuration directory. @default "config" */
	readonly user?: string | undefined;
	/** The project file, the nearest from the working directory up. @default "<name>.config" */
	readonly project?: string | undefined;
}

/** The options of {@link defineConfig}: its settings in three groups, by the file that may hold them. */
export interface ConfigOptions<
	U extends ConfigSettings | undefined,
	P extends ConfigSettings | undefined,
	B extends ConfigSettings | undefined,
> {
	/** The app's name: the user's file is in its configuration directory, `configDir(name)`. */
	readonly name: string;
	/**
	 * Settings only the user's own file may hold: anything a repository must not choose, such as
	 * what the app runs as a command. Each is the definition of a string, number, integer or
	 * boolean flag.
	 */
	readonly user?: U | undefined;
	/** Settings only the project file may hold, such as what describes the project itself. */
	readonly project?: P | undefined;
	/** Settings either file may hold; the project file's value wins. */
	readonly both?: B | undefined;
	/** The files' format, as a store's `format`. @default JSON */
	readonly format?: StoreFormat | undefined;
	/** The files' names. */
	readonly files?: ConfigFiles | undefined;
}

/**
 * What {@link defineConfig} returns for the settings `S`, of which the user's file may hold `UK`
 * and the project file `PK`.
 */
export interface Config<
	S extends ConfigSettings,
	UK extends keyof S & string,
	PK extends keyof S & string,
> extends ConfigHandle {
	/**
	 * The flag for a setting, under any flag name: `.flags({ format: config.flag("psFormat") })`.
	 * With `configFlags(config)`, it takes the files' value when argv, its variable and input give none.
	 */
	flag<K extends keyof S & string>(key: K): S[K] & { readonly config: SettingKey };
	/**
	 * A setting's value from its environment variable, the project file, the user's file, or its
	 * default. Throws a `VALIDATION` `CrustError` for a `required` setting that none of them gives.
	 */
	get<K extends keyof S & string>(key: K): Promise<SettingValue<S[K]>>;
	/** Every setting with its value and where it comes from. */
	list(): Promise<Array<ConfigEntry<S>>>;
	/**
	 * Save settings in the user's file; `undefined` removes one. Throws for a value the setting's
	 * rules refuse or a file that would exceed 16 MiB, before anything is saved.
	 */
	set(values: [UK] extends [never] ? never : ConfigValues<S, UK>): Promise<void>;
	/**
	 * Save settings in the project file, the nearest, or a new one in the working directory. Throws
	 * for a value the setting's rules refuse, a linked project file or a file that would exceed
	 * 16 MiB, before anything is saved.
	 */
	set(
		values: [PK] extends [never] ? never : ConfigValues<S, PK>,
		target: { readonly project: true },
	): Promise<void>;
	/**
	 * The JSON Schema (draft 2020-12) of the user's JSON config file, or with `{ project: true }`
	 * of the project file: the settings that file may hold.
	 */
	jsonSchema(target?: { readonly project: true }): JsonObject;
}

/**
 * A group is written out by name. A record of any names would leave `flag()`, `get()` and `set()`
 * accepting every key, and each value typed as any of its settings.
 */
type KnownNamesBrand<G> = [OpenNames<G>] extends [never]
	? unknown
	: { readonly FIX_SETTING_NAMES_UNKNOWN: "write each setting of a group by name" };

/** The keys of `G` that are no single name: `string`, or a pattern such as `plugin-${string}`. */
type OpenNames<G> = keyof { [K in keyof G as NoKeys extends Record<K, 1> ? K : never]: 1 };

/** Same value brands as defineFlag (default within choices, synchronous parse), per setting. */
type CheckedSettings<G> = {
	readonly [K in keyof G]: LocalValueBrand<G[K]> & KnownPropertiesBrand<G[K]>;
} & ReservedNameBrand<G> &
	KnownNamesBrand<G>;

/** A group's settings: none for a group given as `undefined`. */
type Group<G> = G extends ConfigSettings ? G : NoKeys;

/** The settings that are in two groups. */
type InTwoGroups<U, P, B> = (keyof U & keyof P) | (keyof U & keyof B) | (keyof P & keyof B);

/** The flags of `config set` and `config unset`: `--project`, when the config has two files. */
type ProjectFlag = {
	project?: { readonly type: "boolean"; readonly description: string };
};

/** A file's settings as its format parsed them: core converts a setting's value, not the store. */
type FileValues = StoreFileObject;
/** A file as read: the settings it may hold, and its values or why it could not be read. */
type ConfigFile = {
	readonly may: (key: string) => boolean;
	readonly path: string;
	readonly values: FileValues;
	readonly error?: Error;
};

/** `text` as the setting's value, `undefined` for text that holds none: its default and `required` are the caller's. */
async function convert(
	def: ConfigSetting,
	text: string,
	subject: string,
	// oxlint-disable-next-line quality/no-unknown-returns -- A custom setting parser may return any value; the erased `ConfigSetting` does not retain its output type.
): Promise<unknown> {
	const { default: _default, required: _required, ...bare } = def;
	return (await parseValue(bare, text, subject)).value;
}

/** One item of a file value as a word: a number or boolean as its text. */
const fileWord = (item: unknown) =>
	typeof item === "string" || typeof item === "number" || typeof item === "boolean"
		? String(item)
		: undefined;

/** A file value as the words core converts: one word, or a list of them for a `multiple` setting. */
function fileWords(
	key: string,
	def: ConfigSetting,
	value: unknown,
	path: string,
): string | Array<string> {
	if (!def.multiple) {
		const word = fileWord(value);
		if (word !== undefined) {
			return word;
		}
	} else {
		const words = Array.isArray(value) ? value.map(fileWord) : [fileWord(value)];
		if (words.every((item) => item !== undefined)) {
			return words;
		}
	}
	throw new CrustError(
		"PARSE",
		`Expected ${def.multiple ? "a value or a list of values" : "one value"} for "${key}" in ${path}.`,
	);
}

/** The first file that gives `key` a value: a value that converts to nothing gives none. */
async function fromFiles(key: string, def: ConfigSetting, files: ReadonlyArray<ConfigFile>) {
	for (const { may, path, values, error } of files) {
		if (!may(key)) {
			continue;
		}
		// Only a setting this file may hold fails on it.
		if (error !== undefined) {
			throw error;
		}
		if (!Object.hasOwn(values, key)) {
			continue;
		}
		const words = fileWords(key, def, values[key], path);
		const label = `"${key}" in ${path}`;
		const value =
			typeof words === "string"
				? await convert(def, words, label)
				: (await Promise.all(words.map((word) => convert(def, word, label))))
						.flat()
						.filter((item) => item !== undefined);
		if (value !== undefined && !(Array.isArray(value) && value.length === 0)) {
			return { path, words, value };
		}
	}
	return undefined;
}

/** A setting's value and where it comes from: its variable, the files, then its default. */
async function resolve(
	key: string,
	def: ConfigSetting,
	files: () => Promise<Array<ConfigFile>>,
): Promise<{ value: unknown; source: ConfigSource }> {
	// The first variable that is set, as core picks it, whatever its text converts to.
	for (const variable of [def.env ?? []].flat()) {
		const raw = Object.hasOwn(process.env, variable) ? process.env[variable] : undefined;
		if (raw === undefined || (raw === "" && def.type === "boolean")) {
			continue;
		}
		const value = await convert(def, raw, `"${key}" (from $${variable})`);
		if (value !== undefined) {
			return { value, source: { kind: "env", name: variable } };
		}
		break;
	}
	const file = await fromFiles(key, def, await files());
	if (file !== undefined) {
		return { value: file.value, source: { kind: "file", path: file.path } };
	}
	// Core's own default: a `parse` setting's default is parsed, as on the flag.
	const { required: _required, ...optional } = def;
	const { value } = await parseValue(optional, undefined, `"${key}"`);
	return { value, source: value === undefined ? { kind: "unset" } : { kind: "default" } };
}

function listSettings(settings: ConfigSettings, files: () => Promise<Array<ConfigFile>>) {
	return Promise.all(
		Object.entries(settings).map(async ([key, def]) => ({
			key,
			...(await resolve(key, def, files)),
		})),
	);
}

/** A store's failure as the config file's: the store's own message names a "store file". */
function fileError(error: unknown, path: string, action: "read" | "save"): Error {
	// By its code and shape, not its class: a format's own parse or stringify error may say
	// PARSE or VALIDATION too.
	const { code, details }: { code?: unknown; details?: unknown } =
		typeof error === "object" && error !== null ? error : {};
	if (code === "PARSE") {
		// Not the parser's message: it may repeat the file's text.
		return new CrustError("PARSE", `Malformed config file: ${path}`).withCause(error);
	}
	if (code === "VALIDATION") {
		const issues: unknown =
			typeof details === "object" && details !== null && "issues" in details
				? details.issues
				: undefined;
		if (Array.isArray(issues)) {
			// The issues' messages, not the error's own: it may repeat the values being saved.
			const reasons = issues
				.flatMap((issue: unknown) => {
					const message: unknown =
						typeof issue === "object" && issue !== null && "message" in issue
							? issue.message
							: undefined;
					return typeof message === "string" ? [message] : [];
				})
				.join("; ");
			return new CrustError("VALIDATION", `Cannot save ${path}: ${reasons}`).withCause(error);
		}
	}
	if (action === "read") {
		return new CrustError("PARSE", `Cannot read config file: ${path}`).withCause(error);
	}
	return Error.isError(error) ? error : new Error(`Cannot save ${path}`, { cause: error });
}

/** The nearest `file` from the working directory up, a link to nothing included. */
function nearest(file: string): string | undefined {
	const pathModule = process.getBuiltinModule("node:path");
	const { lstatSync } = process.getBuiltinModule("node:fs");
	for (let dir = process.cwd(); ; dir = pathModule.dirname(dir)) {
		const path = pathModule.join(dir, file);
		try {
			if (lstatSync(path, { throwIfNoEntry: false }) !== undefined) {
				return path;
			}
		} catch {
			// A folder that cannot be searched holds no project file the user can read: go on upward.
		}
		if (pathModule.dirname(dir) === dir) {
			return undefined;
		}
	}
}

const toStderr = (line: string) => void process.stderr.write(`${line}\n`);

/** Where `config list` says a value comes from. */
const origin = (source: ConfigSource) =>
	source.kind === "env" ? `$${source.name}` : source.kind === "file" ? source.path : source.kind;

/** How `config list` and `config get` print a value. */
function shown(value: unknown, separator: string): string {
	return Array.isArray(value) ? value.join(separator) : String(value);
}

type ConfigFactory = <
	// `| undefined`: a group given as `undefined` is then inferred as that, not as every name.
	const U extends ConfigSettings | undefined = NoKeys,
	const P extends ConfigSettings | undefined = NoKeys,
	const B extends ConfigSettings | undefined = NoKeys,
>(
	options: ConfigOptions<U, P, B> & {
		readonly user?: CheckedSettings<U> | undefined;
		readonly project?: CheckedSettings<P> | undefined;
		readonly both?: CheckedSettings<B> | undefined;
	},
	// A setting is in one group. Said by the result, not by a brand on `options`: a type there that
	// names two groups stops TypeScript inferring a group that holds a `parse` function.
) => [InTwoGroups<Group<U>, Group<P>, Group<B>>] extends [never]
	? Config<
			Group<U> & Group<P> & Group<B>,
			keyof (Group<U> & Group<B>) & string,
			keyof (Group<P> & Group<B>) & string
		>
	: { readonly FIX_SETTING_IN_TWO_GROUPS: InTwoGroups<Group<U>, Group<P>, Group<B>> };

/**
 * A CLI's settings, each defined once: `defineConfig({ name, user?, project?, both?, format?, files? })`.
 * The group says which file may hold a setting: the user's own, the project's, or both. A command
 * takes a setting as a flag with `config.flag(key)`, and `configFlags(config)` binds the files' value
 * into it when the run gives none, so the action reads the final value from `flags`: argv or
 * input, then the flag's `env`, then the project file, then the user's file, then `default`.
 * `get`, `list` and `set` read and save settings from anywhere.
 */
export const defineConfig: ConfigFactory = (options) => {
	const { config, runtime } = createConfig(options);
	configs.set(config, runtime);
	// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- The public result computes keys, value types and the duplicate-group diagnostic from the type arguments; the runtime builder operates on erased setting records.
	return config as never;
};

function createConfig(options: ConfigOptions<ConfigSettings, ConfigSettings, ConfigSettings>) {
	const { name, format } = options;
	// Copied: which file may hold a setting must not change after the definition.
	const groups: Record<"user" | "project" | "both", ConfigSettings> = {
		user: { ...options.user },
		project: { ...options.project },
		both: { ...options.both },
	};
	// `config list` and help show them in this order.
	const settings = { ...groups.both, ...groups.user, ...groups.project };
	const fileExtension = format?.extension ?? "json";
	const userStem = options.files?.user ?? "config";
	const projectStem = options.files?.project ?? `${name}.config`;
	const userName = `${userStem}.${fileExtension}`;
	const projectName = `${projectStem}.${fileExtension}`;
	const keys = Object.keys(settings);
	/** A setting's definition, by own key only: a key may name an inherited member such as `constructor`. */
	const findSetting = (key: string): ConfigSetting | undefined =>
		Object.hasOwn(settings, key) ? settings[key] : undefined;
	/** The definition of the setting `key`; a `VALIDATION` `CrustError` for a key that names none. */
	const settingOf = (key: string): ConfigSetting => {
		const def = findSetting(key);
		if (def === undefined) {
			throw new CrustError(
				"VALIDATION",
				`"${key}" is not a setting of ${name}; the settings are: ${keys.join(", ")}`,
			);
		}
		return def;
	};
	const inUser = (key: string) =>
		Object.hasOwn(groups.user, key) || Object.hasOwn(groups.both, key);
	const inProject = (key: string) =>
		Object.hasOwn(groups.project, key) || Object.hasOwn(groups.both, key);
	const userKeys = keys.filter(inUser);
	const projectKeys = keys.filter(inProject);
	// A file exists only when a group names it.
	const hasUser = userKeys.length > 0;
	const hasProject = projectKeys.length > 0;
	// A name, not a path: a separator would read and save another app's file. Checked for a file no
	// group uses too, as JavaScript may still call `set()` for it.
	for (const [option, stem] of [
		["files.user", userStem],
		["files.project", projectStem],
	] as const) {
		if (stem === "" || /[/\\]/.test(stem)) {
			throw new CrustError(
				"DEFINITION",
				`${option} of ${name} must be one file name, without "/" or "\\": "${stem}"`,
			);
		}
	}
	// A flag's `config` is `<name>:<key>`, so two configs with a same-named setting stay apart.
	const prefix = `${name}:`;
	// The store loads when a command first reads the files, never at start-up.
	const userPath = async () =>
		process
			.getBuiltinModule("node:path")
			.join((await import("@crustjs/store")).configDir(name), userName);
	/** The config file at `path`, which the store reads, locks and replaces. */
	const fileAt = async (path: string) => {
		const { lockedFile } = await import("@crustjs/store/file");
		const pathModule = process.getBuiltinModule("node:path");
		return lockedFile({
			dirPath: pathModule.dirname(path),
			name: pathModule.basename(path, `.${fileExtension}`),
			format,
		});
	};
	/** The settings the file at `path` holds; a missing file holds none. */
	const readValues = async (path: string): Promise<FileValues> => {
		const held = await (await fileAt(path)).read().catch((error: unknown) => {
			throw fileError(error, path, "read");
		});
		// Own keys only: a setting may be named like an inherited member, such as `constructor`. Each
		// read once, as a format's object may compute it.
		return Object.fromEntries(
			keys.flatMap((key) => {
				const value = held !== undefined && Object.hasOwn(held, key) ? held[key] : undefined;
				return value === undefined ? [] : [[key, value]];
			}),
		);
	};

	const warnings: { runs?: AsyncLocalStorage<Run> } = {};
	// A file warns only of a setting that only the other file may hold.
	const mayWarn =
		hasUser && hasProject && (userKeys.length < keys.length || projectKeys.length < keys.length);
	/**
	 * The files in the order they apply: the project file, then the user's file. A file that cannot
	 * be read keeps its error for the setting that needs it, so a broken project file does not
	 * stand in the way of a setting only the user's file holds.
	 */
	const readFiles = async (warn: (line: string) => void): Promise<Array<ConfigFile>> => {
		const run = warnings.runs?.getStore();
		const warned = run === undefined || run.over ? new Set<string>() : run.warned;
		const read: Array<ConfigFile> = [];
		/** The file `locate` finds, without the settings only the `other` file may set. */
		const add = async (
			file: string,
			locate: () => string | undefined | Promise<string>,
			may: (key: string) => boolean,
			other: () => string | Promise<string>,
		) => {
			let path = file;
			try {
				const located = await locate();
				if (located === undefined) {
					return;
				}
				path = located;
				const values = { ...(await readValues(path)) };
				for (const key of Object.keys(values)) {
					if (may(key)) {
						continue;
					}
					delete values[key];
					// The other file by its name, when its folder cannot be told.
					const only = await Promise.resolve(other()).catch(() => userName);
					const line = `Warning: ${path} sets "${key}", which only ${only} may set; ignored.`;
					if (!warned.has(line)) {
						warn(line);
						warned.add(line);
					}
				}
				read.push({ may, path, values });
			} catch (error) {
				read.push({
					may,
					path,
					values: {},
					error: Error.isError(error)
						? error
						: new CrustError("PARSE", `Cannot read config file: ${path}`).withCause(error),
				});
			}
		};
		// Found inside `add`, so a failed search fails only the settings the project file may hold.
		if (hasProject) {
			await add(projectName, () => nearest(projectName), inProject, userPath);
		}
		if (hasUser) {
			await add(userName, userPath, inUser, () => projectName);
		}
		return read;
	};

	/** Reads the files on the first call only, for the settings of one `list()` or `get()`. */
	const filesOnce = (warn: (line: string) => void) => {
		let pending: Promise<Array<ConfigFile>> | undefined;
		return () => (pending ??= readFiles(warn));
	};

	// Read when a save is asked for, not when its turn comes: the working directory may have changed.
	const projectFile = (): string =>
		nearest(projectName) ?? process.getBuiltinModule("node:path").join(process.cwd(), projectName);
	// `projectPath` is the project file to save in; without it the user's file is saved.
	const saveNow = async (values: FileValues, projectPath: string | undefined): Promise<string> => {
		const toProject = projectPath !== undefined;
		const refused = Object.keys(values).filter((key) => !(toProject ? inProject : inUser)(key));
		if (refused.length > 0) {
			throw new CrustError(
				"VALIDATION",
				`${toProject ? projectName : userName} cannot set ${refused.map((key) => `"${key}"`).join(", ")}; it may set only: ${(toProject ? projectKeys : userKeys).join(", ")}`,
			);
		}
		const fs = process.getBuiltinModule("node:fs/promises");
		let path = projectPath;
		if (path === undefined) {
			// A linked user file, such as one from a dotfiles repository, stays a link: the file it
			// points to is saved, when it has the format's extension as the store's file must.
			const user = await userPath();
			const linked = await fs.realpath(user).catch(() => user);
			path = linked.endsWith(`.${fileExtension}`) ? linked : user;
		} else if ((await fs.lstat(path).catch(() => undefined))?.isSymbolicLink()) {
			// A project file arrives with a clone, and saving in it would copy its target's keys into
			// the working tree.
			throw new CrustError(
				"VALIDATION",
				`${path} is a symbolic link; replace it with a file to save in it`,
			);
		}
		// The store keeps the file's other keys, holds its lock, so another config or process saving
		// at the same time keeps its key, and replaces the file in one step.
		const saved = path;
		const file = await fileAt(saved);
		await file.patch(values).catch((error: unknown) => {
			throw fileError(error, saved, "save");
		});
		return saved;
	};
	// One save of this config at a time, in call order; the lock alone would let a later call go first.
	let saving: Promise<unknown> = Promise.resolve();
	const queued = <T>(task: () => Promise<T>): Promise<T> => {
		const next = saving.then(task);
		saving = next.catch(() => {});
		return next;
	};
	const save = (values: FileValues, toProject: boolean): Promise<string> => {
		const projectPath = toProject ? projectFile() : undefined;
		return queued(() => saveNow(values, projectPath));
	};

	/** Where a file may set `key`, one place per file, project file first as it wins: `set "region" in acme.config.json`. */
	const inFiles = async (key: string) =>
		[...(inProject(key) ? [projectName] : []), ...(inUser(key) ? [await userPath()] : [])].map(
			(file) => `set "${key}" in ${file}`,
		);

	const config = {
		flag: (key: string) => ({ ...settings[key], config: `${prefix}${key}` }),
		get: async (key: string) => {
			const def = settingOf(key);
			const { value } = await resolve(key, def, filesOnce(toStderr));
			if (value === undefined && def.required) {
				const variables = [def.env ?? []].flat();
				const places = [
					...(variables.length > 0 ? [`set environment variable ${variables.join(" or ")}`] : []),
					...(await inFiles(key)),
				];
				// As a flag's error lists them, without "also": a setting has no command line to come first.
				throw new CrustError(
					"VALIDATION",
					`Missing setting "${key}" of ${name}. You can${
						places.length === 1
							? ` ${places[0]}`
							: `:\n${places.map((place) => `  - ${place}`).join("\n")}`
					}`,
				);
			}
			return value;
		},
		list: () => listSettings(settings, filesOnce(toStderr)),
		set: async (
			values: ConfigValues<ConfigSettings, string>,
			target?: { readonly project?: true },
		) => {
			// Copied and queued before anything is awaited: saves apply in call order, and the values
			// checked are the values saved. Each key is a setting's, whatever its value, before any
			// file is looked for.
			const entries = Object.entries(values).map(
				([key, value]) =>
					[
						key,
						settingOf(key),
						Array.isArray(value) ? [...(value as ReadonlyArray<unknown>)] : value,
					] as const,
			);
			const patch = Object.fromEntries(entries.map(([key, , value]) => [key, value]));
			const projectPath = target?.project === true ? projectFile() : undefined;
			await queued(async () => {
				// A value the setting's rules refuse would fail every command that reads it.
				for (const [key, def, value] of entries) {
					if (value === undefined) {
						continue;
					}
					const words = fileWords(key, def, value, "set()");
					for (const word of typeof words === "string" ? [words] : words) {
						await convert(def, word, `"${key}"`);
					}
				}
				await saveNow(patch, projectPath);
			});
		},
		jsonSchema: (target?: { readonly project: true }) => {
			// The keys the config was defined with: the caller's groups may have changed since.
			const fileKeys = new Set(target?.project === true ? projectKeys : userKeys);
			return jsonSchema(
				name,
				Object.fromEntries(Object.entries(settings).filter(([key]) => fileKeys.has(key))),
			);
		},
	};
	return {
		config: Object.freeze(config),
		runtime: {
			name,
			prefix,
			keys,
			settings,
			hasUser,
			hasProject,
			userName,
			projectName,
			mayWarn,
			warnings,
			inUser,
			inProject,
			inFiles,
			findSetting,
			settingOf,
			readFiles,
			filesOnce,
			save,
		},
	};
}

// Like the runtime identity, the type proof does not survive copying the public methods.
declare class ConfigHandle {
	protected readonly config: never;
}

type Run = { readonly warned: Set<string>; over: boolean };

const configs = /* @__PURE__ */ new WeakMap<object, ReturnType<typeof createConfig>["runtime"]>();

function runtimeOf(config: ConfigHandle) {
	const runtime = configs.get(config);
	if (!runtime) {
		throw new CrustError("DEFINITION", "Expected a config returned by defineConfig()");
	}
	return runtime;
}

/** Bind `config.flag()` defaults from the files and document the settings in this subtree. */
export function configFlags(
	config: ConfigHandle,
): Extension<
	NoKeys,
	[],
	NoKeys,
	readonly [],
	never,
	NoKeys,
	NoKeys,
	`crust:config:${string}`,
	"subtree",
	"flags:config"
> {
	const {
		name,
		prefix,
		settings,
		keys,
		hasUser,
		hasProject,
		userName,
		projectName,
		mayWarn,
		warnings,
		inUser,
		inProject,
		inFiles,
		findSetting,
		readFiles,
	} = runtimeOf(config);

	// Begin before the first await: flags and subsequent get()/list() calls warn once per run.
	const startRun = (ctx: { defer(cleanup: () => void): void }) => {
		if (!mayWarn) {
			return;
		}
		warnings.runs ??= new (process.getBuiltinModule("node:async_hooks").AsyncLocalStorage)<Run>();
		const run: Run = { warned: new Set(), over: false };
		// Not `run()`: a hook cannot wrap the rest of its invocation.
		warnings.runs.enterWith(run);
		ctx.defer(() => void (run.over = true));
	};

	/**
	 * The files' values for the config flags the run left out, as the words core converts, and for
	 * each flag no file gave, where a file may set it.
	 */
	const fromFilesFor = async (ctx: ExtensionContext) => {
		const wanted = Object.entries(ctx.command.flags).flatMap(([flagName, flag]) => {
			const source = ctx.input.sources.flags[flagName];
			if (
				flag.config?.startsWith(prefix) !== true ||
				(source !== undefined && source !== "default")
			) {
				return [];
			}
			const key = flag.config.slice(prefix.length);
			const def = findSetting(key);
			return def === undefined ? [] : [{ flagName, flag, key, def }];
		});
		// No file is read, and none can fail, for a command whose config flags the run gave.
		if (wanted.length === 0) {
			return;
		}
		const read = await readFiles((line) => ctx.stderr(line));
		const flags: Record<string, string | Array<string>> = {};
		let hints: Record<string, ReadonlyArray<string>> | undefined;
		for (const { flagName, flag, key, def } of wanted) {
			// Converted here, so an error names the file; core converts the same words again.
			const file = await fromFiles(key, def, read);
			if (file === undefined) {
				// Core names a hint only for a required flag.
				if (flag.required) {
					hints ??= {};
					hints[flagName] = await inFiles(key);
				}
				continue;
			}
			// In the shape of the flag that takes it, which a command may make differ from the setting.
			const { words } = file;
			if (flag.multiple) {
				flags[flagName] = typeof words === "string" ? [words] : words;
				continue;
			}
			const word = typeof words === "string" ? words : words[0];
			if (word !== undefined) {
				flags[flagName] = word;
			}
		}
		bindDefaults(ctx, hints ? { flags, hints: { flags: hints } } : { flags });
	};

	const where = [
		...(hasProject ? [`${projectName} (the nearest from the working directory up)`] : []),
		...(hasUser ? [`${userName} in the configuration directory of ${name}`] : []),
	];
	/** The one file that may hold `key`, when the config has two. */
	const only = (key: string) =>
		!hasUser || !hasProject || (inUser(key) && inProject(key))
			? ""
			: ` (${inUser(key) ? userName : projectName} only)`;
	const width = Math.max(0, ...keys.map((key) => key.length));
	return (
		defineExtension(`crust:config:${name}`)
			.owns({ flags: { config: { shared: true } } })
			.setup(startRun)
			// Only when the action will run, so `--help` reads no file, and after every setup, so what
			// `--input` gave and where a `-C` flag went are settled, whatever the `.extend()` order.
			.defaults(fromFilesFor)
			.sections(() => [
				{
					command: [],
					title: "Configuration",
					body: [
						`A flag for a setting that the run does not give takes its environment variable, then ${where.join(", then ")}, then its default.`,
						...Object.entries(settings)
							.filter(([, def]) => !def.hidden)
							.map(([key, def]) =>
								`${key.padEnd(width)}  ${formatDescription({ description: def.description, default: def.default, choices: def.choices, env: def.env })}${only(key)}`.trimEnd(),
							),
					].join("\n"),
				},
			])
	);
}

export interface ConfigCommandOptions {
	/** The management command's name in this subtree. @default "config" */
	readonly commandName?: string | undefined;
}

type KeyArg<Key extends string> = {
	readonly name: "key";
	readonly type: "string";
	readonly choices: Array<Key>;
	readonly required: true;
	readonly description: "A setting";
};

type ConfigCommandDefinition<
	Name extends string,
	Key extends string,
	F extends FlagsDef,
> = CommandDefinition<
	Name,
	readonly [],
	CommandShape<
		[],
		NoKeys,
		{
			list: CommandShape<[], NoKeys, NoKeys, void, NoKeys, undefined>;
			get: CommandShape<readonly [KeyArg<Key>], NoKeys, NoKeys, void, NoKeys, undefined>;
			set: CommandShape<
				readonly [
					KeyArg<Key>,
					{
						readonly name: "value";
						readonly type: "string";
						readonly required: true;
						readonly description: "Its value";
					},
				],
				F,
				NoKeys,
				void,
				NoKeys,
				undefined
			>;
			unset: CommandShape<readonly [KeyArg<Key>], F, NoKeys, void, NoKeys, undefined>;
		},
		void,
		NoKeys,
		undefined
	>
>;

type Management<
	Commands extends ReadonlyArray<AnyCommandDefinition> = ReadonlyArray<AnyCommandDefinition>,
> = Extension<
	NoKeys,
	[],
	NoKeys,
	Commands,
	never,
	NoKeys,
	NoKeys,
	`crust:config-command:${string}`,
	"subtree"
>;

type NamedManagement<Name extends string, S, UK, PK> = Management<
	readonly [
		ConfigCommandDefinition<
			Name,
			keyof S & string,
			[UK] extends [never] ? NoKeys : [PK] extends [never] ? NoKeys : Required<ProjectFlag>
		>,
	]
>;

/** Add list, get, set and unset under `config` (or `commandName`) in this subtree. */
export function configCommand<
	S extends ConfigSettings,
	UK extends keyof S & string,
	PK extends keyof S & string,
>(
	config: Config<S, UK, PK>,
	options?: { readonly commandName?: undefined },
): NamedManagement<"config", S, UK, PK>;
export function configCommand<
	S extends ConfigSettings,
	UK extends keyof S & string,
	PK extends keyof S & string,
	const Name extends string,
>(
	config: Config<S, UK, PK>,
	options: { readonly commandName: Name },
): string extends Name ? Management : NamedManagement<Name, S, UK, PK>;
// A possibly missing name proves neither the default nor the supplied path.
export function configCommand(config: ConfigHandle, options?: ConfigCommandOptions): Management;
export function configCommand(
	config: ConfigHandle,
	options: ConfigCommandOptions = {},
): Management {
	const {
		name,
		keys,
		settings,
		settingOf,
		hasUser,
		hasProject,
		projectName,
		inUser,
		filesOnce,
		save,
	} = runtimeOf(config);
	const commandName = options.commandName ?? "config";
	const width = Math.max(0, ...keys.map((key) => key.length));
	// Actions receive the routed snapshot, but only hooks know its canonical path.
	const paths = new WeakMap<CommandSnapshot, string>();
	const key = {
		name: "key",
		type: "string",
		choices: keys,
		required: true,
		description: "A setting",
	} as const;
	// `--project` exists only when there are two files to choose from; the actions read it as
	// optional, and a config with one file saves in it.
	const inProjectFlag: ProjectFlag = {};
	if (hasUser && hasProject) {
		inProjectFlag.project = {
			type: "boolean",
			description: `Use ${projectName}, not your own file`,
		};
	}
	const toProject = (setting: string, projectFlag: boolean | undefined) => {
		const project = !hasUser || projectFlag === true;
		if (!project && !inUser(setting)) {
			throw new CrustError(
				"VALIDATION",
				`"${setting}" is a setting of ${projectName}: pass --project`,
			);
		}
		return project;
	};
	const command: ConfigCommandDefinition<string, string, ProjectFlag> = defineCommand(commandName, {
		description: "Read and change settings",
	})
		.add(
			defineCommand("list", { description: "Show every setting, its value and its source" }).action(
				async ({ stdout, stderr }) => {
					const entries = await listSettings(
						settings,
						filesOnce((line) => stderr(line)),
					);
					const rows = entries.map(({ key: setting, value, source }) => ({
						setting,
						shownValue: value === undefined ? "" : shown(value, ","),
						source,
					}));
					const valueWidth = Math.max(0, ...rows.map(({ shownValue }) => shownValue.length));
					for (const { setting, shownValue, source } of rows) {
						stdout(`${setting.padEnd(width)}  ${shownValue.padEnd(valueWidth)}  ${origin(source)}`);
					}
				},
			),
		)
		.add(
			defineCommand("get", { description: "Print a setting's value" })
				.args(key)
				.action(async ({ args, stdout, stderr }) => {
					const { value } = await resolve(
						args.key,
						settingOf(args.key),
						filesOnce((line) => stderr(line)),
					);
					if (value !== undefined) {
						stdout(shown(value, "\n"));
					}
				}),
		)
		.add(
			defineCommand("set", { description: "Save a setting" })
				.args(key, { name: "value", type: "string", required: true, description: "Its value" })
				.flags(inProjectFlag)
				.action(async (ctx) => {
					const { args, flags, stdout } = ctx;
					const def = settingOf(args.key);
					const value = await convert(def, args.value, `"${args.key}"`);
					// Saving `undefined` would remove the setting: "" for a boolean, or only delimiters.
					if (value === undefined) {
						throw new CrustError(
							"PARSE",
							`No value for "${args.key}" in "${args.value}"; to remove it, run ${paths.get(ctx.command) ?? commandName} unset ${flags.project === true ? "--project " : ""}${args.key}`,
						);
					}
					// A `parse` setting keeps what the user typed, as a file holds it: a `multiple` one as
					// its list of texts, split as core splits a variable's text.
					const saved =
						def.parse === undefined
							? value
							: !def.multiple
								? args.value
								: def.delimiter === undefined
									? [args.value]
									: args.value.split(def.delimiter).filter((text) => text !== "");
					const path = await save({ [args.key]: saved }, toProject(args.key, flags.project));
					stdout(`Saved ${args.key} in ${path}`);
				}),
		)
		.add(
			defineCommand("unset", { description: "Remove a setting from a file" })
				.args(key)
				.flags(inProjectFlag)
				.action(async ({ args, flags, stdout }) => {
					const path = await save({ [args.key]: undefined }, toProject(args.key, flags.project));
					stdout(`Removed ${args.key} from ${path}`);
				}),
		);
	return defineExtension(`crust:config-command:${name}`)
		.add(command)
		.preRun((ctx) => {
			if (ctx.commandPath.at(-1) === "set" && ctx.commandPath.at(-2) === commandName) {
				paths.set(ctx.command, ctx.commandPath.slice(1, -1).join(" "));
			}
		});
}

/** What a user writes in a file for one setting: the text type for `parse`, never the parsed value. */
function settingSchema(def: ConfigSetting): JsonObject {
	let item: JsonObject;
	if (def.choices === undefined) {
		item = { type: def.parse === undefined ? def.type : "string" };
		// Each bound read once, so the value stated is the value checked.
		const { min, max } = def;
		if (typeof min === "number" && Number.isFinite(min)) {
			item.minimum = min;
		}
		if (typeof max === "number" && Number.isFinite(max)) {
			item.maximum = max;
		}
	} else {
		item = { enum: [...def.choices] };
	}
	// Built in this key order: the file's schema lists them so.
	const schema: JsonObject = def.multiple ? { type: "array", items: item } : item;
	if (def.description !== undefined) {
		schema.description = def.description;
	}
	if (def.default !== undefined) {
		schema.default = Array.isArray(def.default)
			? [...(def.default as ReadonlyArray<JsonValue>)]
			: def.default;
	}
	return schema;
}

function jsonSchema(name: string, settings: ConfigSettings): JsonObject {
	return {
		$schema: "https://json-schema.org/draft/2020-12/schema",
		title: `${name} config file`,
		type: "object",
		properties: {
			$schema: { type: "string" },
			...Object.fromEntries(
				Object.entries(settings).map(([key, def]) => [key, settingSchema(def)]),
			),
		},
		additionalProperties: false,
	};
}
