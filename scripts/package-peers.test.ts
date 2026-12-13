import { globSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";

import { isJsonObject, parseJsonText } from "@crustjs/utils/json";
import { expect, it } from "vite-plus/test";

// The optional TypeScript peer states which compilers Crust's types support. npm
// rejects an install whose TypeScript misses any package's range (ERESOLVE), so
// one package with a narrower range breaks every project on the excluded versions.
// @crustjs/crust requires it, with the same range: `crust build` runs the project's tsc.

const repoRoot = resolve(import.meta.dirname, "..");

it("every library with a root export declares the same TypeScript peer, optional except in @crustjs/crust", () => {
	const peers = globSync("packages/*/package.json", { cwd: repoRoot }).flatMap((path) => {
		const manifest = parseJsonText(readFileSync(join(repoRoot, path), "utf8"));
		if (!isJsonObject(manifest)) {
			throw new Error(`${path} is not a JSON object`);
		}
		const { name, peerDependencies, peerDependenciesMeta } = manifest;
		const range = isJsonObject(peerDependencies) ? peerDependencies.typescript : undefined;
		const hasRootExport = isJsonObject(manifest.exports) && "." in manifest.exports;
		if (!hasRootExport && range === undefined) {
			return [];
		}
		expect(range, `${path} must declare peerDependencies.typescript`).toBeTypeOf("string");
		const meta = isJsonObject(peerDependenciesMeta) ? peerDependenciesMeta.typescript : undefined;
		return [{ name, range, optional: isJsonObject(meta) ? meta.optional : undefined }];
	});
	const [first] = peers;
	if (first === undefined) {
		throw new Error("Expected a package that declares a TypeScript peer");
	}
	const range = first.range;
	expect(peers).toEqual(
		peers.map(({ name }) => ({
			name,
			range,
			optional: name === "@crustjs/crust" ? undefined : true,
		})),
	);
});
