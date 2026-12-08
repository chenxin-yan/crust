// @crustjs/crust/metadata: what a scaffolder needs from this Crust, without its build pipeline.
import { devDependencies } from "../package.json" with { type: "json" };

export { BUN_TARGET_NAMES, NODE_TARGET_NAMES } from "./targets.ts";

interface NodeBinaryBackend {
	readonly tsdown: string;
	readonly "@tsdown/exe": string;
}

/** Exact versions of the dev dependencies a project installs to build Node binaries with this Crust. */
export const NODE_BINARY_BACKEND: NodeBinaryBackend = {
	tsdown: devDependencies.tsdown,
	"@tsdown/exe": devDependencies["@tsdown/exe"],
};
