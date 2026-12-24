import { isPlainObject } from "@crustjs/utils/json";
import type { JsonObject } from "@crustjs/utils/json";
import type { StandardJSONSchema, StandardSchema, StandardTyped } from "@crustjs/utils/schema";

import type { ContextBag, ContextFactory } from "../api/context.ts";
import type { UseSource } from "../api/extension.ts";
import { defineCommand } from "../command/crust.ts";
import type { AnyCommandDefinition, CommandConfig, CommandBuilder } from "../command/crust.ts";
// The generated commands: one per planned operation, in groups, with the app's own commands added.
import { CrustError } from "../errors.ts";
import { declareResult } from "../parsing/schema.ts";
import type { ArgDef, CommandExtras, CommandValues, FlagDef } from "../types.ts";
import { nextPage } from "./api-command.ts";
import type { SpecDocument, SentPage } from "./api-command.ts";
import { fetchNextPage } from "./client.ts";
import type { ApiClient } from "./client.ts";
import type { DefineApiOptions } from "./define-api.ts";
import { boundNames } from "./lint.ts";
import type { CommandPlan, PlannedInput } from "./lint.ts";
import { kebab } from "./names.ts";
import { commandExtras } from "./overrides.ts";
import type { OperationOverride } from "./overrides.ts";
import { buildRequest, readOperationResponse } from "./request.ts";
import type { OperationRequest, ParamTables } from "./request.ts";

/**
 * A generated or added definition. Its shape and Contexts are open: a generated command's are
 * known only at run time, and the handle's types declare its Contexts (the client and the
 * `.use()`d sources) for `.add()` to check.
 */
export type GeneratedDefinition = AnyCommandDefinition;
import { flagValue, standaloneSchema } from "./schema.ts";
import type { SchemaField } from "./schema.ts";
import { list, record } from "./spec-traversal.ts";

/** A generated operation command's metadata. */
export type OperationMeta = Pick<CommandConfig, "description" | "hidden"> & CommandExtras;

/** A `bind` entry of an override. */
type Bind = NonNullable<NonNullable<OperationOverride["bind"]>[string]>;

/** What a confirmation handler resolves to: nothing or `true` confirms, `false` declines. */
export type ConfirmResult = void | boolean;

/** What every generated command shares. */
export interface GenerateOptions {
	readonly spec: SpecDocument;
	/** Let the optional preview command reuse the plan that built this operation. */
	readonly register?:
		| ((group: string, name: string, plan: CommandPlan, spec: SpecDocument) => void)
		| undefined;
	readonly client: ContextFactory<"api", void, ApiClient>;
	/** The app's sources from `.use()`, which every generated command `.use()`s too. */
	readonly sources: ReadonlyArray<UseSource>;
	readonly onConfirm?:
		| ((ctx: ContextBag, message: string) => ConfirmResult | Promise<ConfirmResult>)
		| undefined;
	readonly baseUrl: string;
	readonly paginate?: DefineApiOptions["paginate"];
}

/** The app's own commands for a group path, from `.add()`. */
export interface AddedCommands {
	readonly group: string;
	readonly definitions: ReadonlyArray<GeneratedDefinition>;
}

/** The commands of a group path: generated ones by plan, the app's own, and its subgroups. */
export interface GroupNode {
	readonly plans: Array<CommandPlan>;
	readonly added: Array<GeneratedDefinition>;
	readonly groups: Map<string, GroupNode>;
}

const VENDOR = "crustjs/openapi";

/**
 * The root commands and top-level groups for `plans` (each a generated command in its group) and
 * `added` (the app's commands in theirs). A group lists its generated commands, then its added
 * ones, then its subgroups.
 */
export function generateCommands(
	plans: ReadonlyArray<CommandPlan>,
	added: ReadonlyArray<AddedCommands>,
	options: GenerateOptions,
): Array<GeneratedDefinition> {
	return groupChildren(groupTree(plans, added), "", options);
}

