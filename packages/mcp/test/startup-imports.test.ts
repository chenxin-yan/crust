import { snapshot, defineCommand } from "crustjs";
import { expect, it, vi } from "vite-plus/test";

const state = vi.hoisted(() => ({ allowSdk: false }));

// CLIs using mcp() should pay for the SDK only when serving.
vi.mock("@modelcontextprotocol/server", async (importOriginal) => {
	if (!state.allowSdk) {
		throw new Error("the MCP SDK was loaded on import");
	}
	return importOriginal();
});
vi.mock("@modelcontextprotocol/server/stdio", () => {
	throw new Error("the stdio transport was loaded before serving over stdio");
});

it("loads the MCP SDK only when serving", async () => {
	const { createMcpServer, mcp, toolsFromSnapshot } = await import("../src/index.ts");
	const app = defineCommand("acme")
		.extend(mcp())
		.action(() => "ok");
	expect(toolsFromSnapshot(await snapshot(app))).toHaveLength(1);

	state.allowSdk = true;
	const server = await createMcpServer(app);
	await server.close();
});
