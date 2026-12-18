import { isJsonObject, parseJsonText } from "./json.ts";

/**
 * Set by `crust build` while it prepares the Command Snapshot: the absolute
 * entry-isolated directory Extension build hooks write into. Core reads it
 * to run the hooks; `artifactPath` reads it so sections evaluated during
 * that run see the artifacts being built instead of the previous `.crust/root`.
 */
export const BUILD_OUT_DIR_ENV = "CRUST_INTERNAL_BUILD_OUT_DIR";

type StandaloneGlobals = {
	Bun?: { main?: string };
};

type SeaProcess = {
	getBuiltinModule?: (id: "node:sea") => { isSea(): boolean } | undefined;
};

/**
 * True inside a `bun build --compile` executable or a Node single executable
 * application.
 */
export function isCompiledExecutable(): boolean {
	// SAFETY: the global is optional and every access below is optional-chained.
	// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- Node's types declare no `Bun` global; this describes the optional one Bun provides.
	const { Bun } = globalThis as StandaloneGlobals;
	// Bun serves the embedded entry from a virtual filesystem (`/$bunfs/` on POSIX,
	// `B:/~BUN/` on Windows), which leaves no real source path to walk from.
	const bunMain = Bun?.main ?? "";
	return (
		bunMain.startsWith("/$bunfs/") ||
		/^[A-Za-z]:[\\/]~BUN[\\/]/.test(bunMain) ||
		// A static `node:sea` import would fail to load on Bun. A SEA's
		// `import.meta.url` is the executable (or undefined after GC), never the
		// bundle layout below.
		// SAFETY: Node added getBuiltinModule in 22.3 and Bun returns undefined
		// for `node:sea`; both are optional-chained.
		(process as SeaProcess).getBuiltinModule?.("node:sea")?.isSea() === true
	);
}

/**
 * True when the CLI runs from source (`bun run`, `node`), including the entry
 * `crust build` runs to prepare its snapshot: neither a compiled executable nor a Crust-built
 * bundle. Artifacts then come from a checkout's last build, not from an installed CLI.
 */
export function isSourceRun(): boolean {
	// The bundle check first: a Crust-built bundle answers it without probing for an executable.
	// `crust build` defines `__CRUST_BUILT__` in every Bun/Node bundle, so the ternary folds.
	return typeof __CRUST_BUILT__ === "undefined" ? !isCompiledExecutable() : false;
}

// Every segment must name something, which also rejects absolute paths and escapes.
// A Windows drive (`D:`, `D:file`) would replace the shipped root.
const isInvalidSegment = (segment: string) =>
	segment === "" || segment === "." || segment === ".." || /^[A-Za-z]:/.test(segment);

/**
 * Absolute path of a file or directory shipped with this CLI. `path` starts with
 * a build artifact or `crust.include` directory name and may continue below it,
 * such as `"skills"` or `"templates/base"`.
 *
 * The shipped root is computed from how the CLI is running — never probed:
 * - Compiled executable (Bun or Node SEA): `<dir of the executable>/<path>`, which
 *   is a platform package's `bin/` or wherever the binary was placed.
 * - Crust-built Bun/Node bundle: `<path>` next to the bundle's `bin/` directory,
 *   i.e. `.crust/root/<path>` in place and `<installed root>/<path>` after install.
 *   Build-only environment is ignored.
 * - Source (`bun run`, `node`), from the nearest package root of the real
 *   `process.argv[1]` entrypoint (following source links): a path under one of
 *   that `package.json`'s `crust.include` folders is that folder in the project.
 *   Any other path is `<build output dir>/<path>` during snapshot preparation
 *   inside `crust build` (what earlier Extension build hooks wrote in this same
 *   build), and otherwise `.crust/root/<path>`, the output of the last `crust build`.
 *
 * @throws {Error} when `path` is absolute, or has an empty, `.` or `..` segment or one
 *   starting with a drive such as `D:`, or in source mode when the entrypoint cannot be resolved or has no
 *   enclosing `package.json`.
 */
export function artifactPath(path: string): string {
	const segments = path.split(/[\\/]/);
	if (segments.some(isInvalidSegment)) {
		throw new Error(
			`Artifact path must be names separated by "/", such as "templates/base", got ${JSON.stringify(path)}.`,
		);
	}

	const pathModule = process.getBuiltinModule("node:path");
	if (isCompiledExecutable()) {
		return pathModule.join(pathModule.dirname(process.execPath), ...segments);
	}

	// Tested by the `if` itself, so a Crust-built bundle drops the source branch.
	if (typeof __CRUST_BUILT__ === "undefined") {
		return sourceArtifactPath(path, segments);
	}
	// import.meta.dirname is the `bin/` of the bundle or one of its chunks, and Node
	// realpaths it, unlike process.argv[1] through a node_modules/.bin symlink.
	return pathModule.resolve(import.meta.dirname, "..", ...segments);
}

function sourceArtifactPath(path: string, segments: ReadonlyArray<string>): string {
	const pathModule = process.getBuiltinModule("node:path");
	const entrypoint = process.argv[1];
	let sourceEntrypoint = entrypoint;
	if (entrypoint) {
		try {
			// Node keeps a source npm-link's consumer-side .bin path in argv[1].
			sourceEntrypoint = process.getBuiltinModule("node:fs").realpathSync(entrypoint);
		} catch (error) {
			throw new Error(
				`Could not resolve artifact "${path}": could not resolve source entrypoint "${entrypoint}".`,
				{ cause: error },
			);
		}
	}
	const packageRoot = sourceEntrypoint ? findNearestPackageRoot(sourceEntrypoint) : null;
	if (!packageRoot) {
		throw new Error(
			`Could not resolve artifact "${path}": no package.json was found above ` +
				`${entrypoint ? `entrypoint "${entrypoint}"` : "process.argv[1] (unset)"}.`,
		);
	}
	// A crust.include folder is read where it is edited, so it is current before any build.
	const manifest = parseJsonText(
		process
			.getBuiltinModule("node:fs")
			.readFileSync(pathModule.join(packageRoot, "package.json"), "utf8"),
	);
	const crust = isJsonObject(manifest) ? manifest.crust : undefined;
	const include = isJsonObject(crust) && Array.isArray(crust.include) ? crust.include : [];
	const included = include.some((entry) => {
		if (typeof entry !== "string") {
			return false;
		}
		// Normalized as `crust build` stages it; a folder outside the project starts with `..`.
		const name = pathModule.relative(packageRoot, pathModule.resolve(packageRoot, entry));
		return (
			name !== "" && name.split(pathModule.sep).every((part, index) => part === segments[index])
		);
	});
	if (included) {
		return pathModule.join(packageRoot, ...segments);
	}

	// The hooks write a build's artifacts there while `crust build` prepares the snapshot.
	const buildOutDir = process.env[BUILD_OUT_DIR_ENV];
	if (buildOutDir) {
		return pathModule.join(buildOutDir, ...segments);
	}
	return pathModule.join(packageRoot, ".crust", "root", ...segments);
}

/** The nearest directory at or above `start`, a real path, that holds a `package.json`. */
function findNearestPackageRoot(start: string): string | null {
	const { existsSync } = process.getBuiltinModule("node:fs");
	const pathModule = process.getBuiltinModule("node:path");
	let current = start;
	while (true) {
		// A file entry has no `package.json` under it, so the walk moves on to its directory.
		if (existsSync(pathModule.join(current, "package.json"))) {
			return current;
		}
		const parent = pathModule.dirname(current);
		if (parent === current) {
			return null;
		}
		current = parent;
	}
}
