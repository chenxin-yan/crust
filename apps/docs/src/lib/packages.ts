// source.config.ts also loads these imports directly under Node, outside Vite.
import auth from "../../../../packages/auth/package.json" with { type: "json" };
import create from "../../../../packages/create/package.json" with { type: "json" };
import crust from "../../../../packages/crust/package.json" with { type: "json" };
import core from "../../../../packages/crustjs/package.json" with { type: "json" };
import effect from "../../../../packages/effect/package.json" with { type: "json" };
import format from "../../../../packages/format/package.json" with { type: "json" };
import log from "../../../../packages/log/package.json" with { type: "json" };
import mcp from "../../../../packages/mcp/package.json" with { type: "json" };
import progress from "../../../../packages/progress/package.json" with { type: "json" };
import prompts from "../../../../packages/prompts/package.json" with { type: "json" };
import store from "../../../../packages/store/package.json" with { type: "json" };
import style from "../../../../packages/style/package.json" with { type: "json" };
import tui from "../../../../packages/tui/package.json" with { type: "json" };

export interface PackageManifest {
	name: string;
	description: string;
	peerDependencies?: Record<string, string>;
	peerDependenciesMeta?: Record<string, { optional?: boolean }>;
}

/** Published packages keyed by their docs slug, not their workspace directory or npm name. */
export const PACKAGES = {
	auth,
	core,
	create,
	crust,
	effect,
	format,
	log,
	mcp,
	progress,
	prompts,
	store,
	style,
	tui,
} satisfies Record<string, PackageManifest>;

/** Subpaths have their own module descriptions but share the framework's version. */
export const MODULES = {
	...PACKAGES,
	completion:
		"Shell completion scripts for bash, zsh, fish, and PowerShell from Crust command definitions",
	config:
		"Typed CLI settings backed by config files, wired into Crust flags and a built-in config command",
	env: "Typed, validated environment variables as a Crust Context, documented in help, man pages, and agent skills",
	extensions:
		"Official Crust Extensions for help, version, JSON I/O, schemas, search, prompts, confirmations, next steps, telemetry, and updates",
	man: "Generate mdoc(7) manual pages from Crust command definitions",
	openapi: "Commands, a typed client and an api command from a CLI's pinned OpenAPI spec",
	skills: "Generate and install agent skills for AI coding assistants from Crust commands",
	testing: "Test helpers for Crust CLIs with captured output and fake interactive terminals",
};

export function isModuleSlug(slug: string): slug is keyof typeof MODULES {
	return Object.hasOwn(MODULES, slug);
}
