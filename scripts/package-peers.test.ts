import { globSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";

import { expect, it } from "vite-plus/test";

// The optional TypeScript peer states which compilers Crust's types support. npm
// rejects an install whose TypeScript misses any package's range (ERESOLVE), so
// one package with a narrower range breaks every project on the excluded versions.
// @crustjs/crust requires it, with the same range: `crust build` runs the project's tsc.

const repoRoot = resolve(import.meta.dirname, "..");

it("every package declares the same TypeScript peer, optional except in @crustjs/crust", () => {
	const peers = globSync("packages/*/package.json", { cwd: repoRoot }).flatMap((path) => {
		const manifest = JSON.parse(readFileSync(join(repoRoot, path), "utf8")) as {
			name: string;
			peerDependencies?: Record<string, string>;
			peerDependenciesMeta?: Record<string, { optional?: boolean }>;
		};
		const range = manifest.peerDependencies?.typescript;
		if (range === undefined) {
			return [];
		}
		return [
			{ name: manifest.name, range, optional: manifest.peerDependenciesMeta?.typescript?.optional },
		];
	});
	expect(peers.length).toBeGreaterThan(0);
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
