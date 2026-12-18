import { writeFileSync } from "node:fs";
import { join } from "node:path";

// PR comparisons only. Keep the three-command cross-library workload unchanged.
const deploy = {
	args: ["deploy-project", "acme", "-r", "eu", "--retries", "3", "-f"],
	stdout: "deploy project acme eu 3 true\n",
};
const search = { args: ["search", "rotate-key"], includes: ["bench rotate-key", "rotate a key"] };
const schema = {
	args: ["schema", "deploy-project"],
	includes: ['"region"', '"retries"', '"force"'],
};

export const large = {
	name: "100 commands",
	source: "large.ts",
	scenarios: [
		deploy,
		{ args: ["--help"], includes: ["deploy-project", "archive-log"] },
		{
			args: ["deploy-project", "--help"],
			label: "deploy-project --help",
			includes: ["--region", "--retries", "--force"],
		},
		{
			args: ["completion", "bash"],
			label: "completion bash",
			includes: ["deploy-project", "archive-log", "--retries"],
		},
		search,
		schema,
		{ args: ["--llms"], includes: ["deploy-project", "archive-log", "--retries"] },
	],
	session: [
		search,
		schema,
		deploy,
		{
			args: ["archive-log", "prod", "-r", "us", "--retries", "0"],
			stdout: "archive log prod us 0 false\n",
		},
		deploy,
	],
};

const status = { args: ["status"], stdout: "ready\n" };
const listProjects = {
	args: ["api", "preview", "projects", "list-project", "--", "--limit", "3"],
	label: "api preview",
	includes: ["GET", "https://api.example.invalid/projects/list?limit=3"],
};

export const openapi = {
	name: "OpenAPI",
	source: "openapi.ts",
	prepare(dir) {
		// A file spec exercises the build index and lets a local action skip unrelated groups.
		const paths = {};
		for (const resource of [
			"Project",
			"User",
			"Team",
			"Release",
			"Build",
			"Region",
			"Service",
			"Log",
			"Role",
			"Key",
		]) {
			const group = resource.toLowerCase() + "s";
			for (const verb of [
				"list",
				"check",
				"describe",
				"preview",
				"inspect",
				"search",
				"watch",
				"read",
				"export",
				"compare",
			]) {
				paths[`/${group}/${verb}`] = {
					get: {
						operationId: verb + resource,
						tags: [group],
						summary: `${verb} ${resource} details`,
						parameters: [
							{ name: "limit", in: "query", schema: { type: "integer", minimum: 1, maximum: 50 } },
						],
						responses: {
							200: {
								description: "OK",
								content: {
									"application/json": {
										schema: { type: "object", properties: { id: { type: "string" } } },
									},
								},
							},
						},
					},
				};
			}
		}
		writeFileSync(
			join(dir, "spec.json"),
			JSON.stringify({ openapi: "3.1.0", info: { title: "Benchmark", version: "1.0.0" }, paths }),
		);
	},
	scenarios: [status, listProjects],
	session: [
		status,
		listProjects,
		{
			args: ["api", "preview", "keys", "inspect-key", "--", "--limit", "1"],
			includes: ["GET", "https://api.example.invalid/keys/inspect?limit=1"],
		},
		status,
	],
};
