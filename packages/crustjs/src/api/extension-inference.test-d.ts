import type { JsonValue } from "@crustjs/utils/json";
import type { StandardSchema } from "@crustjs/utils/schema";

import type { Equal, Expect } from "../../tests/helpers.ts";
import type { ExtensionInput, ParsedFlagValue, ValueSource } from "../index.ts";
import { defineExtension } from "./extension.ts";
import type { InferExtensionFlags } from "./extension.ts";

type Port = { type: "number"; default: number };
type Host = { type: "string"; default: string };
// Hooks run before validation, so an invalid value leaves even a defaulted flag unset.
type _fixed = Expect<Equal<InferExtensionFlags<{ port: Port }>["port"], number | undefined>>;
type _dynamic = Expect<Equal<InferExtensionFlags<Record<string, Port>>["port"], ParsedFlagValue>>;
type _recordUnion = Expect<
	Equal<InferExtensionFlags<{ port: Port } | { host: Host }>["port"], ParsedFlagValue>
>;
type _optional = Expect<Equal<InferExtensionFlags<{ port?: Port }>["port"], ParsedFlagValue>>;
type _requiredBesideOptional = Expect<
	Equal<InferExtensionFlags<{ port?: Port; host: Host }>["host"], string | undefined>
>;
type _keyUnion = Expect<
	Equal<InferExtensionFlags<Record<"port" | "host", Port>>["port"], number | undefined>
>;
type _open = Expect<
	Equal<InferExtensionFlags<Record<`port-${string}`, Port>>["port-x"], ParsedFlagValue>
>;
type _true = Expect<
	Equal<InferExtensionFlags<{ port: Port & { recursive: true } }>["port"], number | undefined>
>;
type _optionalTrue = Expect<
	Equal<InferExtensionFlags<{ port: Port & { recursive?: true } }>["port"], number | undefined>
>;
type _false = Expect<
	Equal<InferExtensionFlags<{ port: Port & { recursive: false } }>["port"], number | undefined>
>;
type _boolean = Expect<
	Equal<InferExtensionFlags<{ port: Port & { recursive: boolean } }>["port"], number | undefined>
>;
type _optionalScope = Expect<
	Equal<InferExtensionFlags<{ port: Port & { recursive?: boolean } }>["port"], number | undefined>
>;

type Strict = {
	type: "boolean";
	default: true;
	env: "COLOR";
};
// Argv booleans cannot be invalid; only `env` text that is no boolean word leaves one unset.
type _defaultedBoolean = Expect<
	Equal<InferExtensionFlags<{ quiet: { type: "boolean"; default: false } }>["quiet"], boolean>
>;
type _strictBoolean = Expect<
	Equal<InferExtensionFlags<{ color: Strict }>["color"], boolean | undefined>
>;
// A count is never invalid and never absent.
type _count = Expect<Equal<InferExtensionFlags<{ verbose: { type: "count" } }>["verbose"], number>>;

type Toggle = { type: "boolean"; schema: StandardSchema<unknown, number> };
type _scalar = Expect<
	Equal<InferExtensionFlags<{ toggle: Toggle }>["toggle"], boolean | undefined>
>;
// A json flag's token is parsed before hooks run; its schema has not.
type _json = Expect<
	Equal<
		InferExtensionFlags<{
			body: { type: "json"; schema: StandardSchema<unknown, number> };
		}>["body"],
		JsonValue | undefined
	>
>;
type _multiple = Expect<
	Equal<
		InferExtensionFlags<{ toggle: Toggle & { multiple: true } }>["toggle"],
		Array<boolean> | undefined
	>
>;
type _optionalMultiple = Expect<
	Equal<
		InferExtensionFlags<{ toggle: Toggle & { multiple?: true } }>["toggle"],
		boolean | Array<boolean> | undefined
	>
>;

function _contextual(
	recursive: boolean,
	openFlags: Record<string, Port>,
	toggle: Toggle & { multiple?: true },
) {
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
		.flags({ port: { type: "number", default: 123, recursive } })
		.preRun(({ flags, input }) => {
			type _input = Expect<Equal<typeof input, ExtensionInput>>;
			type _source = Expect<Equal<typeof input.sources.flags.port, ValueSource | undefined>>;
			flags.port?.toFixed();
			// @ts-expect-error A non-recursive flag can be absent on children.
			const _value: number = flags.port;
			// @ts-expect-error Command input can contain a child's unrelated flag.
			input.flags.port?.toFixed();
		});
	defineExtension("root-only")
		.flags({ port: { type: "number", recursive: false } })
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
		.preRun(({ flags }) => {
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
