// Build and rendering helpers live off the invocation path.

export { BUILD_OUT_DIR_ENV } from "@crustjs/utils/artifacts";
export { builtEntryName } from "./command/execute-invocation.ts";
export { SNAPSHOT_PATH_ENV } from "./command/invocation.ts";
export {
	commandInputFields,
	commandInputSchema,
	parseCommandInput,
} from "./command/command-input.ts";
export type {
	CommandInputFields,
	CommandInputPropertySchema,
	CommandInputSchema,
} from "./command/command-input.ts";
export {
	buildCommandDocumentation,
	formatDescription,
	listedChildren,
	sharedInheritedFlags,
	walkCommandDocumentation,
} from "./command/documentation.ts";
export type {
	CommandDocumentation,
	DocumentationArg,
	DocumentationFlag,
	UsageSegment,
} from "./command/documentation.ts";
export type { CommandSnapshot } from "./command/snapshot.ts";
export { checkNumber, parseValue } from "./parsing/parser.ts";
export { standardJsonSchema } from "./parsing/schema.ts";
export { isListed, sectionsFor, visibleSectionsFor } from "./sections.ts";
export type { RunInputPayload, RunInputValue } from "./types.ts";
export type { LocalValueBrand, UnknownKeysBrand } from "./validation/shared.ts";
