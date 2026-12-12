// Contexts and Extensions
export type {
	AnyContextFactory,
	AnyContextInstance,
	ContextBag,
	ContextBuilder,
	ContextFactory,
	ContextInstance,
	ContextMap,
	ContextSetup,
	FactoryValueOf,
} from "./api/context.ts";
export { contextSources, defineContext } from "./api/context.ts";
export type {
	BindTextInput,
	BuildArtifacts,
	BuildFile,
	BuildReport,
	Extension,
	ExtensionBuilder,
	ExtensionFactory,
	RootMetaKey,
	ExtensionBuildContext,
	ExtensionContext,
	ExtensionDefaults,
	ExtensionFlagDef,
	ExtensionFlagsDef,
	ExtensionHandleOptions,
	ExtensionSectionContribution,
	ExtensionSetupContext,
	ExtensionHooks,
	InferExtensionFlags,
	InvocationOutcome,
	OwnedKeyCheckContext,
	OwnedKeyEntry,
	OwnedKeyRule,
	OwnedKeysConfig,
	OwnedKeySurfaceSpec,
	OwnedKeyValidator,
	ParsedCommandArgv,
	Renderer,
	UsedContexts,
	UseSource,
} from "./api/extension.ts";
export { defineExtension } from "./api/extension.ts";
export { bindDefaults, bindInput, bindText } from "./command/input-binding.ts";
export { defineArg, defineFlag } from "./api/flags.ts";
export type { UnnamedArgDef } from "./api/flags.ts";

// Command snapshots
export type {
	ArgSnapshot,
	CommandGroup,
	CommandSnapshot,
	FlagSnapshot,
} from "./command/snapshot.ts";
// Command definitions and context
export type {
	AnyCommandDefinition,
	AnyCrust,
	CommandConfig,
	CommandDefinition,
	CommandDefinitionBuilder,
	CrustCommandContext,
	RootCommandMeta,
} from "./command/crust.ts";
export type { CommandGroupBuilder, FlagGroupBuilder, GroupBuilder } from "./command/group.ts";
export { Crust, defineCommand } from "./command/crust.ts";
export { at, run, runCommand } from "./command/run-invocation.ts";
export { declareOutput } from "./parsing/schema.ts";
export { unknownCommand } from "./command/router.ts";
export { rendersResult } from "./command/io.ts";
// Typed programmatic invocation
export type {
	CommandHandle,
	CommandPath,
	CommandShape,
	CommandShapeAt,
	CommandTree,
	RunArguments,
	RunInput,
	RunInputArguments,
	RunOutcome,
	ShapeRunOutcome,
} from "./command/typed-run.ts";
// Errors
export type {
	CommandNotFoundErrorDetails,
	CrustErrorCode,
	CrustErrorDetails,
	CrustErrorJson,
	CrustErrorDetailsMap,
	DefinitionErrorDetails,
	DefinitionErrorReason,
	EnvErrorDetails,
	EnvIssue,
	OutputErrorDetails,
	ParseErrorDetails,
	ParseErrorReason,
	ValidationErrorDetails,
} from "./errors.ts";
export { CrustError } from "./errors.ts";
export { errorDetails } from "@crustjs/utils/json";
// Runtime artifact resolution
export { artifactPath } from "@crustjs/utils/artifacts";
// Core types
export type {
	ArgDef,
	ArgExtras,
	ArgsDef,
	CommandExtras,
	CommandMeta,
	CommandSection,
	CommandSectionInput,
	CommandValues,
	SectionAudience,
	SectionConsumer,
	FlagDef,
	FlagExtras,
	FlagsDef,
	ValueFlagExtras,
	InferArgs,
	InferFlags,
	InputArgs,
	InputFlags,
	ExecuteOptions,
	InputStream,
	InvocationIO,
	InvocationOptions,
	OutputSink,
	OutputStream,
	MergeContext,
	MergeFlags,
	NoKeys,
	ParsedArgValue,
	ParsedFlagValue,
	ParseResult,
	ValidatedInput,
	ValueSource,
	ValueType,
	VariadicMode,
} from "./types.ts";
