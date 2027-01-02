import { BUN_TARGET_NAMES } from "@crustjs/cli/metadata";
import { defineCommand } from "crustjs";
import { captureExecute } from "crustjs/testing";
import { afterEach, expect, it, vi } from "vite-plus/test";
import { z } from "zod";

import type { BuildMeasurements } from "../../../packages/crust/src/measurements.ts";
import { measureCommand, usageTelemetry } from "../../../packages/crust/src/telemetry.ts";
import { publishedPages } from "../docs-pages";
import { collect } from "../src/collector";

const origin = "https://crustjs.com";
const catalogs = [new Set(["/docs"])];
const codeCopy = { locale: "ja", action: { event: "code_copy", page: "/docs" } };
const command = {
	event: "command_finished",
	ci: false,
	version: "0.15.1",
	command: "build",
	os: "darwin",
	arch: "arm64",
	host_runtime: "node",
	host_runtime_version: "26.15.1",
	duration_ms: 1842,
	outcome: "completed",
};

const mode = {
	runtime: "node",
	artifact: "binary",
	targets: ["linux-x64"],
	runtime_source: "inferred",
	entry_count: 2,
	typecheck: true,
	validate: true,
	bytecode: false,
	aot: false,
	code_cache_applied: "none",
};
const bunPackage = {
	runtime: "bun",
	artifact: "package",
	targets: undefined,
	code_cache_applied: undefined,
};
const waitUntil = vi.fn();

function receive(
	data: unknown,
	token = "test",
	success = true,
	headers: Record<string, string> = {},
	pages = catalogs,
) {
	const body = typeof data === "string" ? data : JSON.stringify(data);
	const request = new Request(origin + "/api/telemetry", {
		method: "POST",
		headers: {
			"content-type": "application/json",
			"cf-connecting-ip": "192.0.2.1",
			cookie: "user=secret",
			...headers,
		},
		body,
	});
	return collect(request, { token, allow: async () => success, waitUntil }, pages);
}

function forwardedEvent([, init]: Parameters<typeof fetch>) {
	return z
		.strictObject({
			api_key: z.string(),
			distinct_id: z.uuid(),
			event: z.string(),
			properties: z.record(z.string(), z.unknown()),
		})
		.parse(JSON.parse(z.string().parse(init?.body)));
}

afterEach(() => vi.unstubAllGlobals());

it("only accepts POST requests to the telemetry endpoint", async () => {
	const allow = vi.fn(async () => true);
	const bindings = { token: "test", allow, waitUntil };
	const wrongPath = new Request(origin + "/api/other", { method: "POST" });
	expect((await collect(wrongPath, bindings, catalogs)).status).toBe(404);
	const get = await collect(new Request(origin + "/api/telemetry"), bindings, catalogs);
	expect(get.status).toBe(405);
	expect(get.headers.get("Allow")).toBe("POST");
	expect(allow).not.toHaveBeenCalled();
});

it("sends one new, unlinked US event per accepted request without browser metadata", async () => {
	const send = vi.fn<typeof fetch>().mockResolvedValue(new Response());
	vi.stubGlobal("fetch", send);
	await receive(codeCopy);
	await receive({ ...command, ...mode });
	expect(waitUntil).toHaveBeenCalledWith(expect.any(Promise));
	for (const [url, init] of send.mock.calls) {
		expect(url).toBe("https://us.i.posthog.com/i/v0/e/");
		expect(init?.redirect).toBe("manual");
		expect(init?.headers).toEqual({ "content-type": "application/json" });
	}
	const events = send.mock.calls.map(forwardedEvent);
	const privacy = { $process_person_profile: false, $geoip_disable: true };
	expect(events).toEqual([
		{
			api_key: "test",
			distinct_id: expect.any(String),
			event: "code_copy",
			properties: { ...privacy, locale: "ja", page: "/docs" },
		},
		{
			api_key: "test",
			distinct_id: expect.any(String),
			event: "command_finished",
			properties: {
				...privacy,
				version: "0.15.1",
				command: "build",
				ci: false,
				os: "darwin",
				arch: "arm64",
				host_runtime: "node",
				host_runtime_version: "26.15.1",
				...mode,
				duration_ms: 1842,
				outcome: "completed",
			},
		},
	]);
	expect(events[0]?.distinct_id).not.toBe(events[1]?.distinct_id);
});

