import type { JsonValue } from "@crustjs/utils/json";
import type { StandardSchema } from "@crustjs/utils/schema";

import { defineExtension } from "../../src/api/extension.ts";
import type { InferExtensionFlags } from "../../src/api/extension.ts";
import type { ExtensionInput, FlagsDef, ParsedFlagValue, ValueSource } from "../../src/index.ts";
import type { Equal, Expect } from "../support/helpers.ts";

type GlobalValues<F extends FlagsDef> = InferExtensionFlags<{ global: F }>;

type Port = { type: "number"; default: number };
type Host = { type: "string"; default: string };
// Hooks run before validation, so an invalid value leaves even a defaulted flag unset.
type _fixed = Expect<Equal<GlobalValues<{ port: Port }>["port"], number | undefined>>;
type _dynamic = Expect<Equal<GlobalValues<Record<string, Port>>["port"], ParsedFlagValue>>;
type _recordUnion = Expect<
	Equal<GlobalValues<{ port: Port } | { host: Host }>["port"], ParsedFlagValue>
>;
type _optional = Expect<Equal<GlobalValues<{ port?: Port }>["port"], ParsedFlagValue>>;
type _requiredBesideOptional = Expect<
	Equal<GlobalValues<{ port?: Port; host: Host }>["host"], string | undefined>
>;
type _keyUnion = Expect<
	Equal<GlobalValues<Record<"port" | "host", Port>>["port"], number | undefined>
>;
type _open = Expect<Equal<GlobalValues<Record<`port-${string}`, Port>>["port-x"], ParsedFlagValue>>;
type Strict = {
	type: "boolean";
	default: true;
	env: "COLOR";
};
// Argv booleans cannot be invalid; only `env` text that is no boolean word leaves one unset.
type _defaultedBoolean = Expect<
	Equal<GlobalValues<{ quiet: { type: "boolean"; default: false } }>["quiet"], boolean>
>;
type _strictBoolean = Expect<Equal<GlobalValues<{ color: Strict }>["color"], boolean | undefined>>;
// An annotation with an optional scope does not guarantee a count was installed.
type _optionalScope = Expect<
	Equal<
		InferExtensionFlags<{ global?: { verbose: { type: "count" } } }>["verbose"],
		ParsedFlagValue
	>
>;
// An installed global count is never invalid and never absent.
type _count = Expect<Equal<GlobalValues<{ verbose: { type: "count" } }>["verbose"], number>>;

type Counts = { verbose: { type: "count" } };
type _eitherScope = Expect<
	Equal<InferExtensionFlags<{ local: Counts } | { global: Counts }>["verbose"], number | undefined>
>;

function _requiresGlobal(dynamic: FlagsDef, optional: { json?: { type: "boolean" } }) {
	const format = defineExtension("format").globalFlags({ json: { type: "boolean" } });
	format.flags({ jq: { type: "string", requires: ["json"] } });
	format.flags({
		// @ts-expect-error -- unknown globals are still rejected
		jq: { type: "string", requires: ["jsno"] },
	});
	for (const globals of [dynamic, optional]) {
		defineExtension("uncertain")
			.globalFlags(globals)
			.flags({
				// @ts-expect-error -- the global record does not guarantee json
				jq: { type: "string", requires: ["json"] },
			});
	}
	defineExtension("reverse")
		.flags({ json: { type: "boolean" } })
		.globalFlags({
			// @ts-expect-error -- a root-only flag cannot satisfy a global dependency
			jq: { type: "string", requires: ["json"] },
		});
}

type Toggle = { type: "boolean"; schema: StandardSchema<unknown, number> };
type _scalar = Expect<Equal<GlobalValues<{ toggle: Toggle }>["toggle"], boolean | undefined>>;
// A json flag's token is parsed before hooks run; its schema has not.
type _json = Expect<
	Equal<
		GlobalValues<{
			body: { type: "json"; schema: StandardSchema<unknown, number> };
		}>["body"],
		JsonValue | undefined
	>
>;
type _multiple = Expect<
	Equal<GlobalValues<{ toggle: Toggle & { multiple: true } }>["toggle"], Array<boolean> | undefined>
>;
type _optionalMultiple = Expect<
	Equal<
		GlobalValues<{ toggle: Toggle & { multiple?: true } }>["toggle"],
		boolean | Array<boolean> | undefined
	>
>;

function _contextual(openFlags: Record<string, Port>, toggle: Toggle & { multiple?: true }) {
	const optional: { port?: Port } = {};
	defineExtension("optional")
		.flags(optional)
		.preRun(({ flags }) => {
			// @ts-expect-error An optional definition does not establish a fixed flag type.
			flags.port?.toFixed();
		})
		.postRun(({ flags }) => {
			// @ts-expect-error Post-run hooks have the same uncertain ownership.
			flags.port?.toFixed();
		});
	defineExtension("defaulted")
		.flags({ port: { type: "number", default: 123 } })
		.preRun(({ flags }) => {
			// @ts-expect-error `--port abc` leaves a defaulted flag unset until validation reports it.
			flags.port.toFixed();
		})
		.postRun(({ flags }) => {
			// @ts-expect-error A failed invocation's post-run hooks see the same unvalidated value.
			flags.port.toFixed();
		});
	defineExtension("scope")
		.flags({ port: { type: "number", default: 123 }, quiet: { type: "boolean", default: false } })
		.globalFlags({ verbose: { type: "count" } })
		.preRun(({ flags, input }) => {
			type _input = Expect<Equal<typeof input, ExtensionInput>>;
			type _source = Expect<Equal<typeof input.sources.flags.port, ValueSource | undefined>>;
			flags.port?.toFixed();
			type _quiet = Expect<Equal<typeof flags.quiet, boolean | undefined>>;
			type _verbose = Expect<Equal<typeof flags.verbose, number>>;
			// @ts-expect-error A local flag can be absent on children.
			const _value: number = flags.port;
			// @ts-expect-error Command input can contain a child's unrelated flag.
			input.flags.port?.toFixed();
		});
	defineExtension("root-only")
		.flags({ port: { type: "number" } })
		.handle("port", ({ flags }) => {
			flags.port?.toFixed();
		})
		.onResult((_, ctx) => {
			ctx.flags.port?.toFixed();
			// @ts-expect-error Positionals live on the command-wide input, not the hook.
			const _args = ctx.args;
			// @ts-expect-error Sources describe the command-wide input.
			const _sources = ctx.sources;
			return undefined;
		});
	defineExtension("collection")
		.flags(openFlags)
		.globalFlags({ verbose: { type: "count" } })
		.preRun(({ flags }) => {
			type _verbose = Expect<Equal<typeof flags.verbose, number>>;
			// @ts-expect-error A dynamic flag record has no statically known keys.
			const _value: number | undefined = flags.port;
		});
	defineExtension("multiple")
		.flags({ toggle })
		.preRun(({ flags }) => {
			// @ts-expect-error Optional multiplicity permits an array before schema validation.
			const _value: boolean | undefined = flags.toggle;
		});
}
