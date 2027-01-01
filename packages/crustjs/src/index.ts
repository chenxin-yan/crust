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
	NamedRootExtension,
	RootMetaKey,
	ExtensionBuildContext,
	ExtensionContext,
	ExtensionInput,
	ExtensionDefaults,
	ExtensionFlagsDef,
	ExtensionHandleOptions,
	ExtensionScope,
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
	ResultDecision,
	UsedContexts,
	UseSource,
} from "./api/extension.ts";
export { defineDiagnostic } from "./diagnostic.ts";
export type { Diagnostic, DiagnosticFactory } from "./diagnostic.ts";
export { defineExtension } from "./api/extension.ts";
export { bindDefaults, bindInput, bindText } from "./command/input-binding.ts";
export { defineArg, defineFlag } from "./api/flags.ts";
export type { UnnamedArgDef } from "./api/flags.ts";

export type {
	ArgSnapshot,
	CommandGroup,
	CommandSnapshot,
	FlagSnapshot,
} from "./command/snapshot.ts";
export type {
	AnyCommandDefinition,
	ChildCommandDefinition,
	AnyCrust,
	CommandConfig,
	CommandDefinition,
	CommandBuilder,
	DeferredCommand,
	CrustCommandContext,
	RootCommandMeta,
} from "./command/crust.ts";
export type { CommandGroupBuilder, FlagGroupBuilder, GroupBuilder } from "./command/group.ts";
export { defineCommand } from "./command/crust.ts";
export { execute } from "./command/execute-invocation.ts";
export { snapshot } from "./command/invocation.ts";
export { rendersResult } from "./command/io.ts";
export { at, run, runCommand } from "./command/run-invocation.ts";
export { declareResult } from "./parsing/schema.ts";
export { unknownCommand } from "./command/router.ts";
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
export type { ApplicationError } from "./api/error.ts";
export { defineError } from "./api/error.ts";
export { errorDetails } from "@crustjs/utils/json";
export { artifactPath } from "@crustjs/utils/artifacts";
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
