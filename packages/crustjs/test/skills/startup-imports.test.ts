import { expect, it, vi } from "vite-plus/test";

// Only the `skills` command prompts or shows a spinner; other commands should not pay to load them.
vi.mock("@crustjs/prompts", () => {
	throw new Error("@crustjs/prompts was loaded on import");
});
vi.mock("@crustjs/progress", () => {
	throw new Error("@crustjs/progress was loaded on import");
});
// Node built-ins load where they are used, so a bundled CLI does not load them for every command.
vi.mock("node:fs", () => {
	throw new Error("node:fs was loaded on import");
});
vi.mock("node:fs/promises", () => {
	throw new Error("node:fs/promises was loaded on import");
});
vi.mock("node:os", () => {
	throw new Error("node:os was loaded on import");
});
vi.mock("node:path", () => {
	throw new Error("node:path was loaded on import");
});

// `vi.mock` sees only `import`; the package gets built-ins with `process.getBuiltinModule`.
it("does not load prompts, progress, or Node built-ins when imported", async () => {
	const getBuiltinModule = vi.spyOn(process, "getBuiltinModule");
	await expect(import("../../src/skills/index.ts")).resolves.toHaveProperty("skills");
	expect(getBuiltinModule).not.toHaveBeenCalledWith("node:fs");
	expect(getBuiltinModule).not.toHaveBeenCalledWith("node:fs/promises");
	expect(getBuiltinModule).not.toHaveBeenCalledWith("node:os");
	expect(getBuiltinModule).not.toHaveBeenCalledWith("node:path");
});
