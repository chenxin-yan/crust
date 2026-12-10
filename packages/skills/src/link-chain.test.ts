import { mkdir, mkdtemp, rm, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, expect, it } from "vite-plus/test";

import { removalReaches, resolvesThrough } from "./link-chain.ts";

let tempRoot: string;

beforeEach(async () => {
	tempRoot = await mkdtemp(join(tmpdir(), "crust-link-chain-"));
});

afterEach(async () => {
	await rm(tempRoot, { recursive: true, force: true });
});

it("follows a relative link whose target climbs out of a linked directory", async () => {
	await mkdir(join(tempRoot, "real", "inner"), { recursive: true });
	await mkdir(join(tempRoot, "kept"));
	await symlink(join(tempRoot, "real", "inner"), join(tempRoot, "inner-link"));
	// `..` applies to the real directory the link sits in, not to the spelling that reached it.
	await symlink(join("..", "..", "kept"), join(tempRoot, "real", "inner", "up"));

	await expect(
		resolvesThrough(join(tempRoot, "inner-link", "up"), join(tempRoot, "kept")),
	).resolves.toBe(true);
	await expect(
		resolvesThrough(join(tempRoot, "inner-link", "up"), join(tempRoot, "real")),
	).resolves.toBe(true);
	await expect(
		removalReaches(join(tempRoot, "kept", "fresh"), join(tempRoot, "inner-link", "up")),
	).resolves.toBe(true);
	await expect(resolvesThrough(join(tempRoot, "kept"), join(tempRoot, "real"))).resolves.toBe(
		false,
	);
});

it("gives up on a link cycle instead of recursing forever", async () => {
	await symlink(join(tempRoot, "b"), join(tempRoot, "a"));
	await symlink(join(tempRoot, "a"), join(tempRoot, "b"));

	await expect(resolvesThrough(join(tempRoot, "a"), tempRoot)).rejects.toThrow(
		"Too many symbolic links",
	);
});

it.skipIf(process.platform === "win32")(
	"keeps a backslash in a POSIX file name, where it is not a separator",
	async () => {
		const dir = join(tempRoot, String.raw`work\copy`);
		await mkdir(join(dir, "skills"), { recursive: true });

		await expect(resolvesThrough(join(dir, "skills"), dir)).resolves.toBe(true);
		await expect(removalReaches(dir, join(dir, "skills"))).resolves.toBe(true);
	},
);
