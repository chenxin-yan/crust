//#region extension
import { mcp } from "@crustjs/mcp";
import { defineCommand } from "crustjs";

const deploy = defineCommand("deploy", { description: "Deploy the app" })
	.args({ name: "target", type: "string", required: true, choices: ["staging", "prod"] })
	.flags({ "dry-run": { type: "boolean" } })
	.action(({ args, flags }) => ({ target: args.target, dryRun: flags["dry-run"] === true }));

// `mcp` serves the tree it runs in, so commands added after `.extend(mcp())` are tools too.
export const app = defineCommand("my-cli", { description: "Manage deployments", version: "1.2.3" })
	.extend(mcp())
	.add(
		deploy,
		defineCommand("wipe", { description: "Delete everything", mcp: false }).action(() => {}),
	);
//#endregion

//#region renamed
import { run } from "crustjs";

const renamed = defineCommand("my-cli")
	.extend(mcp({ commandName: "serve-mcp" }))
	.add(deploy);

export async function vscodeConfig() {
	return run(renamed, ["serve-mcp", "config"], { flags: { client: "vscode" } });
}
//#endregion

//#region key
export const status = defineCommand("status", {
	description: "Show deployment status",
	mcp: { readOnlyHint: true, openWorldHint: false },
}).action(() => ({ healthy: true }));

// Opens a browser; an agent cannot finish it.
export const login = defineCommand("login", { description: "Sign in", mcp: false }).action(
	() => {},
);
//#endregion

//#region headless
import { serveStdio } from "@crustjs/mcp";

await serveStdio(app);
//#endregion

//#region manifest
import { toolsFromSnapshot } from "@crustjs/mcp";
import { snapshot } from "crustjs";

// `wipe` sets `mcp: false`, so it is not listed.
const tools = toolsFromSnapshot(await snapshot(app));
console.log(tools.map((tool) => tool.name)); // => ["deploy"]
console.log(tools[0]?.inputSchema);
// => {
//   type: "object",
//   properties: {
//     target: { type: "string", enum: ["staging", "prod"] },
//     "dry-run": { type: "boolean" },
//   },
//   required: ["target"],
// }
//#endregion
