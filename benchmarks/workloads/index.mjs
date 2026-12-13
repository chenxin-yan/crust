import { writeFileSync } from "node:fs";
import { join } from "node:path";

// PR comparisons only. Keep the three-command cross-library workload unchanged.
export const large = {
	name: "100 commands",
	source: "large.ts",
	scenarios: [
		{
			args: ["deploy-project", "acme", "-r", "eu", "--retries", "3", "-f"],
			stdout: "deploy project acme eu 3 true\n",
		},
		{
			args: ["completion", "bash"],
			label: "completion bash",
			includes: ["deploy-project", "archive-log", "--retries"],
		},
		{ args: ["search", "rotate-key"], includes: ["bench rotate-key", "rotate a key"] },
		{ args: ["schema", "deploy-project"], includes: ['"region"', '"retries"', '"force"'] },
		{ args: ["--llms"], includes: ["deploy-project", "archive-log", "--retries"] },
	],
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
	scenarios: [
		{ args: ["status"], stdout: "ready\n" },
		{
			args: ["api", "preview", "projects", "list-project", "--", "--limit", "3"],
			label: "api preview",
			includes: ["GET", "https://api.example.invalid/projects/list?limit=3"],
		},
	],
};