it("accepts cancellations before planning and distinguishes install copies and the star link", async () => {
	const send = vi.fn<typeof fetch>().mockResolvedValue(new Response());
	vi.stubGlobal("fetch", send);
	const invite = {
		event: "outbound_click",
		page: "/",
		destination: "github",
		placement: "star_invite",
	};
	const copy = { event: "install_copy", manager: "npm" };
	const actions = [invite, { ...copy, placement: "hero" }, { ...copy, placement: "tabs" }];
	await receive({ ...command, outcome: "cancelled" });
	for (const action of actions) {
		await receive({ locale: "en", action });
	}
	expect(send).toHaveBeenCalledTimes(4);
	expect(send.mock.calls[0]?.[1]?.body).toContain('"outcome":"cancelled"');
	for (const [index, action] of actions.entries()) {
		expect(send.mock.calls[index + 1]?.[1]?.body).toContain(`"placement":"${action.placement}"`);
	}
});

const selection = {
	event: "search_completed",
	result_count: 1,
	selected: true,
	selected_page: "/docs",
	selected_position: 1,
};

it("accepts live and incoming pages without combining their search results", async () => {
	const xml = `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
		<url><loc>https://crustjs.com/docs</loc></url>
		<url><loc>https://crustjs.com/docs/old</loc></url>
		<url><loc>https://crustjs.com/docs/removed</loc></url>
		<url><loc>https://other.example/docs/private</loc></url>
		<url><loc>https://crustjs.com/es/docs/old</loc></url>
		<url><loc>https://crustjs.com/docs/private?key=value</loc></url>
	</urlset>`;
	vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(xml)));
	const published = new Set(await publishedPages());
	expect(published).toEqual(new Set(["/docs", "/docs/old", "/docs/removed"]));
	const send = vi.fn<typeof fetch>().mockResolvedValue(new Response());
	vi.stubGlobal("fetch", send);
	const sites = [new Set(["/docs", "/docs/new"]), published];
	const post = (action: unknown) => receive({ locale: "en", action }, "test", true, {}, sites);
	for (const page of ["/docs/old", "/docs/removed", "/docs/new"]) {
		expect((await post({ ...codeCopy.action, page })).status).toBe(204);
	}
	expect((await post({ ...selection, result_count: 3, selected_page: "/docs/old" })).status).toBe(
		204,
	);
	expect((await post({ ...selection, result_count: 3, selected_page: "/docs/new" })).status).toBe(
		400,
	);
	expect((await post({ ...selection, result_count: 4 })).status).toBe(400);
	expect((await post({ ...codeCopy.action, page: "/docs/private" })).status).toBe(400);
	expect(send).toHaveBeenCalledTimes(4);
});

it("stops deployment instead of silently dropping the published allowlist", async () => {
	vi.stubGlobal(
		"fetch",
		vi
			.fn()
			.mockResolvedValueOnce(new Response(null, { status: 503 }))
			.mockResolvedValueOnce(new Response("<urlset/>"))
			.mockResolvedValueOnce(
				new Response(`<urlset><url><loc>https://crustjs.com/docs</loc></url>
					<url><loc>https://crustjs.com/docs/modules/au`),
			),
	);
	await expect(publishedPages()).rejects.toThrow("503");
	await expect(publishedPages()).rejects.toThrow("Missing published docs");
	await expect(publishedPages()).rejects.toThrow(/unclosed xml tag/i);
});

