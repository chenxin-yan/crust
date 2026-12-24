import { setTimeout } from "node:timers/promises";

import { createAuth } from "@crustjs/auth";
import { defineCommand, defineContext, execute } from "crustjs";
import type { ContextMap } from "crustjs";
import { confirmation } from "crustjs/extensions";
import { apiCommand, bearerAuth, defineApi } from "crustjs/openapi";
import type { ApiClient, Specs } from "crustjs/openapi";

//#region cli
const api = defineApi({
	// The pinned OpenAPI document, kept out of the bundle.
	spec: new URL("./acme.openapi.jsonc", import.meta.url),
	baseUrl: "https://api.acme.example/v1",
	// Opt into the raw `api` and `api preview` commands; omit to leave `api` free.
	command: apiCommand,
	// The next page from a `Link: <url>; rel="next"` header; undefined after the last page.
	paginate: (response) => {
		const next = /<([^>]+)>;\s*rel="next"/.exec(response.headers.get("link") ?? "")?.[1];
		return next === undefined ? undefined : { path: next };
	},
}).auth(() => ({ Authorization: `Bearer ${process.env.ACME_TOKEN}` }));

// Your own command, with the client of `api`'s `.auth()`, which the handles after it share.
const whoami = defineCommand("whoami", { description: "Print the signed-in user" })
	.use(api.client)
	.action(async ({ ctx, stdout }) => {
		const client = await ctx.api;
		const user = await client.call("getUser", { path: { id: "me" } });
		stdout(user.name);
	});

const acme = api
	// Every generated command uses `confirmation`, which types `ctx` below.
	.use(confirmation)
	.onConfirm(async (ctx, message) => (await ctx.confirm)(message))
	// A command per operation, in its first tag's group: `acme users get <id>`.
	.each((op) => ({ name: op.id === "getUser" ? "get" : undefined }))
	.override({
		deleteUser: {
			expect: { method: "DELETE", path: "/users/{id}" },
			name: "delete",
			confirm: "Delete this user?",
		},
	})
	// Beside the generated commands: `acme users whoami`.
	.add("users", whoami);

const app = acme.command(defineCommand("acme").extend(confirmation()));
await execute(app);
//#endregion

//#region mount
const eastService = defineApi({
	id: "east",
	spec: new URL("./acme.openapi.jsonc", import.meta.url),
	baseUrl: "https://east.acme.example/v1",
	command: apiCommand,
});
const westService = defineApi({
	id: "west",
	spec: new URL("./acme.openapi.jsonc", import.meta.url),
	baseUrl: "https://west.acme.example/v1",
	command: apiCommand,
});

const east = eastService.command("east", { aliases: ["e"] });
const west = westService.command("west");

// Reusing one service (`east` and `mirror`) shares `east/` build files;
// independent file-backed services (`east` and `west`) use distinct `id`s.
export const suite = defineCommand("suite").add(east, east.as("mirror"), west);
//#endregion

//#region profile
// `--profile <name>` on the commands that send requests picks the login; without it, the current profile.
const profile = defineContext("profile")
	.flags({ profile: { type: "string", description: "The profile to use" } })
	.setup(({ flags }) => flags.profile);

const accounts = createAuth({
	app: "acme",
	issuer: "https://login.acme.example",
	clientId: "acme-cli",
	apiOrigins: ["https://api.acme.example"],
	profiles: {},
});

const profiled = defineApi({
	spec: new URL("./acme.openapi.jsonc", import.meta.url),
	baseUrl: "https://api.acme.example/v1",
})
	.use(profile)
	.auth(
		bearerAuth(async ({ ctx, signal, baseUrl }) =>
			accounts.profile(await ctx.profile).token({ signal, baseUrl }),
		),
	);

// Provide `profile` on the builder before `.command(builder)`.
export const profiledCli = profiled.command(defineCommand("acme").provide(profile()));
//#endregion

//#region helper
// Generic in the Contexts the client's `auth` reads, so it takes the client of any `.auth()`.
export async function userName<AuthDeps extends ContextMap>(
	client: ApiClient<Specs["acme"]["operations"], AuthDeps>,
): Promise<string> {
	return (await client.call("getUser", { path: { id: "me" } })).name;
}
//#endregion

//#region own-fetch
// The app's own rule: wait out a 429 that gives `Retry-After` in seconds, up to three tries.
// Only a request without a body is sent again, since the first try may have read a streamed one.
const patient = async (input: URL, init: RequestInit): Promise<Response> => {
	for (let attempt = 1; ; attempt++) {
		const response = await fetch(input, init);
		const retryAfter = response.headers.get("retry-after") ?? "";
		const wait = /^\d+$/.test(retryAfter) ? Number(retryAfter) : Infinity;
		if (
			response.status !== 429 ||
			attempt === 3 ||
			(init.body !== null && init.body !== undefined) ||
			wait > 30
		) {
			return response;
		}
		await response.body?.cancel();
		await setTimeout(wait * 1000, undefined, { signal: init.signal ?? undefined });
	}
};

export const patientApi = defineApi({
	spec: new URL("./acme.openapi.jsonc", import.meta.url),
	baseUrl: "https://api.acme.example/v1",
	fetch: patient,
	// Credentials stay in `.auth()`, which keeps them on the API's origin.
}).auth(() => ({ Authorization: `Bearer ${process.env.ACME_TOKEN}` }));
//#endregion

//#region unwrap
// For an API that wraps every result as `{ "result": … }`: `body` is `unknown`, so narrow it.
export const unwrapped = api.each(() => ({
	unwrap: (body) =>
		typeof body === "object" && body !== null && "result" in body ? body.result : undefined,
}));
//#endregion

//#region curated
// Only the listed operations become commands; the others stay reachable with `api <path>`.
const keep = new Set(["getUser", "deleteUser"]);
export const curated = api.each((op) => ({ exclude: !keep.has(op.id) }));
//#endregion

//#region read-only
// No command that writes. `undefined` keeps the default, so deprecated operations stay out.
export const readOnly = api.each((op) => ({ exclude: op.method !== "get" || undefined }));
//#endregion

//#region start-empty
// On a large spec: no command at first, then one operation at a time.
export const grown = api.each(() => ({ exclude: true })).override({ getUser: { exclude: false } });
//#endregion

// The part of what inspex registers from acme.openapi.jsonc that these examples use: its
// `operations`, without the response `headers` that `call()` does not read. This docs site runs
// no content mapper, so it declares them by hand.
declare module "crustjs/openapi" {
	interface Specs {
		acme: {
			operations: {
				getUser: {
					parameters: { query?: never; header?: never; path: { id: string }; cookie?: never };
					requestBody?: never;
					responses: {
						200: { content: { "application/json": { id: string; name: string } } };
					};
				};
				deleteUser: {
					parameters: { query?: never; header?: never; path: { id: string }; cookie?: never };
					requestBody?: never;
					responses: { 204: { content?: never } };
				};
			};
		};
	}
}