/** The root group of `plans` and `added`, each in its group path; groups in the order they first appear. */
export function groupTree(
	plans: ReadonlyArray<CommandPlan>,
	added: ReadonlyArray<AddedCommands>,
): GroupNode {
	const root: GroupNode = { plans: [], added: [], groups: new Map() };
	const nodeAt = (group: string): GroupNode => {
		let node = root;
		for (const word of group === "" ? [] : group.split(" ")) {
			let child = node.groups.get(word);
			if (child === undefined) {
				node.groups.set(word, (child = { plans: [], added: [], groups: new Map() }));
			}
			node = child;
		}
		return node;
	};
	for (const plan of plans) {
		nodeAt(plan.group).plans.push(plan);
	}
	for (const { group, definitions } of added) {
		nodeAt(group).added.push(...definitions);
	}
	return root;
}

/** A group's commands, then its subgroups as commands that hold theirs. */
export function groupChildren(
	node: GroupNode,
	path: string,
	options: GenerateOptions,
): Array<GeneratedDefinition> {
	return [
		...node.plans.map((plan) =>
			operationCommand(path, plan.name, operationMeta(plan), () => ({ plan, options })),
		),
		...node.added,
		...[...node.groups].map(([word, child]): GeneratedDefinition => {
			const group = path === "" ? word : `${path} ${word}`;
			return defineCommand(word, groupMeta(options.spec, group)).defer((command) =>
				command.add(...groupChildren(child, group, options)),
			);
		}),
	];
}

/** The metadata of a group's command. */
export function groupMeta(spec: SpecDocument, group: string): Pick<CommandConfig, "description"> {
	const description = tagDescription(spec, group);
	return description === undefined ? {} : { description };
}

/** The metadata of a planned operation's command: its override's package keys, then description and hidden. */
export function operationMeta(plan: CommandPlan): OperationMeta {
	const description = plan.fields.description ?? plan.op.summary;
	return {
		...commandExtras(plan.fields),
		...(description !== undefined && { description }),
		...(plan.fields.hidden !== undefined && { hidden: plan.fields.hidden }),
	};
}

/** The description of the spec's tag whose kebab-case name is the group path, as a group's. */
function tagDescription(spec: SpecDocument, group: string): string | undefined {
	const tags = Array.isArray(spec.tags) ? spec.tags : [];
	const tag = tags
		.map(record)
		.find((entry) => typeof entry?.name === "string" && kebab(entry.name) === group);
	return typeof tag?.description === "string" && tag.description !== ""
		? tag.description
		: undefined;
}

/**
 * The command `name` of a planned operation: `load` gives its plan when the command is first used,
 * so only then are its schemas built.
 */
export function operationCommand(
	group: string,
	name: string,
	meta: OperationMeta,
	load: () => { readonly plan: CommandPlan; readonly options: GenerateOptions },
): GeneratedDefinition {
	return defineCommand(name, meta).defer((command) => {
		const { plan, options } = load();
		const body = operationBody(command, plan, options);
		options.register?.(group, name, plan, options.spec);
		return body;
	});
}

