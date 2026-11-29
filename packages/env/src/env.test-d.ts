import type { FactoryValueOf } from "@crustjs/core";

import { defineEnv } from "./index.ts";
import type { EnvOptions, EnvVarDef } from "./index.ts";

type Equal<A, B> =
	(<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;
type Expect<T extends true> = T;

type StandardInput = Parameters<NonNullable<EnvVarDef["schema"]>["~standard"]["validate"]>[0];

interface LengthSchema {
	readonly "~standard": {
		readonly version: 1;
		readonly vendor: string;
		readonly validate: (value: StandardInput) => Promise<{ value: number }>;
		readonly types?: { readonly input: string | undefined; readonly output: number };
	};
}

const upper: LengthSchema = {
	"~standard": {
		version: 1,
		vendor: "d",
		validate: async (value) => ({ value: String(value).length }),
	},
};

const vars = {
	DATABASE_URL: { type: "url", required: true },
	PORT: { type: "number", default: 3000 },
	LOG_LEVEL: { type: "string", choices: ["debug", "info"], default: "info" },
	TAGS: { type: "string", multiple: true, delimiter: "," },
	ID: { type: "string", parse: BigInt },
	LENGTH: { type: "string", schema: upper },
	DEBUG: { type: "boolean" },
} as const;

// Compile-time regression checks; intentionally never invoked.
function _typecheckInfersValidatedValuesLikeFlags() {
	const env = defineEnv("env", vars);
	type Value = FactoryValueOf<typeof env>;
	type _Value = Expect<
		Equal<
			Value,
			Readonly<{
				DATABASE_URL: URL;
				PORT: number;
				LOG_LEVEL: "debug" | "info";
				TAGS: Array<string> | undefined;
				ID: bigint | undefined;
				LENGTH: number;
				DEBUG: boolean | undefined;
			}>
		>
	>;
}

function _typecheckSkipValidationTyping(options: EnvOptions) {
	type Raw = Readonly<{
		DATABASE_URL: string | undefined;
		PORT: string | undefined;
		LOG_LEVEL: string | undefined;
		TAGS: string | undefined;
		ID: string | undefined;
		LENGTH: string | undefined;
		DEBUG: string | undefined;
	}>;
	const raw = defineEnv("env", vars, { skipValidation: true });
	type _Raw = Expect<Equal<FactoryValueOf<typeof raw>, Raw>>;

	const validated = defineEnv("env", vars, { skipValidation: false });
	type _Validated = Expect<Equal<FactoryValueOf<typeof validated>["PORT"], number>>;

	const dynamic = defineEnv("env", vars, options);
	type _Dynamic = Expect<
		Equal<FactoryValueOf<typeof dynamic>["PORT"], number | string | undefined>
	>;
}

function _typecheckOptionalRawOptionsIncludeValidatedValues(
	raw: { skipValidation: true } | undefined,
) {
	const maybeRaw = defineEnv("env", vars, raw);
	type _MaybeRaw = Expect<
		Equal<FactoryValueOf<typeof maybeRaw>["PORT"], number | string | undefined>
	>;

	const omitted = defineEnv("env", vars, undefined);
	type _Omitted = Expect<Equal<FactoryValueOf<typeof omitted>["PORT"], number>>;
}

function _typecheckExplicitRawOptionsRequireAnArgument() {
	// @ts-expect-error -- raw-only output requires skipValidation at runtime
	defineEnv<"env", typeof vars, { skipValidation: true }>("env", vars);

	const raw = defineEnv<"env", typeof vars, { skipValidation: true }>("env", vars, {
		skipValidation: true,
	});
	type _Raw = Expect<Equal<FactoryValueOf<typeof raw>["PORT"], string | undefined>>;

	const optional = defineEnv<"env", typeof vars, { skipValidation: true } | undefined>("env", vars);
	type _Optional = Expect<
		Equal<FactoryValueOf<typeof optional>["PORT"], number | string | undefined>
	>;
}

function _typecheckDefineEnvRejectsFlagOnlyKeys() {
	// @ts-expect-error -- negation is an argv spelling
	defineEnv("env", { DEBUG: { type: "boolean", negatable: true } });

	const declared = { DEBUG: { type: "boolean", negatable: true } } as const;
	// @ts-expect-error -- a pre-declared record is checked at the call too
	defineEnv("env", declared);
	// @ts-expect-error -- a count counts argv occurrences
	defineEnv("env", { VERBOSE: { type: "count" } });
	// @ts-expect-error -- FIX_UNKNOWN_PROPERTY: nothing reads a key EnvVarDef does not have
	defineEnv("env", { DEBUG: { type: "boolean", noNegate: true } });
	const unknownKey = { DEBUG: { type: "boolean", bogus: 1 } } as const;
	// @ts-expect-error -- a pre-declared record is checked at the call too
	defineEnv("env", unknownKey);
	// @ts-expect-error -- an exclusive group's members are argv spellings
	defineEnv("env", { SCOPE: { type: "exclusive", flags: { all: { type: "boolean" } } } });
	// @ts-expect-error -- a deprecation warns about argv use
	defineEnv("env", { OLD: { type: "string", deprecated: "Use NEW." } });
	defineEnv("env", { PORT: { type: "integer", min: 1 } });
}

function _typecheckRejectsFlagOnlyKeysAndPreservesVariants() {
	// @ts-expect-error -- argv spellings are not environment vocabulary
	const _short: EnvVarDef = { type: "string", short: "s" };
	// @ts-expect-error -- a single-value variable cannot declare a delimiter
	const _delimiter: EnvVarDef = { type: "string", delimiter: "," };
}

function _typecheckDefineEnvRejectsInvalidValuesLikeDefineFlag() {
	// @ts-expect-error -- FIX_ASYNC_PARSE: values are parsed synchronously
	defineEnv("env", { ID: { type: "string", parse: async (raw: string) => raw.length } });

	const declared = { LEVEL: { type: "string", choices: ["a", "b"], default: "c" } } as const;
	// @ts-expect-error -- a pre-declared record is checked at the call too
	defineEnv("env", declared);
}

function _typecheckInfersSchemaOutputWithoutPhantomTypes() {
	const omitted = {
		"~standard": {
			version: 1 as const,
			vendor: "d",
			validate: (value: StandardInput) => ({ value: Number(value) }),
		},
	};
	const asyncWithFailure = {
		"~standard": {
			version: 1 as const,
			vendor: "d",
			validate: async (value: StandardInput) =>
				typeof value === "string" ? { value } : { issues: [{ message: "missing" }] },
		},
	};
	const annotated: {
		readonly "~standard": {
			readonly version: 1;
			readonly vendor: string;
			readonly validate: (value: StandardInput) => { value: string };
			readonly types?: { readonly input: string | undefined; readonly output: "a" | "b" };
		};
	} = { "~standard": { version: 1, vendor: "d", validate: (value) => ({ value: String(value) }) } };
	const env = defineEnv("env", {
		PORT: { type: "string", schema: omitted },
		MIXED: { type: "string", schema: Math.random() < 0.5 ? annotated : omitted },
		NAME: { type: "string", schema: asyncWithFailure },
	});
	type Value = FactoryValueOf<typeof env>;
	type _Port = Expect<Equal<Value["PORT"], number>>;
	type _Name = Expect<Equal<Value["NAME"], string>>;
	// phantom precedence holds per member of a schema union
	type _Mixed = Expect<Equal<Value["MIXED"], "a" | "b" | number>>;
}
