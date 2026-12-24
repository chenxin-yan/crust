import type { InferArgs as PublicInferArgs, InferFlags as PublicInferFlags } from "../src/index.ts";
import type { ArgsDef, ExecuteOptions, InferArgs, InferFlags, NoKeys } from "../src/types.ts";
import type { Equal, Expect } from "./support/helpers.ts";

// The package exports the inference helpers.
type _publicFlags = Expect<
	Equal<PublicInferFlags<{ n: { type: "number"; default: 1 } }>, { n: number }>
>;
type _publicArgs = Expect<
	Equal<PublicInferArgs<[{ name: "file"; type: "string"; required: true }]>, { file: string }>
>;

// InferArgs type inference
{
	// maps arg with default to non-optional type
	type Args = readonly [{ name: "port"; type: "number"; default: 3000 }];
	type Result = InferArgs<Args>;
	type _check = Expect<Equal<Result, { port: number }>>;
}

{
	// returns Record<string, never> for non-ArgsDef input
	type Result = InferArgs<undefined>;
	type _check = Expect<Equal<Result, Record<string, never>>>;
}

{
	// resolves a widened non-tuple ArgsDef to {} (not a string-indexed record)
	// oxlint-disable-next-line typescript/no-generated-empty-object-type -- `{}` is the result under test
	type Result = InferArgs<ArgsDef>;
	type _check = Expect<Equal<Result, {}>>;
}

// InferFlags type inference
{
	// narrows a string flag with literal choices to the literal union
	type Flags = {
		env: { type: "string"; choices: readonly ["staging", "production"]; default: "staging" };
		mode: { type: "string"; choices: readonly ["a", "b"] };
		tags: { type: "string"; multiple: true; choices: readonly ["x", "y"] };
	};
	type Result = InferFlags<Flags>;
	type _check = Expect<
		Equal<
			Result,
			{
				env: "staging" | "production";
				mode: "a" | "b" | undefined;
				tags: Array<"x" | "y"> | undefined;
			}
		>
	>;
}

{
	// keeps plain string for choices widened to readonly string[]
	type Flags = { env: { type: "string"; choices: ReadonlyArray<string> } };
	type Result = InferFlags<Flags>;
	type _check = Expect<Equal<Result, { env: string | undefined }>>;
}

{
	// returns Record<string, never> for non-FlagsDef input
	type Result = InferFlags<undefined>;
	type _check = Expect<Equal<Result, Record<string, never>>>;
}

{
	// maps multiple "string" flag to string[] | undefined
	type Flags = { file: { type: "string"; multiple: true } };
	type Result = InferFlags<Flags>;
	type _check = Expect<Equal<Result, { file: Array<string> | undefined }>>;
}

// InferFlags — parse field inference
{
	// maps parse returning URL to URL | undefined
	type Flags = { x: { type: "string"; parse: (s: string) => URL } };
	type Result = InferFlags<Flags>;
	type _check = Expect<Equal<Result, { x: URL | undefined }>>;
}

{
	// parse wins over literal choices (parse owns the output type)
	type Flags = {
		x: { type: "string"; choices: readonly ["1", "2"]; parse: (s: string) => number };
	};
	type Result = InferFlags<Flags>;
	type _check = Expect<Equal<Result, { x: number | undefined }>>;
}

{
	// narrows inference when parse + raw default are both present
	type Flags = {
		x: { type: "string"; parse: (s: string) => number; default: "3000" };
	};
	type Result = InferFlags<Flags>;
	type _check = Expect<Equal<Result, { x: number }>>;
}

{
	// narrows multi-value inference when parse + raw default[] are both present
	type Flags = {
		x: {
			type: "string";
			multiple: true;
			parse: (s: string) => number;
			default: ["3000", "8080"];
		};
	};
	type Result = InferFlags<Flags>;
	type _check = Expect<Equal<Result, { x: Array<number> }>>;
}

{
	type Text = { name: "x"; type: "string"; required: true };
	type Number = { name: "x"; type: "number"; required: true };
	type Other = { name: "y"; type: "boolean" };
	type Open = { name: string; type: "string" };
	type UnionName = { name: "x" | "y"; type: "number" };
	type X = { x: string };
	type Y = { y: boolean | undefined };
	type Conflict = { x: never };

	type HasNoKeys<A extends ArgsDef> = Equal<InferArgs<A>, NoKeys>;
	type _empty = Expect<HasNoKeys<readonly []>>;
	type _single = Expect<Equal<InferArgs<readonly [Text]>, X>>;
	type _pair = Expect<
		Equal<InferArgs<readonly [Text, Other]>, { x: string; y: boolean | undefined }>
	>;
	type _same = Expect<Equal<InferArgs<readonly [Text, Text]>, X>>;
	// Incompatible duplicates stay impossible rather than becoming a scalar union.
	type _duplicate = Expect<Equal<InferArgs<readonly [Text, Number]>, Conflict>>;
	type _repeated = Expect<
		Equal<InferArgs<readonly [Text, Other, Number, Other]>, { x: never; y: boolean | undefined }>
	>;
	type _union = Expect<Equal<InferArgs<readonly [Text] | readonly [Other]>, X | Y>>;
	type _unionWithConflict = Expect<
		Equal<InferArgs<readonly [Text, Number] | readonly [Other]>, Conflict | Y>
	>;
	type _unionElement = Expect<
		Equal<InferArgs<readonly [Text | Other, Number]>, { x: never; y: string | boolean | undefined }>
	>;
	type _unionName = Expect<
		Equal<InferArgs<readonly [UnionName, Text]>, { x: never; y: number | undefined }>
	>;
	type _open = Expect<
		Equal<InferArgs<readonly [Open, Text]>, { [name: string]: string | undefined; x: string }>
	>;
	type _neverElement = Expect<HasNoKeys<readonly [never]>>;
	type _neverBetween = Expect<Equal<InferArgs<readonly [Text, never, Number]>, Conflict>>;
	type _never = Expect<Equal<InferArgs<never>, never>>;
	type _rest = Expect<HasNoKeys<readonly [Text, ...Array<Other>]>>;
	type _restWithConflict = Expect<HasNoKeys<readonly [Text, Number, ...Array<Other>]>>;
	type _optionalTail = Expect<Equal<InferArgs<readonly [Text, Other?]>, Record<string, never>>>;
}

{
	// ExecuteOptions.argv accepts readonly arrays such as `as const` fixtures
	const argv = ["build", "--watch"] as const;
	const _options: ExecuteOptions = { argv };
}

{
	// An OutputSink receives bytes too, so a string-only writer is rejected; a Node.js stream fits.
	const lines: Array<string> = [];
	const _textOnly: ExecuteOptions = {
		// @ts-expect-error -- `stdout.write(bytes)` would hand it a Uint8Array
		io: { stdout: { write: (line: string) => lines.push(line) } },
	};
	const _stream: ExecuteOptions = { io: { stdout: process.stdout, stderr: process.stderr } };
}