function operationBody(command: CommandBuilder, plan: CommandPlan, options: GenerateOptions) {
	const { op, fields, inputs } = plan;
	const { spec } = options;
	const paginate = fields.paginate ?? options.paginate;
	// Set only when the command offers `--paginate`; a spec parameter may also be named `paginate`.
	const paginateFlag = inputs.find(({ target }) => target.in === "paginate")?.name;
	const args: Array<ArgDef> = [];
	const flags: Record<string, FlagDef> = {};
	for (const input of inputs) {
		if (input.kind === "arg") {
			args.push(argDef(spec, input));
		} else {
			flags[input.name] = flagDef(spec, input, plan);
		}
	}
	return (
		command
			// The first `.use()` types `ctx.api`; the second declares the app's sources, known only at run time.
			.use(options.client)
			.use(options.client, ...options.sources)
			.args(...args)
			.flags(flags)
			.result(outputWrapper(advertisedOutput(spec, plan)))
			.action(async ({ args: argValues, flags: flagValues, ctx }) => {
				// Built, and so checked, before the confirmation, which a rejected request must not ask for.
				const request = await operationRequest(
					spec,
					plan,
					{ arg: argValues, flag: flagValues },
					(_name, bind) => bind(ctx),
				);
				if (typeof fields.confirm === "string") {
					// A source run leaves such an operation out (`confirm-without-handler`); a built CLI's index
					// may still name it when the handle it runs with has no handler.
					if (options.onConfirm === undefined) {
						throw new Error(
							`${op.id}: not confirmed: ${fields.confirm} The handle has no .onConfirm() handler. Nothing was sent.`,
						);
					}
					// `false` declines like a throw, so a prompt that answers no sends nothing.
					if ((await options.onConfirm(ctx, fields.confirm)) === false) {
						throw new Error(`${op.id}: not confirmed: ${fields.confirm} Nothing was sent.`);
					}
				}

				const api = await ctx.api;
				let sent: SentPage = {
					path: request.path,
					init: request.init,
					method: request.init.method,
				};
				let response = await api.fetch(sent.path, sent.init);
				const pages: Array<unknown> = [];
				for (let pageNumber = 1; ; pageNumber++) {
					const paginating = paginateFlag !== undefined && flagValues[paginateFlag] === true;
					const copy = paginating ? response.clone() : undefined;
					const body = await readOperationResponse(op, sent, response);
					// The response itself comes back only for a media type other than JSON.
					let value: unknown =
						body === response ? await responseText(response, options.register !== undefined) : body;
					if (fields.unwrap !== undefined) {
						value = fields.unwrap(value, response);
					}
					if (copy === undefined || paginate === undefined) {
						return value;
					}
					if (!Array.isArray(value)) {
						throw new Error(
							`${op.id}: --paginate needs each page's result to be a list, and page ${pageNumber}'s is not`,
						);
					}
					pages.push(...(value as ReadonlyArray<unknown>));
					const next = await paginate(copy);
					if (next === undefined) {
						return pages;
					}
					sent = nextPage(options.baseUrl, sent, next, pageNumber + 1);
					// Keep the callback's init identity in the cycle history, even for public pages.
					const init =
						request.init.auth === false ? { ...sent.init, auth: false as const } : sent.init;
					response = await fetchNextPage(api, sent.path, init);
				}
			})
			.print(present)
	);
}

/**
 * The request a planned operation's command sends for its argument and flag `values`, each `bind`
 * entry's value given by `bound`. Checked, with the `VALIDATION` errors of {@link buildRequest} and
 * {@link effectiveBody}, before anything is sent.
 */
export async function operationRequest(
	spec: SpecDocument,
	plan: CommandPlan,
	values: Readonly<Record<PlannedInput["kind"], CommandValues>>,
	bound: (name: string, bind: Bind) => string | Promise<string>,
): Promise<OperationRequest> {
	const { op, fields, inputs } = plan;
	// Keyed by the spec's names, which may be `__proto__`: without a prototype, it is a key.
	// Cookie parameters get no input and are never sent.
	const input: ParamTables = {
		path: { __proto__: null },
		query: { __proto__: null },
		header: { __proto__: null },
		cookie: { __proto__: null },
	};
	const bodyFields = new Map<string, unknown>();
	let body: unknown;
	// Arguments and flags apart: an inherited flag may share an argument's name.
	for (const { kind, name, target } of inputs) {
		const value = Object.hasOwn(values[kind], name) ? values[kind][name] : undefined;
		if (value === undefined) {
			continue;
		}
		if (target.in === "param") {
			input[target.param.in][target.param.name] = value;
		} else if (target.in === "field") {
			bodyFields.set(target.field.name, value);
		} else if (target.in === "body") {
			body = value;
		}
	}
	// One value per binding, for every parameter and body field of its name.
	// A binding the operation has no input for (an `.each()` rule's) is never called.
	for (const [name, bind] of Object.entries(fields.bind ?? {})) {
		if (bind === undefined) {
			continue;
		}
		const params = op.params.filter((param) => param.name === name && param.in !== "cookie");
		const field = plan.bodyFields.some((bodyField) => bodyField.name === name);
		if (params.length === 0 && !field) {
			continue;
		}
		const value = await bound(name, bind);
		for (const param of params) {
			input[param.in][name] = value;
		}
		if (field) {
			bodyFields.set(name, value);
		}
	}
	const { path, query, header } = input;
	return buildRequest(op, {
		path,
		query,
		header,
		body: effectiveBody(spec, plan, body, bodyFields),
	});
}

/** The output JSON Schema a planned command advertises: its known result schema, when it can stand alone. */
function advertisedOutput(spec: SpecDocument, plan: CommandPlan): JsonObject | undefined {
	return plan.outputSchema === undefined
		? undefined
		: record(standaloneSchema(spec, plan.outputSchema));
}

