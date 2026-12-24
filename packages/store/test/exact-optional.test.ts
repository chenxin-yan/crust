import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";

import { afterAll, expect, it } from "vite-plus/test";

// Consumers with `exactOptionalPropertyTypes` read a schema's `.optional()` property as
// `T | undefined`; JSON drops an undefined property, so the store must accept it.

const repoRoot = resolve(import.meta.dirname, "../../..");
const storePkg = resolve(import.meta.dirname, "..");
const tscBin = join(repoRoot, "node_modules/.bin/tsc");
const zodPkg = dirname(createRequire(import.meta.url).resolve("zod/package.json"));
const fixtureDir = mkdtempSync(join(tmpdir(), "crust-store-exact-"));

afterAll(() => rmSync(fixtureDir, { recursive: true, force: true }));

const CONSUMER_SOURCE = `import { createStore } from "@crustjs/store";
import { z } from "zod";

createStore({
	dirPath: "/tmp",
	name: "optional",
	fields: { item: { schema: z.object({ due: z.string().optional() }) } },
});

createStore({
	dirPath: "/tmp",
	name: "date",
	// @ts-expect-error -- a Date is not JSON, optional or not
	fields: { item: { schema: z.object({ due: z.date().optional() }) } },
});
`;

/** Compiles `source` as a consumer of the built package would, with `options` over strict. */
function compileConsumer(name: string, source: string, options: Record<string, boolean>) {
	const dir = join(fixtureDir, name);
	mkdirSync(join(dir, "node_modules/@crustjs"), { recursive: true });
	symlinkSync(storePkg, join(dir, "node_modules/@crustjs/store"));
	symlinkSync(zodPkg, join(dir, "node_modules/zod"));
	writeFileSync(join(dir, "consumer.ts"), source);
	writeFileSync(
		join(dir, "tsconfig.json"),
		JSON.stringify({
			compilerOptions: {
				module: "esnext",
				moduleResolution: "bundler",
				target: "esnext",
				strict: true,
				...options,
				noEmit: true,
				skipLibCheck: true,
				types: [],
			},
			include: ["consumer.ts"],
		}),
	);
	const result = spawnSync(tscBin, ["-p", "."], { cwd: dir, timeout: 60_000 });
	return { output: result.stdout.toString() + result.stderr.toString(), status: result.status };
}

it("accepts optional schema properties under exactOptionalPropertyTypes", () => {
	expect(compileConsumer("exact", CONSUMER_SOURCE, { exactOptionalPropertyTypes: true })).toEqual({
		output: "",
		status: 0,
	});
});

// Without strictNullChecks every type admits `undefined`, so "no lock" cannot be read off
// `undefined extends L`: the store must still be typed by the lock it was given.
const LOOSE_NULLS_SOURCE = `import { createStore, fileLock } from "@crustjs/store";

const fields = { n: { type: "number", default: 0 } } as const;

const plain = createStore({ dirPath: "/tmp", name: "plain", fields });
void plain.write({ n: 1 });
// @ts-expect-error -- patch needs a lock
void plain.patch({ n: 1 });

const locked = createStore({ dirPath: "/tmp", name: "locked", fields, lock: fileLock() });
void locked.patch({ n: 1 });
`;

it("types a store by its lock for a consumer without strictNullChecks", () => {
	expect(compileConsumer("loose", LOOSE_NULLS_SOURCE, { strictNullChecks: false })).toEqual({
		output: "",
		status: 0,
	});
});
