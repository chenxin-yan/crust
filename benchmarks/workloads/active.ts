import { readFileSync } from "node:fs";

import { artifactPath, defineCommand, defineContext, defineExtension, execute } from "crustjs";
import { configFlags, defineConfig } from "crustjs/config";
import { apiClient, bearerAuth } from "crustjs/openapi";

// Ship the fixture's user file beside the spec, independent of the caller's home and cwd.
const settings = defineExtension("bench:settings")
	.build(() => [
		{
			path: "config/bench/config.json",
			content: readFileSync(new URL("./config.json", import.meta.url)),
		},
	])
	.setup(({ scope, commandPath }) => {
		if (
			scope.path.join(" ") !== "bench projects" ||
			commandPath.join(" ") !== "bench projects show"
		) {
			throw new Error("Unexpected projects scope or command");
		}
		process.env[process.platform === "win32" ? "APPDATA" : "XDG_CONFIG_HOME"] =
			artifactPath("config");
	});

const config = defineConfig({
	name: "bench",
	user: { org: { type: "string", required: true } },
});
const account = defineContext("account")
	.flags({ org: config.flag("org") })
	.setup(({ flags }) => ({ org: flags.org, token: `fixture-${flags.org}` }));

const api = apiClient({
	spec: new URL("./spec.json", import.meta.url),
	baseUrl: "https://api.example.invalid/v1",
	use: [account],
	auth: bearerAuth(async ({ ctx }) => ({ value: (await ctx.account).token })),
	fetch: async (url, init) => {
		const org = url.searchParams.get("org");
		if (new Headers(init.headers).get("authorization") !== `Bearer fixture-${org}`) {
			throw new Error("Expected a bearer token for the requested organization");
		}
		return Response.json({ method: init.method, url: url.href });
	},
});

const show = defineCommand("show")
	.args({ name: "project", type: "string", required: true })
	.use(account, api)
	.action(async ({ args, ctx }) => {
		const client = await ctx.api;
		return client.call("getProject", {
			path: { project: args.project },
			query: { org: (await ctx.account).org },
		});
	})
	.print((project) => JSON.stringify(project));

const projects = defineCommand("projects")
	.extend(settings, configFlags(config), api)
	.provide(account())
	.add(show);

await execute(defineCommand("bench").add(projects));