function present(value: unknown): string | undefined {
	return typeof value === "string" ? value.replace(/\r?\n$/, "") : JSON.stringify(value, null, 2);
}

/** A body of another media type as text; a binary one is an error. */
async function responseText(response: Response, hasRawCommand: boolean): Promise<string> {
	const bytes = new Uint8Array(await response.arrayBuffer());
	try {
		return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
	} catch {
		const type = response.headers.get("content-type") ?? "no Content-Type";
		const advice = hasRawCommand
			? "use `api` to save it"
			: "use a custom command with client.fetch() to save it";
		throw new Error(`The response body is binary (${type}); ${advice}`);
	}
}

/**
 * The request body: `--request-body` with the body field inputs merged over it. Fails with a `VALIDATION`
 * error for a required body or body field that is missing, or a field value its schema refuses.
 */
function effectiveBody(
	spec: SpecDocument,
	plan: CommandPlan,
	body: unknown,
	fieldValues: ReadonlyMap<string, unknown>,
	// oxlint-disable-next-line quality/no-unknown-returns -- the body is `--request-body` with field values merged in, all command values typed `unknown` by core, and is sent as whatever JSON it serializes to.
): unknown {
	const { op, inputs } = plan;
	if (fieldValues.size > 0) {
		if (body !== undefined && !isPlainObject(body)) {
			throw new CrustError(
				"VALIDATION",
				`${op.id}: --request-body must be a JSON object to add fields to it`,
				{
					issues: [{ path: "flags.request-body", message: "must be a JSON object" }],
				},
			);
		}
		body = { ...body, ...Object.fromEntries(fieldValues) };
	}
	if (op.body === undefined || (body === undefined && !op.body.required)) {
		return body;
	}
	const problems: Array<string> = [];
	const flagOf = (field: SchemaField) =>
		inputs.find(({ target }) => target.in === "field" && target.field === field);
	for (const field of plan.bodyFields) {
		// Own values only: a field may be named like an Object.prototype member.
		const value =
			isPlainObject(body) && Object.hasOwn(body, field.name) ? body[field.name] : undefined;
		const input = flagOf(field);
		if (value === undefined) {
			if (field.required) {
				problems.push(`missing the body field "${field.name}"${input ? ` (--${input.name})` : ""}`);
			}
			continue;
		}
		// A binding's value is text, and a field no flag can carry has no flag type to check.
		if (field.kind === "other" || boundNames(plan.fields).has(field.name)) {
			continue;
		}
		const { type, multiple, choices, values, nullable, itemNullable } = flagValue(
			spec,
			field.schema,
		);
		if (value === null && nullable) {
			continue;
		}
		const items = multiple ? value : [value];
		if (
			!Array.isArray(items) ||
			items.some(
				(item: unknown) =>
					// A mixed enum has one flag type, and its other members are still valid JSON values.
					!(type === "integer"
						? Number.isSafeInteger(item)
						: typeof item === type || values.some((member) => member === item)) &&
					!(item === null && itemNullable),
			)
		) {
			problems.push(
				`the body field "${field.name}" must be ${multiple ? "a list of " : type === "integer" ? "an " : "a "}${type}${type === "integer" ? ` from ${Number.MIN_SAFE_INTEGER} to ${Number.MAX_SAFE_INTEGER}` : ""}`,
			);
		} else if (
			choices &&
			items.some((item: unknown) => typeof item === "string" && !choices.includes(item))
		) {
			problems.push(`the body field "${field.name}" must be one of ${choices.join(", ")}`);
		}
	}
	if (body === undefined && problems.length === 0) {
		problems.push("missing the request body (--request-body)");
	}
	if (problems.length > 0) {
		throw new CrustError("VALIDATION", `${op.id}: ${problems.join("; ")}`, {
			issues: problems.map((message) => ({ path: "flags.request-body", message })),
		});
	}
	return body;
}

// A list is only ever the last argument: one before another is a `positional-order` problem.
function argDef(spec: SpecDocument, { name, target }: PlannedInput): ArgDef {
	const param = target.in === "param" ? target.param : undefined;
	const { type, multiple, choices } = flagValue(spec, param?.schema);
	const fields = {
		name,
		...(multiple && { variadic: true as const }),
		...(param?.required && { required: true as const }),
		...(param?.description !== undefined && { description: param.description }),
	};
	// A string enum restricts the argument as it does a flag; only a string argument takes choices.
	return type === "string" ? { type, ...fields, ...(choices && { choices }) } : { type, ...fields };
}

