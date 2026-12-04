// The data files `crust build` writes for a URL spec below its artifact directory, beside the whole
// spec: an index of the generated top-level commands, which a built CLI reads at start, and the part
// of the spec each top-level group needs, which its command reads when first used.
import { defineCommand } from "@crustjs/core";
import type { CommandConfig, CommandSnapshot } from "@crustjs/core";
import { isJsonObject } from "@crustjs/utils/json";
import type { JsonObject, JsonValue } from "@crustjs/utils/json";

import type { SpecDocument } from "./api-command.ts";
import {
	groupChildren,
	groupMeta,
	groupTree,
	operationCommand,
	operationMeta,
} from "./commands.ts";
import type {
	AddedCommands,
	GenerateOptions,
	GeneratedDefinition,
	OperationMeta,
} from "./commands.ts";
import type { CommandPlan } from "./lint.ts";
import { kebab } from "./names.ts";
import type { Operation } from "./operations.ts";
import { commandExtras } from "./overrides.ts";
import { givenSchema } from "./schema.ts";
import { BUILT_SPEC_FILE } from "./spec-source.ts";
import {
	METHODS,
	childValue,
	isLocalRef,
	list,
	pathItem,
	pointerKeys,
	record,
	specPaths,
} from "./spec-traversal.ts";

export const INDEX_FILE = "index.json";
// The layout this version writes and reads; a built CLI rejects an index of another.
const INDEX_VERSION = 1;
const ROOT_FILE = "root.json";
// A spec whose `$ref`s are so connected that each group reaches most of it (Stripe's) would ship
// it many times over; past this many times its size, every command reads the whole spec instead.
const MAX_SLICES_RATIO = 2;
// A group file's name keeps this many characters of the group's, far below file system limits.
const MAX_FILE_NAME = 64;

/** What a built CLI reads at start: enough to add the generated top-level commands without a slice. */
export interface SpecIndex {
	readonly version: typeof INDEX_VERSION;
	/** The generated root commands, in order. */
	readonly commands: ReadonlyArray<{
		readonly name: string;
		/** Its metadata, with the override's package keys (`CommandExtras`) as JSON. */
		readonly meta: OperationMeta;
		readonly operationId: string;
		/** The data file its operation is read from. */
		readonly file: string;
	}>;
	/** The top-level groups, in order; a group of added commands only has no operations and no `file`. */
	readonly groups: ReadonlyArray<{
		readonly name: string;
		readonly meta: Pick<CommandConfig, "description">;
		/** Its generated commands' operations, at any depth. */
		readonly operationIds: ReadonlyArray<string>;
		readonly file?: string;
	}>;
}

/**
 * The data files for the generated commands `plans` and the added commands `added`, by path below
 * the artifact directory: `index.json`, `root.json` for the root commands and a slice per top-level
 * group (`groups/g-<name>.json`), each the part of `spec` its operations need. When the slices would
 * total more than twice `specText` (the spec as `spec.json` holds it), the index points every
 * command at `spec.json` and no slice is written.
 */
export function specDataFiles(
	spec: SpecDocument,
	specText: string,
	plans: ReadonlyArray<CommandPlan>,
	added: ReadonlyArray<AddedCommands>,
): Map<string, string> {
	const tree = groupTree(plans, added);
	const byGroup = Map.groupBy(
		plans.filter(({ group }) => group !== ""),
		({ group }) => firstWord(group),
	);
	const files = groupFiles(byGroup);
	// An override's output schema may `$ref` what none of its operations does.
	const slice = (planned: ReadonlyArray<CommandPlan>) =>
		JSON.stringify(
			sliceSpec(
				spec,
				planned.map(({ op }) => op),
				planned.flatMap(({ fields }) => givenSchema(fields.outputSchema) ?? []),
			),
		);
	const slices = new Map<string, string>();
	if (tree.plans.length > 0) {
		slices.set(ROOT_FILE, slice(tree.plans));
	}
	for (const { file, plans: groupPlans } of files.values()) {
		slices.set(file, slice(groupPlans));
	}
	const { Buffer } = process.getBuiltinModule("node:buffer");
	let size = 0;
	for (const text of slices.values()) {
		size += Buffer.byteLength(text);
	}
	const whole = size > MAX_SLICES_RATIO * Buffer.byteLength(specText);
	const fileOf = (file: string) => (whole ? BUILT_SPEC_FILE : file);
	const index: SpecIndex = {
		version: INDEX_VERSION,
		commands: tree.plans.map((plan) => ({
			name: plan.name,
			meta: operationMeta(plan),
			operationId: plan.op.id,
			file: fileOf(ROOT_FILE),
		})),
		groups: [...tree.groups.keys()].map((name) => {
			const file = files.get(name)?.file;
			return {
				name,
				meta: groupMeta(spec, name),
				operationIds: (byGroup.get(name) ?? []).map(({ op }) => op.id),
				...(file !== undefined && { file: fileOf(file) }),
			};
		}),
	};
	return new Map([[INDEX_FILE, JSON.stringify(index)], ...(whole ? [] : slices)]);
}

