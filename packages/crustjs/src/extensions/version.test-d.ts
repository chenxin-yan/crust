import { defineCommand } from "../index.ts";
import type { RootCommandMeta } from "../index.ts";
import { help } from "./help.ts";
import { version } from "./version.ts";

function _versionRequirements() {
	// @ts-expect-error version() needs a guaranteed root version.
	defineCommand("app").extend(version());
	defineCommand("app", { version: "1" }).extend(help(), version());
	defineCommand("app").extend(version("1"));
	const maybe = Math.random() ? "1" : undefined;
	// @ts-expect-error Optional overrides conservatively need root metadata.
	defineCommand("app").extend(version(maybe));
	defineCommand("app", { version: "1" }).extend(version(maybe));
	// @ts-expect-error A root version that may be undefined is not guaranteed.
	defineCommand("app", { version: maybe }).extend(version());
}

function _versionRequiresGuaranteedRootMeta(meta: RootCommandMeta) {
	// @ts-expect-error Optional root metadata does not guarantee a version.
	defineCommand("app", meta).extend(version());
}

function _versionShortSpellings() {
	version("1", { short: "V" });
	version("1", { short: false });
	// @ts-expect-error `-v` and `-V` are the conventional version shorts; any other letter is a mistake.
	version("1", { short: "x" });
}
