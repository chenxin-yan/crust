import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
	CRUST_BUILD_DEFINE_ARG,
	hasBunShebang,
	runBuildProcess,
	toBunEnvFileArgs,
} from "./bundle.ts";
import type { BundleSettings } from "./bundle.ts";
import type { BuildRunner } from "./compilers.ts";

/**
 * First-party packages left out of the scan bundle: they do not call the builder's run-time API
 * (Core implements it; utils and style do not import Core). Their own `.run(` (AsyncLocalStorage)
 * and `.at(` (arrays) would otherwise read as uses.
 */
const UNSCANNED_PACKAGES = ["@crustjs/core", "@crustjs/utils", "@crustjs/style"];

/**
 * Core features `crust build` can leave out, each with the define Core tests and the names that
 * reach it, however they are spelled: a member (`.run`), a quoted key (`"run"`, as for
 * `app["run"]` or `Reflect.get`), or a destructured or shorthand name (`{ run }`). A word no
 * other API shares counts anywhere.
 *
 * Structured input: typed `app.run()` / `app.at()` (also through a bound handle), the action's
 * `runCommand`, an Extension's `bindInput` / `bindText`, a `defaults` hook (`.at(` with a number
 * literal is `Array.prototype.at`). Contexts: `.use()`, `.provide()` and the `provide` option.
 * stdin: any `stdin`, the action's and Extension's `stdin` and `execute({ io: { stdin } })`.
 */
const FEATURES: ReadonlyArray<{ name: string; define: string; use: RegExp }> = [
	{
		name: "structured input",
		define: "CRUST_INTERNAL_NO_STRUCTURED_INPUT",
		use: /\b(?:runCommand|bindInput|bindText|defaults)\b|\??\.\s*run\b|\??\.\s*at\s*\((?!\s*-?\d)|["'`](?:run|at)["'`]|[{,]\s*(?:run|at)\s*[,}:=]/,
	},
	{
		name: "Contexts",
		define: "CRUST_INTERNAL_NO_CONTEXTS",
		use: /\bprovide\b|\??\.\s*use\b|["'`]use["'`]|[{,]\s*use\s*[,}:=]/,
	},
	{ name: "stdin", define: "CRUST_INTERNAL_NO_STDIN", use: /\bstdin\b/ },
];

/**
 * Code this scan never reads is loaded at run time and can be handed the action's context, such
 * as a handler shipped with `crust.include`. Bun bundles an `import()` or `require()` (which it
 * emits as `__require()`) whose whole argument is one string literal; any other argument is a
 * path computed at run time. `createRequire` makes a loader that takes one, under whatever name
 * it is imported or called, so its name anywhere counts.
 */
const LOADS_AT_RUN_TIME =
	/(?:import|require)\s*\((?!\s*(?:"[^"\\\n]*"|'[^'\\\n]*')\s*[,)])|createRequire/;
/** Bun's own `require` for the modules it bundles, which is not the application's loader. */
const BUN_REQUIRE_HELPER =
	'import { createRequire } from "node:module";\nvar __require = /* @__PURE__ */ createRequire(import.meta.url);';

export type FeatureDefines = {
	/** A define for every feature, for `bun build --define` or `Bun.build({ define })`. */
	defines: Record<string, string>;
	/** One line for the build output: what was left out, or why nothing was. */
	note: string;
};

/**
 * Defines that let Bun drop Core features this entry provably never reaches. Bundles the entry
 * once without minifying and without {@link UNSCANNED_PACKAGES}, then searches that text (already
 * tree-shaken, comments removed) for each of the {@link FEATURES}.
 *
 * Soundness: the built CLI differs from source only if code reaches one of those APIs without
 * naming it (for example `app[name]` with a computed string). Then Core throws a clear error
 * instead of running the call. A build the scan does not see as the compiler does keeps every
 * feature: Bun plugins (which may rewrite sources after the scan), `crust.external` packages (not
 * bundled, so not scanned), a Node entry with a Bun shebang (which Bun bundles for another
 * target until the real build strips it), a module loaded by a computed path (never bundled, and
 * it can be handed the action's context), and a scan bundle that fails. So does
 * `"crust": { "prune": false }`.
 *
 * Every feature gets a define, "0" when kept, so a built CLI never reads these from its environment.
 */
export async function featureDefines(
	target: "bun" | "node",
	entryPath: string,
	settings: BundleSettings & { readonly prune: boolean },
	runner: BuildRunner,
): Promise<FeatureDefines> {
	if (!settings.prune) {
		return { defines: defineValues([]), note: "all kept (crust.prune is false)" };
	}
	if (settings.bunPlugins.length > 0 || settings.external.length > 0) {
		return {
			defines: defineValues([]),
			note: "all kept (crust.bunPlugins or crust.external is set)",
		};
	}
	if (target === "node" && (await hasBunShebang(entryPath))) {
		return { defines: defineValues([]), note: "all kept (the entry has a bun shebang)" };
	}
	const dir = await mkdtemp(join(tmpdir(), "crust-features-"));
	try {
		const outfile = join(dir, "scan.js");
		try {
			await runBuildProcess(
				runner,
				[
					"build",
					...toBunEnvFileArgs(settings.envFiles),
					"--env=PUBLIC_*",
					"--define",
					CRUST_BUILD_DEFINE_ARG,
					...UNSCANNED_PACKAGES.flatMap((name) => ["--external", name]),
					"--target",
					target,
					"--format",
					"esm",
					"--outfile",
					outfile,
					entryPath,
				],
				outfile,
				settings.cwd,
			);
		} catch (error) {
			// The real build reports the same failure, or succeeds where this scan cannot (an emitted asset).
			const reason =
				error instanceof Error ? (error.message.split("\n")[1] ?? error.message) : String(error);
			return {
				defines: defineValues([]),
				note: `all kept (the scan bundle failed: ${reason.trim()})`,
			};
		}
		const bundled = await readFile(outfile, "utf8");
		if (LOADS_AT_RUN_TIME.test(bundled.replace(BUN_REQUIRE_HELPER, ""))) {
			return {
				defines: defineValues([]),
				note: "all kept (a module is loaded by a computed path)",
			};
		}
		const kept: Array<string> = [];
		const leftOut = FEATURES.filter((feature) => {
			const use = feature.use.exec(bundled);
			if (use) {
				// Unminified, Bun heads each module's code with `// <path>`: named for the reader only.
				const header = /^\/\/ (\S.*)$/m.exec(
					bundled.slice(bundled.lastIndexOf("\n// ", use.index) + 1, use.index),
				);
				const where = header ? `${header[1]} uses` : "found";
				kept.push(`${feature.name} kept (${where} ${JSON.stringify(use[0])})`);
			}
			return !use;
		});
		return {
			defines: defineValues(leftOut),
			note: [
				...(leftOut.length > 0
					? [`${leftOut.map((feature) => feature.name).join(", ")} left out (no use found)`]
					: []),
				...kept,
			].join("; "),
		};
	} finally {
		await rm(dir, { recursive: true, force: true });
	}
}

// Each value keeps its quotes so bun inlines a string literal, not a number.
function defineValues(leftOut: ReadonlyArray<(typeof FEATURES)[number]>): Record<string, string> {
	return Object.fromEntries(
		FEATURES.map((feature) => [
			`process.env.${feature.define}`,
			leftOut.includes(feature) ? '"1"' : '"0"',
		]),
	);
}
