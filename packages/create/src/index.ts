export { scaffold } from "./scaffold.ts";

export { runSteps } from "./steps.ts";

export {
	detectPackageManager,
	isInGitRepo,
	type PackageManager,
	packageManagerFromUserAgent,
} from "./detect.ts";

export type {
	PostScaffoldStep,
	RunStepsOptions,
	ScaffoldOptions,
	ScaffoldResult,
} from "./types.ts";