it.each(["package", "binary"] as const)(
	"accepts the CLI's actual %s preview after a cache fallback",
	async (artifact) => {
		const cli = defineCommand("crust")
			.extend(usageTelemetry("0.15.1"))
			.add(
				defineCommand("build").action(({ signal }) => {
					const observation = measureCommand(signal);
					observation.mode = {
						runtime: "node",
						source: "from package.json",
						artifact,
						targets: artifact === "binary" ? ["linux-x64", "win-x64"] : undefined,
						entryCount: 1,
						typecheck: true,
						validate: true,
						bytecode: false,
						aot: false,
						codeCache: artifact === "package",
					};
					observation.cachedTargets = 1;
					observation.times = { typecheck: 1.4, validation: 2.5, compile: 3.6 };
					observation.outputBytes = 45;
				}),
			);
		const { stderr } = await captureExecute(cli, ["build"], {
			isTTY: true,
			env: { CI: "1", CRUST_TELEMETRY: "1", CRUST_TELEMETRY_DEBUG: "1" },
		});
		expect(stderr).toContain(
			artifact === "binary" ? '"code_cache_applied":"some"' : '"code_cache_applied":"none"',
		);
		const send = vi.fn<typeof fetch>().mockResolvedValue(new Response());
		vi.stubGlobal("fetch", send);
		expect(JSON.parse(stderr)).toMatchObject({
			typecheck_duration_ms: 1,
			validation_duration_ms: 3,
			compile_duration_ms: 4,
			output_size_bytes: 45,
		});
		expect((await receive(stderr)).status).toBe(204);
		expect(send).toHaveBeenCalledOnce();
	},
);

it("fits the largest build target set, publish metadata and single search outcomes", async () => {
	const send = vi.fn<typeof fetch>().mockResolvedValue(new Response());
	vi.stubGlobal("fetch", send);
	const full = {
		...command,
		...mode,
		version: "9999.9999.9999",
		host_runtime_version: "9999.9999.9999",
		duration_ms: Number.MAX_SAFE_INTEGER,
		typecheck_duration_ms: Number.MAX_SAFE_INTEGER,
		validation_duration_ms: Number.MAX_SAFE_INTEGER,
		compile_duration_ms: Number.MAX_SAFE_INTEGER,
		output_size_bytes: Number.MAX_SAFE_INTEGER,
		entry_count: Number.MAX_SAFE_INTEGER,
		runtime: "bun",
		targets: BUN_TARGET_NAMES,
		bytecode: true,
		bytecode_applied: "all",
		code_cache_applied: undefined,
	};
	for (const data of [
		full,
		{ ...command, command: "publish", dry_run: true, runtime: "node", artifact: "package" },
		{ ...command, ...mode, ...bunPackage, code_cache: true, code_cache_applied: "all" },
		{ locale: "en", action: selection },
		{ locale: "es", action: { event: "search_completed", result_count: 0, selected: false } },
		{ locale: "ja", action: { event: "ai_open", service: "claude", page: "/docs" } },
		{ locale: "en", action: { event: "markdown_copy_click", page: "/docs" } },
		{ locale: "es", action: { event: "agent_prompt_copy", page: "/" } },
	]) {
		expect((await receive(data)).status).toBe(204);
	}
	expect(send).toHaveBeenCalledTimes(8);
});

it("accepts known failure stages but not diagnostic messages", async () => {
	const send = vi.fn<typeof fetch>().mockResolvedValue(new Response());
	vi.stubGlobal("fetch", send);
	const failure = { ...command, outcome: "failed", failure_stage: "plan" };
	const stages = {
		command: "build",
		plan: "build",
		toolchain: "build",
		typecheck: "build",
		validation: "build",
		compile: "build",
		stage: "build",
		combine: "combine",
		publish: "publish",
		registry: "publish",
	} satisfies Record<NonNullable<BuildMeasurements["stage"]>, string>;
	for (const [stage, name] of Object.entries(stages)) {
		const result = await receive({ ...failure, command: name, failure_stage: stage });
		expect(result.status).toBe(204);
	}
	for (const data of [
		{ ...command, outcome: "failed" },
		{ ...failure, failure_category: "configuration" },
		{ ...failure, command: "combine", failure_stage: "registry" },
		{ ...failure, failure_stage: "private name" },
		{ ...failure, outcome: "cancelled" },
		{ ...failure, message: "private exception" },
		{ ...failure, ...mode, code_cache_applied: undefined, output_size_bytes: 45 },
		{ ...command, ...mode, compile_duration_ms: -1 },
	]) {
		expect((await receive(data)).status).toBe(400);
	}
	expect(send).toHaveBeenCalledTimes(Object.keys(stages).length);
});