function flagDef(spec: SpecDocument, { target }: PlannedInput, plan: CommandPlan): FlagDef {
	if (target.in === "paginate") {
		return {
			type: "boolean",
			description: "Fetch every page, and return their results as one list",
		};
	}
	if (target.in === "body") {
		return {
			type: "json",
			schema: bodySchema(spec, plan),
			description: "The request body as JSON; body field flags are merged over it",
		};
	}
	const schema = target.in === "param" ? target.param.schema : target.field.schema;
	const description =
		target.in === "param" ? target.param.description : record(target.field.schema)?.description;
	const { type, multiple, choices } = flagValue(spec, schema);
	const fields = {
		...(target.in === "param" && target.param.required && { required: true as const }),
		...(typeof description === "string" && { description }),
	};
	if (type === "string") {
		const restricted = { ...fields, ...(choices && { choices }) };
		return multiple ? { type, multiple: true, ...restricted } : { type, ...restricted };
	}
	// One branch per type: core's flag definition does not distribute over a union `type`.
	if (type === "number") {
		return multiple ? { type, multiple: true, ...fields } : { type, ...fields };
	}
	if (type === "integer") {
		return multiple ? { type, multiple: true, ...fields } : { type, ...fields };
	}
	// `--no-<name>` is how a user sends `false`.
	return multiple
		? { type, multiple: true, negatable: true, ...fields }
		: { type, negatable: true, ...fields };
}

/**
 * The `--request-body` flag's schema: it accepts no value (body field flags may fill the body) and, for an
 * object body, only a JSON object; the action checks the merged body. It publishes the body's JSON
 * Schema standing alone ({@link standaloneSchema}) without the required fields a flag can fill;
 * one that cannot stand alone is published as its top-level fields, each standing alone or `{}`.
 */
function bodySchema(spec: SpecDocument, plan: CommandPlan): StandardSchema & StandardJSONSchema {
	const schema = plan.op.body?.schema;
	const objectBody = plan.bodyFields.length > 0 || record(schema)?.type === "object";
	// Body fields the command fills itself: from a flag, or bound.
	const filled = new Set([
		...plan.inputs.flatMap(({ target }) => (target.in === "field" ? [target.field.name] : [])),
		...[...boundNames(plan.fields)].filter((name) =>
			plan.bodyFields.some((field) => field.name === name),
		),
	]);
	const published =
		record(standaloneSchema(spec, schema)) ??
		(objectBody
			? {
					type: "object",
					properties: Object.fromEntries(
						plan.bodyFields.map((field) => [
							field.name,
							standaloneSchema(spec, field.schema, 100) ?? {},
						]),
					),
					required: plan.bodyFields.filter((field) => field.required).map((field) => field.name),
				}
			: {});
	const jsonSchema = withoutRequired(published, filled);
	return {
		"~standard": {
			version: 1,
			vendor: VENDOR,
			validate: (value) =>
				value === undefined || !objectBody || isPlainObject(value)
					? { value }
					: { issues: [{ message: "must be a JSON object" }] },
			jsonSchema: { input: () => jsonSchema, output: () => jsonSchema },
		},
	};
}

/**
 * `schema` without the `names` in its `required`, and in its `allOf` members' `required`: the body's
 * own fields, as {@link schemaFields} lists them. Nested objects keep theirs.
 */
function withoutRequired(schema: JsonObject, names: ReadonlySet<string>): JsonObject {
	const { required, allOf, ...rest } = schema;
	const kept = list(required)?.filter((name) => typeof name !== "string" || !names.has(name)) ?? [];
	const members = list(allOf);
	return {
		...rest,
		...(kept.length > 0 && { required: kept }),
		...(members !== undefined && {
			allOf: members.map((member) => {
				const node = record(member);
				return node === undefined ? member : withoutRequired(node, names);
			}),
		}),
	};
}

/**
 * The `.result()` declaration: it validates no result (the API checks its own responses) and
 * advertises `schema` when there is one.
 */
function outputWrapper(advertised: JsonObject | undefined): StandardTyped {
	return advertised === undefined ? declareResult() : declareResult(advertised);
}
