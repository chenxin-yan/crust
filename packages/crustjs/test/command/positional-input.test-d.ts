import type { StandardSchema } from "@crustjs/utils/schema";

import { defineCommand } from "../../src/command/crust.ts";
import { run } from "../../src/command/run-invocation.ts";
import type { RunInput } from "../../src/command/typed-run.ts";
import type { InferArgValue, InputArgs } from "../../src/types.ts";
import type { Equal, Expect } from "../support/helpers.ts";

function _positionalPrefixes() {
	const app = defineCommand("prefix").args(
		{ name: "source", type: "string", default: "cwd" },
		{ name: "destination", type: "json" },
	);
	type Args = InputArgs<(typeof app)["_types"]["args"]>;
	type Input = RunInput<(typeof app)["_types"]["shape"]>;
	const _empty: Args = {};
	const _first: Args = { source: "in" };
	const full: Args = { source: "in", destination: { ok: true } };
	// @ts-expect-error -- defaults do not fill a structural positional gap
	const _gap: Args = { destination: { ok: true } };
	// @ts-expect-error -- exported run input preserves the prefix relation
	const _inputGap: Input = { args: { destination: { ok: true } } };
	void run(app, []);
	void run(app, [], { args: full });
	// @ts-expect-error -- direct inferred input cannot skip a defaulted position
	void run(app, [], { args: { destination: { ok: true } } });
	const assignedGap = { args: { destination: { ok: true } } };
	// @ts-expect-error -- assigned inputs cannot bypass prefix validation
	void run(app, [], assignedGap);
	interface Payload {
		ok: boolean;
	}
	const payload: Payload = { ok: true };
	void run(app, [], { args: { source: "in", destination: payload } });
	// @ts-expect-error -- JSON compatibility cannot recombine prefix branches
	void run(app, [], { args: { destination: payload } });
	function _generic<T extends Payload>(value: T) {
		// @ts-expect-error -- generic JSON data does not prove the missing prefix
		void run(app, [], { args: { destination: value } });
	}
}

function _requiredTrailingPosition() {
	const app = defineCommand("required").args(
		{ name: "first", type: "string", required: true },
		{ name: "last", type: "string", required: true },
	);
	void run(app, [], { args: { first: "a", last: "b" } });
	// @ts-expect-error -- a required trailing argument requires the whole prefix
	void run(app, [], { args: { last: "b" } });
	// @ts-expect-error -- required section cannot be omitted
	void run(app, []);

	const undefinedDefault = defineCommand("undefined-default").args({
		name: "required",
		type: "string",
		required: true,
		default: undefined,
	});
	// @ts-expect-error -- an undefined default does not satisfy runtime requiredness
	void run(undefinedDefault, []);
}

function _requiredVariadic() {
	const app = defineCommand("many").args({
		name: "files",
		type: "string",
		variadic: true,
		required: true,
	});
	void run(app, [], { args: { files: ["one"] } });
	// @ts-expect-error -- required core variadics without defaults are nonempty
	void run(app, [], { args: { files: [] } });
	type _defaultOutput = Expect<
		Equal<
			InferArgValue<{
				name: "files";
				type: "string";
				variadic: true;
				required: true;
				default: "fallback";
			}>,
			Array<string>
		>
	>;
	type SchemaArg = {
		name: "files";
		variadic: true;
		schema: StandardSchema<Array<string> | undefined, Array<string>>;
	};
	const _schemaInput: InputArgs<readonly [SchemaArg]> = {};
	type _schemaOutput = Expect<Equal<InferArgValue<SchemaArg>, Array<string>>>;
}

function _requiredJsonVariadic() {
	const app = defineCommand("json-many").args({
		name: "items",
		type: "json",
		variadic: true,
		required: true,
	});
	interface Payload {
		ok: boolean;
	}
	const payload: Payload = { ok: true };
	const nonempty: [Payload, ...Array<Payload>] = [payload];
	void run(app, [], { args: { items: [payload] } });
	void run(app, [], { args: { items: nonempty } });
	// @ts-expect-error -- JSON compatibility must preserve nonempty occurrences
	void run(app, [], { args: { items: [] } });
	const empty = { args: { items: [] } };
	// @ts-expect-error -- assigned inputs cannot bypass nonempty occurrences
	void run(app, [], empty);
	const widened: Array<Payload> = [payload];
	// @ts-expect-error -- a widened array does not prove a first occurrence
	void run(app, [], { args: { items: widened } });
	// @ts-expect-error -- a JSON-compatible object is not an occurrence array
	void run(app, [], { args: { items: payload } });
	// @ts-expect-error -- exported inputs enforce the same nonempty contract
	const _input: InputArgs<(typeof app)["_types"]["args"]> = { items: [] };
}

function _afterDoubleDash() {
	const app = defineCommand("run").args(
		{ name: "task", type: "string" },
		{ name: "pkgs", type: "string", variadic: true },
		{ name: "extra", type: "string", variadic: "afterDoubleDash" },
	);
	type Args = InputArgs<(typeof app)["_types"]["args"]>;
	// argv gives it after `--`, so it does not need the arguments before it
	const _alone: Args = { extra: ["--watch"] };
	const _after: Args = { task: "build", extra: ["--watch"] };
	const _full: Args = { task: "build", pkgs: ["core"], extra: [] };
	// @ts-expect-error -- the arguments before it still form a prefix
	const _gap: Args = { pkgs: ["core"], extra: [] };
	type Extra = (typeof app)["_types"]["args"][2];
	type _value = Expect<Equal<InferArgValue<Extra>, Array<string> | undefined>>;
	type _defaulted = Expect<Equal<InferArgValue<Extra & { default: string }>, Array<string>>>;
	type _required = Expect<
		Equal<InferArgValue<Extra & { required: true }>, [string, ...Array<string>]>
	>;

	const required = defineCommand("exec").args(
		{ name: "pod", type: "string" },
		{ name: "command", type: "string", required: true, variadic: "afterDoubleDash" },
	);
	void run(required, [], { args: { command: ["ls"] } });
	// @ts-expect-error -- a required one takes at least one word
	void run(required, [], { args: { command: [] } });
	// @ts-expect-error -- a required "afterDoubleDash" argument is still required
	void run(required, [], { args: { pod: "web" } });
}

function _passthrough() {
	const app = defineCommand("docker-run").args(
		{ name: "image", type: "string", required: true },
		{ name: "command", type: "string", variadic: "passthrough" },
	);
	type Args = InputArgs<(typeof app)["_types"]["args"]>;
	const _full: Args = { image: "alpine", command: ["ls", "-la"] };
	// @ts-expect-error -- argv fills the arguments before it first, so they form a prefix
	const _gap: Args = { command: ["ls"] };
	type _value = Expect<Equal<InferArgValue<(typeof app)["_types"]["args"][1]>, Array<string>>>;
}