it("drops unknown fields, private paths, oversized bodies and disabled or throttled events", async () => {
	const send = vi.fn<typeof fetch>().mockResolvedValue(new Response());
	vi.stubGlobal("fetch", send);
	for (const data of [
		{ ...command, argv: ["secret"] },
		{ ...command, host_runtime_version: "24.0.0-private" },
		{ ...command, ...mode, targets: ["custom"] },
		{ ...command, ...mode, targets: ["bun-linux-x64"] },
		{ ...command, ...mode, targets: ["linux-x64", "linux-x64"] },
		{ ...command, ...mode, targets: [], artifact: "package" },
		{ ...command, ...mode, entry_count: 0 },
		{
			...command,
			...mode,
			outcome: "failed",
			failure_stage: "compile",
			code_cache_applied: "all",
		},
		{ ...command, ...mode, bytecode: true },
		{ ...command, ...mode, ...bunPackage, code_cache_applied: "all" },
		{ ...command, ...mode, ...bunPackage, bytecode: true, code_cache: true },
		{ ...command, ...mode, dry_run: true },
		{ locale: "en", action: { ...selection, selected_position: 2 } },
		{ locale: "en", action: { ...selection, selected: false } },
		{ locale: "en", action: { ...selection, selected_page: "/docs?q=test" } },
		{ locale: "en", action: { event: "ai_open", service: "unknown", page: "/docs" } },
		{ locale: "en", action: { event: "agent_prompt_copy", page: "/", prompt: "private" } },
		{ locale: "en", action: { event: "agent_prompt_copy", page: "/docs" } },
		{ ...command, os: "linux-x64" },
		{ ...command, duration: "1-5s" },
		{ ...command, duration_ms: "123" },
		{ ...command, duration_ms: -1 },
		{ ...command, duration_ms: 0.5 },
		{ ...command, artifact: "binary" },
		{ ...command, runtime: "node" },
		{ ...command, runtime: "bun", artifact: "private-path" },
		{ ...command, command: "publish", runtime: "bun", artifact: "package" },
		{ locale: "en", action: { event: "install_copy", manager: "bun", placement: "private" } },
		{
			locale: "en",
			action: { event: "outbound_click", page: "/", destination: "npm", placement: "star_invite" },
		},
		{ ...command, version: "0.1.2-private" },
		{ ...command, command: "telemetry" },
		{ locale: "en", action: { event: "docs_feedback", page: "/docs", helpful: true } },
		{ locale: "en", action: { event: "feedback_reason", page: "/docs", reason: "unclear" } },
		{ ...codeCopy, action: { ...codeCopy.action, page: "/docs?token=secret" } },
		{
			...codeCopy,
			action: { event: "search_completed", result_count: 0, selected: false, query: "secret" },
		},
		JSON.stringify(codeCopy) + " ".repeat(1024),
	]) {
		expect((await receive(data)).status).toBe(400);
	}
	expect((await receive(command, "")).status).toBe(204);
	expect((await receive(codeCopy, "test", false)).status).toBe(429);
	expect(send).not.toHaveBeenCalled();
});

it.each(["Sec-GPC", "DNT"])(
	"honors %s before rate limiting even without a browser property",
	async (header) => {
		const send = vi.fn();
		vi.stubGlobal("fetch", send);
		expect((await receive(codeCopy, "test", false, { [header]: "1" })).status).toBe(204);
		expect((await receive(codeCopy, "test", false, { [header]: "0" })).status).toBe(429);
		expect(send).not.toHaveBeenCalled();
	},
);

