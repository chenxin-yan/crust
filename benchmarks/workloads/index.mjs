import { writeFileSync } from "node:fs";
import { join } from "node:path";

// Compare distribution sizes without adding these cases to the startup matrix.
// The starter comes from each checkout; the remaining programs are fixed inputs.
const plain = { args: [], stdout: "ok\n", stderr: "" };
const json = { args: ["--json"], stdout: '"ok"\n', stderr: "" };
export const consumers = [
	{
		name: "create-crust starter",
		starter: true,
		scenarios: [
			{ args: [], stdout: "Hello, world!\n", stderr: "" },
			{ args: ["Ada", "-g", "Hi"], stdout: "Hi, Ada!\n", stderr: "" },
		],
	},
	{ name: "Minimal", source: "shipped/minimal.ts", scenarios: [plain] },
	{ name: "JSON", source: "shipped/json.ts", scenarios: [plain, json] },
	{
		name: "JSON + defineError",
		source: "shipped/error.ts",
		requiredExport: "defineError",
		scenarios: [
			{
				args: ["--json"],
				exitCode: 3,
				stdout: "",
				stderr: '{"code":"MISSING","message":"Not found","details":{"id":"a"}}\n',
			},
		],
	},
	{
		name: "JSON + defineDiagnostic",
		source: "shipped/diagnostic.ts",
		requiredExport: "defineDiagnostic",
		scenarios: [
			{
				...json,
				stderr:
					'{"type":"diagnostic","code":"PARTIAL","level":"notice","message":"More results","details":{"limit":1}}\n',
			},
		],
	},
	{
		name: "nextSteps",
		source: "shipped/next-steps.ts",
		scenarios: [{ ...plain, stderr: "Next steps:\n  bench status\n" }],
	},
];

// Crust-only workloads. Keep the three-command cross-library workload unchanged.
const deploy = {
	args: ["deploy-project", "acme", "-r", "eu", "--retries", "3", "-f"],
	stdout: "deploy project acme eu 3 true\n",
};
const rootHelp = { args: ["--help"], includes: ["deploy-project", "archive-log"] };
const search = { args: ["search", "rotate-key"], includes: ["bench rotate-key", "rotate a key"] };
const schema = {
	args: ["schema", "deploy-project"],
	includes: ['"region"', '"retries"', '"force"'],
};

export const large = {
	name: "100 commands · deferred",
	source: "large.ts",
	scenarios: [
		deploy,
		rootHelp,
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

// Keep the original deferred workload for historical comparisons. The direct variant
// exercises ordinary declarations on the same commands, without a timed mode switch.
export const direct = {
	name: "100 commands · direct",
	source: large.source,
	scenarios: [deploy, rootHelp],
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

export const active = {
	name: "Authenticated API call",
	source: "active.ts",
	prepare(dir) {
		writeFileSync(join(dir, "config.json"), JSON.stringify({ org: "acme" }));
		// One request in a larger API. Model shared references, not just an isolated endpoint.
		const paths = {};
		for (let i = 0; i < 100; i++) {
			const path = i === 0 ? "/projects/{project}" : `/projects/{project}/reports/${i}`;
			paths[path] = {
				get: {
					operationId: i === 0 ? "getProject" : `getReport${i}`,
					parameters: [
						{ $ref: "#/components/parameters/Project" },
						{ $ref: "#/components/parameters/Org" },
					],
					responses: { 200: { $ref: "#/components/responses/Result" } },
				},
			};
		}
		const spec = {
			openapi: "3.1.0",
			info: { title: "Projects", version: "1.0.0" },
			paths,
			components: {
				responses: {
					Result: {
						description: "OK",
						content: { "application/json": { schema: { type: "object" } } },
					},
				},
				parameters: {
					Project: { name: "project", in: "path", required: true, schema: { type: "string" } },
					Org: { name: "org", in: "query", required: true, schema: { type: "string" } },
				},
			},
		};
		writeFileSync(join(dir, "spec.json"), JSON.stringify(spec));
	},
	scenarios: [
		{
			args: ["projects", "show", "web"],
			label: "projects show",
			stdout: '{"method":"GET","url":"https://api.example.invalid/v1/projects/web?org=acme"}\n',
		},
		{
			args: ["projects", "show", "web", "--org", "demo"],
			label: "projects show --org",
			stdout: '{"method":"GET","url":"https://api.example.invalid/v1/projects/web?org=demo"}\n',
		},
	],
};
