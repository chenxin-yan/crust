// Generated OpenAPI commands read a setting through `bind` and `config.get()`; the config knows
// nothing about openapi.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";

import { defineConfig } from "../../src/config/index.ts";
import { Crust } from "../../src/index.ts";
import { defineApi } from "../../src/openapi/index.ts";
import { captureExecute } from "../../src/testing/index.ts";

let root: string;
const saved = {
	cwd: process.cwd(),
	xdg: process.env.XDG_CONFIG_HOME,
	appData: process.env.APPDATA,
};

beforeEach(() => {
	root = mkdtempSync(join(tmpdir(), "crust-config-openapi-"));
	// configDir() reads XDG_CONFIG_HOME on Linux and macOS, APPDATA on Windows: both point here.
	process.env.XDG_CONFIG_HOME = join(root, "xdg");
	process.env.APPDATA = join(root, "xdg");
	process.chdir(root);
});

afterEach(() => {
	process.chdir(saved.cwd);
	for (const [name, value] of [
		["XDG_CONFIG_HOME", saved.xdg],
		["APPDATA", saved.appData],
	] as const) {
		if (value === undefined) {
			delete process.env[name];
		} else {
			process.env[name] = value;
		}
	}
	vi.unstubAllGlobals();
	rmSync(root, { recursive: true, force: true });
});

const config = defineConfig({
	name: "acme",
	both: {
		account: { type: "string", description: "Account ID", env: "ACME_ACCOUNT", required: true },
	},
});

const api = defineApi({
	spec: {
		openapi: "3.1.0",
		paths: {
			"/accounts/{account_id}/zones": {
				get: {
					operationId: "listZones",
					tags: ["Zones"],
					summary: "List zones",
					parameters: [
						{ name: "account_id", in: "path", required: true, schema: { type: "string" } },
					],
					responses: { "200": { description: "Zones" } },
				},
			},
		},
	},
	baseUrl: "https://api.acme.example/v1",
}).each(() => ({ bind: { account_id: () => config.get("account") } }));

const app = new Crust("acme").extend(config.extension, api.extension).add(...api.commands);

/** The shell's environment without the setting's variable, so only the file or flag can give it. */
const withoutAccount = () => ({ env: { ...process.env, ACME_ACCOUNT: undefined } });

/** The URLs the generated command requested. */
function requests(): Array<string> {
	const urls: Array<string> = [];
	vi.stubGlobal("fetch", async (...args: ConstructorParameters<typeof Request>) => {
		urls.push(new Request(...args).url);
		return Response.json([]);
	});
	return urls;
}

it("a generated command binds a setting from the project file, or from its variable", async () => {
	writeFileSync(join(root, "acme.config.json"), JSON.stringify({ account: "from-file" }));
	const urls = requests();
	expect(await captureExecute(app, ["zones", "list-zones"], withoutAccount())).toMatchObject({
		exitCode: 0,
	});
	expect(
		await captureExecute(app, ["zones", "list-zones"], {
			env: { ...process.env, ACME_ACCOUNT: "from-env" },
		}),
	).toMatchObject({ exitCode: 0 });
	expect(urls).toEqual([
		"https://api.acme.example/v1/accounts/from-file/zones",
		"https://api.acme.example/v1/accounts/from-env/zones",
	]);
});

it("a generated command fails a missing setting before any request", async () => {
	mkdirSync(join(root, "xdg"));
	const urls = requests();
	const { exitCode, stderr } = await captureExecute(app, ["zones", "list-zones"], withoutAccount());
	expect(exitCode).toBe(2);
	expect(stderr).toContain(
		'Missing setting "account" of acme. You can:\n  - set environment variable ACME_ACCOUNT\n  - set "account" in',
	);
	expect(urls).toEqual([]);
});

it("api preview calls no binding, so it reads no file", async () => {
	writeFileSync(join(root, "acme.config.json"), "{ broken");
	const { exitCode, stdout, stderr } = await captureExecute(app, [
		"api",
		"preview",
		"zones",
		"list-zones",
	]);
	expect(exitCode, stderr).toBe(0);
	expect(JSON.parse(stdout)).toMatchObject({
		url: "https://api.acme.example/v1/accounts/{account_id}/zones",
		bound: ["account_id"],
	});
});