it("groups verified faults across releases with unrelated IDs and no caller-supplied text", async () => {
	const send = vi.fn<typeof fetch>().mockResolvedValue(new Response());
	vi.stubGlobal("fetch", send);
	const exception = { code: "plan_build", type: "TypeError", line: 12, column: 4 };
	const failure = {
		...command,
		outcome: "failed",
		failure_stage: "plan",
		exception,
	};
	for (const data of [
		{ ...failure, exception: { ...exception, stack: "/private" } },
		{ ...failure, exception: { ...exception, code: "secret" } },
		{ ...failure, exception: { ...exception, type: "InputError" } },
		{ ...command, exception },
		{ ...failure, command: "publish", failure_stage: "publish" },
	]) {
		expect((await receive(data)).status).toBe(400);
	}
	await receive(failure);
	await receive({
		...failure,
		version: "0.15.2",
		exception: { ...exception, line: 18, column: 92 },
	});
	expect(send).toHaveBeenCalledTimes(4);
	const events = send.mock.calls.map(forwardedEvent);
	expect(new Set(events.map((e) => e.distinct_id)).size).toBe(4);
	expect(events.map((e) => e.event)).toEqual([
		"command_finished",
		"$exception",
		"command_finished",
		"$exception",
	]);
	expect(events[0]?.properties).not.toHaveProperty("exception");
	expect(events[1]?.properties).toEqual({
		$process_person_profile: false,
		$geoip_disable: true,
		release: "0.15.1",
		command: "build",
		failure_stage: "plan",
		ci: false,
		host_runtime: "node",
		host_runtime_version: "26.15.1",
		os: "darwin",
		arch: "arm64",
		error_code: "plan_build",
		$issue_name: "crust plan_build: TypeError",
		$issue_description: "First reported by crust 0.15.1 during build (plan).",
		$exception_fingerprint: "crust:cli:plan_build:TypeError",
		$exception_list: [
			{
				type: "TypeError",
				value: "plan_build",
				mechanism: { synthetic: false },
				stacktrace: {
					type: "raw",
					frames: [
						{
							platform: "custom",
							lang: "javascript",
							in_app: true,
							resolved: true,
							module: "crust",
							function: "plan_build",
							lineno: 12,
							colno: 4,
						},
					],
				},
			},
		],
	});
	expect(events[1]?.properties.$exception_fingerprint).toBe(
		events[3]?.properties.$exception_fingerprint,
	);
});

it("accepts helper faults only for commands that can run them", async () => {
	const send = vi.fn<typeof fetch>().mockResolvedValue(new Response());
	vi.stubGlobal("fetch", send);
	const failure = {
		...command,
		outcome: "failed",
		failure_stage: "toolchain",
		exception: { code: "bun_runner", type: "ReferenceError", line: 3, column: 7 },
	};
	expect((await receive(failure)).status).toBe(204);
	const combine = { ...failure, command: "combine", failure_stage: "combine" };
	expect((await receive(combine)).status).toBe(400);
	for (const code of ["config", "publish_project"]) {
		const report = { ...combine, exception: { ...failure.exception, code } };
		expect((await receive(report)).status).toBe(204);
	}
	expect(send.mock.calls.map(forwardedEvent)).toMatchObject([
		{ event: "command_finished", properties: { command: "build" } },
		{
			event: "$exception",
			properties: { $exception_fingerprint: "crust:cli:bun_runner:ReferenceError" },
		},
		{ event: "command_finished", properties: { command: "combine" } },
		{
			event: "$exception",
			properties: { $exception_fingerprint: "crust:cli:config:ReferenceError" },
		},
		{ event: "command_finished", properties: { command: "combine" } },
		{
			event: "$exception",
			properties: { $exception_fingerprint: "crust:cli:publish_project:ReferenceError" },
		},
	]);
});

it("keeps adoption counts unlinked and rejects identifying fields", async () => {
	const send = vi.fn<typeof fetch>().mockResolvedValue(new Response());
	vi.stubGlobal("fetch", send);
	const active = { event: "monthly_active_installation" };
	const versioned = { ...active, version: "0.16.0" };
	const created = { event: "project_created", version: "0.15.1", ci: true };
	for (const invalid of [
		{ ...active, month: "2026-01" },
		{ ...versioned, id: "private" },
		{ ...versioned, tool: "crust" },
		{ ...versioned, version: "0.16.0-private" },
		{ ...created, name: "private" },
		{ ...created, ci: undefined },
		{ ...command, ci: "GitHub" },
	]) {
		expect((await receive(invalid)).status).toBe(400);
	}
	expect((await receive(active)).status).toBe(204);
	expect((await receive(versioned)).status).toBe(204);
	expect((await receive(created)).status).toBe(204);
	expect(send).toHaveBeenCalledTimes(3);
	const events = send.mock.calls.map(forwardedEvent);
	const privacy = { $geoip_disable: true, $process_person_profile: false };
	expect(events[0]?.properties).toEqual(privacy);
	expect(events[1]?.properties).toEqual({ ...privacy, version: "0.16.0" });
	expect(events[2]?.properties).toEqual({ ...privacy, version: "0.15.1", ci: true });
	expect(new Set(events.map((event) => event.distinct_id)).size).toBe(3);
});