/** A top-level group's plans and the file its slice is written to. */
interface GroupFile {
	readonly plans: ReadonlyArray<CommandPlan>;
	file: string;
}

/**
 * Each group's plans with its file name, in the order of `groups`: `groups/g-<kebab-case name>.json`,
 * which no Windows device name can be, a long name cut short and ended by a hash of the group's,
 * and `.2`, `.3`... after it for names that come out alike (also by case), numbered in code unit
 * order of the names so every build and platform agrees.
 */
function groupFiles(
	groups: ReadonlyMap<string, ReadonlyArray<CommandPlan>>,
): Map<string, GroupFile> {
	const files = new Map<string, GroupFile & { readonly name: string }>();
	for (const [group, plans] of groups) {
		const words = kebab(group);
		const short =
			words.length <= MAX_FILE_NAME
				? words
				: `${words.slice(0, MAX_FILE_NAME)}-${process.getBuiltinModule("node:crypto").createHash("sha256").update(group).digest("hex").slice(0, 12)}`;
		const name = `g-${short}`;
		files.set(group, { name, plans, file: `groups/${name}.json` });
	}
	// Sorted only to number names that come out alike; the map keeps the order of `groups`.
	const taken = new Map<string, number>();
	for (const [, groupFile] of [...files].toSorted(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) {
		const count = (taken.get(groupFile.name) ?? 0) + 1;
		taken.set(groupFile.name, count);
		if (count > 1) {
			groupFile.file = `groups/${groupFile.name}.${count}.json`;
		}
	}
	return files;
}

/**
 * The part of `spec` the `operations` need, which the operation model reads them from as from the
 * spec: its `openapi`, `swagger` and `security`; each operation's path item with only those
 * operations among its own methods and its `$ref` kept, so it resolves as in the spec (its own
 * methods and fields over its target's), with its other own methods, when it has a `$ref`, replaced
 * by placeholders that are no operation and still hide the target's; and every local `$ref` target reached from them, at the same pointer, also from `roots`
 * (other values whose `$ref`s must resolve). So a slice's operations are some of the spec's, at the
 * same paths, and include `operations`. No `tags`: kebab-case names have no spaces, so only a
 * top-level group matches a tag, and the index holds its description.
 */
function sliceSpec(
	spec: SpecDocument,
	operations: ReadonlyArray<Pick<Operation, "method" | "path">>,
	roots: ReadonlyArray<JsonValue> = [],
): SpecDocument {
	const methods = new Set<string>(METHODS);
	const kept = Map.groupBy(operations, ({ path }) => path);
	const paths: JsonObject = {};
	for (const [path, item] of Object.entries(specPaths(spec))) {
		const own = kept.get(path);
		if (own === undefined || typeof item !== "object" || item === null) {
			continue;
		}
		const referencing = Object.hasOwn(item, "$ref");
		put(
			paths,
			path,
			Object.fromEntries(
				Object.entries(item).flatMap(([key, value]): Array<[string, JsonValue]> =>
					!methods.has(key) || own.some(({ method }) => method === key)
						? [[key, value]]
						: // A method left out must still hide its `$ref` target's, as it does in the spec: a
							// deprecated operation without an operationId is none, and is not reported.
							referencing
							? [[key, { deprecated: true }]]
							: [],
				),
			),
		);
	}
	const slice: JsonObject = {};
	for (const key of ["openapi", "swagger", "security"]) {
		const value = childValue(spec, key);
		if (value !== undefined) {
			slice[key] = value;
		}
	}
	slice.paths = paths;

	const refs = new Set<string>();
	const walked = new WeakSet<object>();
	const pending: Array<JsonValue | undefined> = [paths, ...roots];
	while (pending.length > 0) {
		const value = pending.pop();
		if (typeof value !== "object" || value === null || walked.has(value)) {
			continue;
		}
		walked.add(value);
		const ref = isJsonObject(value) ? value.$ref : undefined;
		if (isLocalRef(ref) && !refs.has(ref)) {
			refs.add(ref);
			const keys = pointerKeys(ref);
			// `#` is the whole document.
			if (keys?.length === 0) {
				return spec;
			}
			const target = keys === undefined ? undefined : copyTarget(spec, slice, keys);
			if (target !== undefined) {
				pending.push(target);
			}
		}
		for (const child of Object.values(value)) {
			pending.push(child);
		}
	}
	return slice;
}

/**
 * Copies the value at `keys` in `spec` to the same place in `slice`, creating the objects and arrays
 * on the way, and returns it; `undefined` when it does not exist or `slice` already holds it.
 */
function copyTarget(
	spec: SpecDocument,
	slice: JsonObject,
	keys: ReadonlyArray<string>,
): JsonValue | undefined {
	let source: JsonValue = spec;
	let target: JsonObject | ReadonlyArray<JsonValue> = slice;
	for (const [position, key] of keys.entries()) {
		const next = childValue(source, key);
		if (next === undefined) {
			return undefined;
		}
		const held = childValue(target, key);
		// The spec's own value is there, with everything below it.
		if (held === next) {
			return undefined;
		}
		if (position === keys.length - 1) {
			put(target, key, next);
			return next;
		}
		if (typeof next !== "object" || next === null) {
			return undefined;
		}
		let child = held;
		if (child === undefined) {
			child = Array.isArray(next) ? [] : {};
			put(target, key, child);
		}
		// A value the slice holds that is no object or array has nothing below it to copy into.
		if (typeof child !== "object" || child === null) {
			return undefined;
		}
		source = next;
		target = child;
	}
	return undefined;
}

/** Sets an own property, also one named `__proto__`. */
function put(target: JsonObject | ReadonlyArray<JsonValue>, key: string, value: JsonValue): void {
	Object.defineProperty(target, key, {
		value,
		enumerable: true,
		writable: true,
		configurable: true,
	});
}

const isText = (field: JsonValue | undefined) => typeof field === "string";
const isMeta = (field: JsonValue | undefined) => {
	const meta = record(field);
	return (
		meta !== undefined &&
		(meta.description === undefined || isText(meta.description)) &&
		(meta.hidden === undefined || typeof meta.hidden === "boolean")
	);
};

/** Whether `value`, read from a built CLI's `index.json`, is an index of this version's layout. */
export function isSpecIndex(index: JsonObject): index is JsonObject & SpecIndex {
	return (
		index.version === INDEX_VERSION &&
		list(index.commands)?.every((entry) => {
			const command = record(entry);
			return (
				command !== undefined &&
				isText(command.name) &&
				isMeta(command.meta) &&
				isText(command.operationId) &&
				isText(command.file)
			);
		}) === true &&
		list(index.groups)?.every((entry) => {
			const group = record(entry);
			return (
				group !== undefined &&
				isText(group.name) &&
				isMeta(group.meta) &&
				list(group.operationIds)?.every(isText) === true &&
				(group.file === undefined || isText(group.file))
			);
		}) === true
	);
}

/**
 * `spec` as the operation model reads only the operations `operationIds` from it: every other
 * operation of its `paths` is copied without its operationId, which leaves it out, and the rest of
 * the spec stays, so every `$ref` resolves as before.
 */
export function onlyOperations(
	spec: SpecDocument,
	operationIds: ReadonlySet<string>,
): SpecDocument {
	const methods = new Set<string>(METHODS);
	const paths: JsonObject = {};
	for (const [path, item] of Object.entries(specPaths(spec))) {
		// A path item behind a `$ref` is copied resolved, so its operations are filtered too.
		const raw = record(item);
		const entries = raw && pathItem(spec, raw);
		put(
			paths,
			path,
			entries === undefined
				? item
				: Object.fromEntries(
						Object.entries(entries).map(([key, value]): [string, JsonValue] => {
							const operation = methods.has(key) ? record(value) : undefined;
							const operationId = operation?.operationId;
							if (
								operation === undefined ||
								typeof operationId !== "string" ||
								operationIds.has(operationId)
							) {
								return [key, value];
							}
							const { operationId: _operationId, ...rest } = operation;
							return [key, rest];
						}),
					),
		);
	}
	return { ...spec, paths };
}

/** A data file of a built CLI, and the plans of generated operations in it. */
export interface DataFile {
	readonly spec: SpecDocument;
	readonly plans: (operationIds: ReadonlyArray<string>) => Array<CommandPlan>;
	/** The plan of one generated operation in it. */
	readonly plan: (operationId: string) => CommandPlan;
}

/**
 * The generated top-level commands of a built CLI, from its index: each reads its data file, through
 * `planned`, only when its recipe runs. `added` are the app's own commands, as for the whole spec.
 */
export function indexedCommands(
	index: SpecIndex,
	added: ReadonlyArray<AddedCommands>,
	options: Omit<GenerateOptions, "spec">,
	planned: (file: string) => DataFile,
): Array<GeneratedDefinition> {
	return [
		...index.commands.map(({ name, meta, operationId, file }) =>
			operationCommand(name, meta, () => {
				const { spec, plan } = planned(file);
				return { plan: plan(operationId), options: { ...options, spec } };
			}),
		),
		...groupTree([], added).added,
		...index.groups.map(({ name, meta, operationIds, file }) =>
			defineCommand(name, meta, (command) => {
				let spec: SpecDocument = {};
				let plans: Array<CommandPlan> = [];
				if (file !== undefined) {
					const data = planned(file);
					spec = data.spec;
					plans = data.plans(operationIds);
				}
				const node = groupTree(plans, added).groups.get(name) ?? groupTree([], []);
				return command.add(...groupChildren(node, name, { ...options, spec }));
			}),
		),
	];
}

const planPath = ({ group, name }: CommandPlan) => (group === "" ? name : `${group} ${name}`);

/** The first word of a group or command path: the top-level group, or a root command. */
function firstWord(path: string): string {
	const space = path.indexOf(" ");
	return space === -1 ? path : path.slice(0, space);
}

/**
 * The paths (such as `"users list"`) of the planned commands the app lacks, or holds with other
 * arguments or without their flags, below the command that holds the most of them (any command,
 * since `acme.commands` may be added below one); `undefined` when the app holds none of them.
 */
export function missingCommands(
	snapshot: CommandSnapshot,
	plans: ReadonlyArray<CommandPlan>,
): Array<string> | undefined {
	if (plans.length === 0) {
		return [];
	}
	const tops = new Set(plans.map((plan) => firstWord(planPath(plan))));
	let fewest: Array<string> | undefined;
	const nodes = [snapshot];
	for (const node of nodes) {
		const children = Object.keys(node.subCommands);
		if (children.some((name) => tops.has(name))) {
			const missing = plans.flatMap((plan) => (holds(node, plan) ? [] : [planPath(plan)]));
			if (fewest === undefined || missing.length < fewest.length) {
				fewest = missing;
			}
		}
		nodes.push(...Object.values(node.subCommands));
	}
	return fewest === undefined || fewest.length === plans.length ? undefined : fewest;
}

/** Whether `node` holds the planned command, as {@link isPlannedCommand} tells, at the plan's path below it. */
function holds(node: CommandSnapshot, plan: CommandPlan): boolean {
	let command: CommandSnapshot | undefined = node;
	for (const word of [...(plan.group === "" ? [] : plan.group.split(" ")), plan.name]) {
		command = Object.hasOwn(command.subCommands, word) ? command.subCommands[word] : undefined;
		if (command === undefined) {
			return false;
		}
	}
	return isPlannedCommand(command, plan);
}

/**
 * Whether `command` is the planned command: it declares `.output()` and has the plan's description,
 * hidden state, package keys and arguments, and at least its flags. Its `sections` may differ: an
 * Extension can document a generated command.
 */
export function isPlannedCommand(command: CommandSnapshot, plan: CommandPlan): boolean {
	const args = plan.inputs.filter(({ kind }) => kind === "arg").map(({ name }) => name);
	const { name: _name, description, hidden, sections: _sections, ...extras } = command.meta;
	const meta = operationMeta(plan);
	return (
		command.output === true &&
		description === meta.description &&
		(hidden === true) === (meta.hidden === true) &&
		process.getBuiltinModule("node:util").isDeepStrictEqual(extras, commandExtras(plan.fields)) &&
		command.args.length === args.length &&
		command.args.every(({ name }, position) => name === args[position]) &&
		plan.inputs.every(({ kind, name }) => kind === "arg" || Object.hasOwn(command.flags, name))
	);
}
