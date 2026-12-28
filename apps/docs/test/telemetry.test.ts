import { BUN_TARGET_NAMES } from "@crustjs/cli/metadata";
import { defineCommand } from "crustjs";
import { captureExecute } from "crustjs/testing";
import { afterEach, expect, it, vi } from "vite-plus/test";
import { z } from "zod";

import { failureCategories } from "../../../packages/crust/src/measurements.ts";
import { measureCommand, usageTelemetry } from "../../../packages/crust/src/telemetry.ts";
import { listenForFaults, reportBrowserFault, track } from "../src/lib/analytics";
import { collect, reportServerFault } from "../src/lib/collector";
import { identifyFault, missingPage, ownSite } from "../src/lib/faults";

const origin = "https://crustjs.com";
const pages = new Set(["/docs"]);
const feedback = { locale: "ja", action: { event: "docs_feedback", helpful: true, page: "/docs" } };
const command = {
	event: "command_finished",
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
const waitUntil = vi.fn();

function receive(
	data: unknown,
	token = "test",
	success = true,
	headers: Record<string, string> = {},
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

afterEach(() => vi.unstubAllGlobals());

it("sends one new, unlinked US event per accepted request without browser metadata", async () => {
	const send = vi.fn<typeof fetch>().mockResolvedValue(new Response());
	vi.stubGlobal("fetch", send);
	await receive(feedback);
	await receive({ ...command, ...mode });
	expect(waitUntil).toHaveBeenCalledWith(expect.any(Promise));
	const events = send.mock.calls.map(([url, init]) => {
		expect(url).toBe("https://us.i.posthog.com/i/v0/e/");
		expect(init?.redirect).toBe("manual");
		expect(init?.headers).toEqual({ "content-type": "application/json" });
		return z.looseObject({ distinct_id: z.uuid() }).parse(JSON.parse(z.string().parse(init?.body)));
	});
	const privacy = { $process_person_profile: false, $geoip_disable: true };
	expect(events).toEqual([
		{
			api_key: "test",
			distinct_id: expect.any(String),
			event: "docs_feedback",
			properties: { ...privacy, helpful: true, locale: "ja", page: "/docs" },
		},
		{
			api_key: "test",
			distinct_id: expect.any(String),
			event: "command_finished",
			properties: {
				...privacy,
				version: "0.15.1",
				command: "build",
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
	expect(events[0].distinct_id).not.toBe(events[1].distinct_id);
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
			env: { CRUST_TELEMETRY: "1", CRUST_TELEMETRY_DEBUG: "1" },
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
		{ locale: "en", action: selection },
		{ locale: "es", action: { event: "search_completed", result_count: 0, selected: false } },
		{ locale: "ja", action: { event: "ai_open", service: "claude", page: "/docs" } },
		{ locale: "en", action: { event: "markdown_copy_click", page: "/docs" } },
	]) {
		expect((await receive(data)).status).toBe(204);
	}
	expect(send).toHaveBeenCalledTimes(6);
});

it("accepts failure classes and predefined feedback, never diagnostics or free text", async () => {
	const send = vi.fn<typeof fetch>().mockResolvedValue(new Response());
	vi.stubGlobal("fetch", send);
	const failure = {
		...command,
		outcome: "failed",
		failure_stage: "plan",
		failure_category: "configuration",
	};
	const action = { event: "feedback_reason", page: "/docs", reason: "unclear" };
	for (const [stage, category] of Object.entries(failureCategories)) {
		const name =
			stage === "publish" || stage === "registry"
				? "publish"
				: stage === "combine"
					? "combine"
					: "build";
		expect(
			(
				await receive({
					...failure,
					command: name,
					failure_stage: stage,
					failure_category: category,
				})
			).status,
		).toBe(204);
	}
	expect((await receive({ locale: "en", action })).status).toBe(204);
	for (const data of [
		{ ...failure, failure_category: "private exception" },
		{ ...failure, failure_category: "registry" },
		{ ...failure, command: "combine", failure_stage: "registry", failure_category: "registry" },
		{ ...failure, failure_stage: "private name" },
		{ ...failure, outcome: "cancelled" },
		{ ...failure, message: "private exception" },
		{ ...failure, ...mode, code_cache_applied: undefined, output_size_bytes: 45 },
		{ ...command, ...mode, compile_duration_ms: -1 },
		{ locale: "en", action: { ...action, reason: "my notes" } },
	]) {
		expect((await receive(data)).status).toBe(400);
	}
	expect(send).toHaveBeenCalledTimes(Object.keys(failureCategories).length + 1);
});

it("drops unknown fields, private paths, oversized bodies and disabled or throttled events", async () => {
	const send = vi.fn();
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
			failure_category: "compiler",
			code_cache_applied: "all",
		},
		{ ...command, ...mode, bytecode: true },
		{ ...command, ...mode, dry_run: true },
		{ locale: "en", action: { ...selection, selected_position: 2 } },
		{ locale: "en", action: { ...selection, selected: false } },
		{ locale: "en", action: { ...selection, selected_page: "/docs?q=test" } },
		{ locale: "en", action: { event: "ai_open", service: "unknown", page: "/docs" } },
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
		{ ...feedback, action: { ...feedback.action, page: "/docs?token=secret" } },
		{
			...feedback,
			action: { event: "search_completed", result_count: 0, selected: false, query: "secret" },
		},
		JSON.stringify(feedback) + " ".repeat(1024),
	]) {
		expect((await receive(data)).status).toBe(400);
	}
	expect((await receive(command, "")).status).toBe(204);
	expect((await receive(feedback, "test", false)).status).toBe(429);
	expect(send).not.toHaveBeenCalled();
});

it.each(["Sec-GPC", "DNT"])(
	"honors %s before rate limiting even without a browser property",
	async (header) => {
		const send = vi.fn();
		vi.stubGlobal("fetch", send);
		expect((await receive(feedback, "test", false, { [header]: "1" })).status).toBe(204);
		expect((await receive(feedback, "test", false, { [header]: "0" })).status).toBe(429);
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
		failure_category: "configuration",
		exception,
	};
	for (const data of [
		{ ...failure, exception: { ...exception, stack: "/private" } },
		{ ...failure, exception: { ...exception, code: "secret" } },
		{ ...failure, exception: { ...exception, type: "InputError" } },
		{ ...command, exception },
		{ ...failure, command: "publish", failure_stage: "publish", failure_category: "distribution" },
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
	const events = send.mock.calls.map(([, init]) =>
		z
			.object({
				distinct_id: z.uuid(),
				event: z.string(),
				properties: z.record(z.string(), z.unknown()),
			})
			.parse(JSON.parse(z.string().parse(init?.body))),
	);
	expect(new Set(events.map((e) => e.distinct_id)).size).toBe(4);
	expect(events.map((e) => e.event)).toEqual([
		"command_finished",
		"$exception",
		"command_finished",
		"$exception",
	]);
	expect(events[0]?.properties).not.toHaveProperty("exception");
	expect(events[1]?.properties).toMatchObject({
		$process_person_profile: false,
		$geoip_disable: true,
		release: "0.15.1",
		command: "build",
		failure_stage: "plan",
		$exception_list: [
			{
				type: "TypeError",
				value: "plan_build",
				stacktrace: {
					frames: [
						{ function: "plan_build", lineno: 12, colno: 4, platform: "custom", in_app: true },
					],
				},
			},
		],
	});
	expect(events[1]?.properties.$exception_fingerprint).toBeTruthy();
	expect(events[1]?.properties.$exception_fingerprint).toBe(
		events[3]?.properties.$exception_fingerprint,
	);
});

it("discards ambiguous errors, caller-only frames, and repeated reports of one failure", async () => {
	const fault = missingPage("/private?secret");
	expect(await identifyFault(fault)).toEqual({ code: "docs_missing_page", type: "Error" });
	expect(await identifyFault(fault)).toBeUndefined();
	expect(await identifyFault(new Error("private"))).toBeUndefined();
	expect(await identifyFault(new TypeError("private"))).toBeUndefined();
	expect(await identifyFault({ stack: "at unsafe" })).toBeUndefined();
});

it("checks ownership of the first browser frame before reporting its position", async () => {
	const file = origin + "/assets/page-abc.js";
	function renderExample() {
		return file;
	}
	ownSite("docs_content", file, renderExample);
	const errorAt = (top: string) => {
		const error = new TypeError("private");
		error.stack = `TypeError: private\n    at renderExample (${top})\n    at renderExample (${file}:2:3)`;
		return error;
	};
	vi.stubGlobal("window", {});
	vi.stubGlobal(
		"fetch",
		vi.fn(async () => new Response("vendor();\n" + renderExample.toString())),
	);
	expect(await identifyFault(errorAt("https://example.org/other.js:2:3"))).toBeUndefined();
	expect(await identifyFault(errorAt(file + ":1:1"))).toBeUndefined();
	expect(await identifyFault(errorAt(file + ":2:3"))).toEqual({
		code: "docs_content",
		type: "TypeError",
		line: 2,
		column: 3,
	});
});

it("skips browser and Worker fault reports when the build revision is unavailable", async () => {
	vi.stubGlobal("CRUST_DOCS_RELEASE", null);
	const send = vi.fn<typeof fetch>().mockResolvedValue(new Response());
	vi.stubGlobal("fetch", send);
	await reportServerFault(
		new Request(origin),
		missingPage("secret"),
		{
			POSTHOG_PROJECT_TOKEN: "test",
			TELEMETRY_LIMIT: { limit: async () => ({ success: true }) },
		},
		waitUntil,
	);
	vi.stubGlobal("window", {});
	vi.stubGlobal("location", new URL(origin));
	vi.stubGlobal("navigator", {});
	reportBrowserFault(missingPage("secret"));
	await Promise.resolve();
	expect(send).not.toHaveBeenCalled();
});

it("deduplicates captured and unhandled browser errors without overriding normal behavior", async () => {
	const target = new EventTarget();
	const send = vi.fn<typeof fetch>().mockRejectedValue(new Error("offline"));
	vi.stubGlobal("window", target);
	vi.stubGlobal("location", new URL(origin + "/docs?private"));
	vi.stubGlobal("navigator", {});
	vi.stubGlobal("fetch", send);
	const stop = listenForFaults();
	const error = missingPage("secret");
	reportBrowserFault(error);
	expect(
		target.dispatchEvent(Object.assign(new Event("error", { cancelable: true }), { error })),
	).toBe(true);
	const reject = () =>
		target.dispatchEvent(
			Object.assign(new Event("unhandledrejection"), { reason: missingPage("secret") }),
		);
	reject();
	await vi.waitFor(() => expect(send).toHaveBeenCalledTimes(1));
	vi.stubGlobal("navigator", { globalPrivacyControl: true });
	reject();
	stop();
	vi.stubGlobal("navigator", {});
	reject();
	await Promise.resolve();
	expect(send).toHaveBeenCalledTimes(1);
	for (const [, options] of send.mock.calls) {
		expect(options?.body).toContain("docs_fault");
		expect(options?.body).not.toMatch(/secret|private/);
	}
});

it("accepts only the current browser build and does not accept server reports from clients", async () => {
	const send = vi.fn<typeof fetch>().mockResolvedValue(new Response());
	vi.stubGlobal("fetch", send);
	const action = {
		event: "docs_fault",
		surface: "browser",
		release: CRUST_DOCS_RELEASE,
		exception: { code: "docs_content", type: "TypeError", line: 1, column: 3 },
	};
	expect(
		(await receive({ locale: "en", action: { ...action, release: "0".repeat(40) } })).status,
	).toBe(400);
	expect((await receive({ locale: "en", action: { ...action, surface: "server" } })).status).toBe(
		400,
	);
	for (const code of ["docs_loader", "docs_markdown", "docs_render_markdown"]) {
		const exception = { ...action.exception, code };
		expect((await receive({ locale: "en", action: { ...action, exception } })).status).toBe(400);
	}
	expect((await receive({ locale: "en", action })).status).toBe(204);
	expect(send).toHaveBeenCalledOnce();
	expect(send.mock.calls[0]?.[1]?.body).toContain(`"release":"${CRUST_DOCS_RELEASE}"`);
});

function renderMarkdown() {
	return new TypeError("secret");
}

function loadDocument(render?: () => TypeError) {
	return render ? render() : new TypeError("secret");
}

it("only reports Worker faults from the registered handler and module, respecting opt-outs", async () => {
	const send = vi.fn<typeof fetch>().mockResolvedValue(new Response());
	vi.stubGlobal("fetch", send);
	const env = {
		POSTHOG_PROJECT_TOKEN: "test",
		TELEMETRY_LIMIT: { limit: async () => ({ success: true }) },
	};
	const page = new Request(origin + "/docs?private");
	ownSite("docs_loader", "file:///other.js", loadDocument);
	await reportServerFault(page, loadDocument(), env, waitUntil);
	// Workers can omit import.meta.url. Use the module of the registration call.
	ownSite("docs_loader", "", loadDocument);
	await reportServerFault(page, loadDocument(renderMarkdown), env, waitUntil);
	for (const request of [
		new Request(origin + "/api/telemetry"),
		new Request(origin, { headers: { "Sec-GPC": "1" } }),
		new Request(origin, { headers: { DNT: "1" } }),
	]) {
		await reportServerFault(request, loadDocument(), env, waitUntil);
	}
	expect(send).not.toHaveBeenCalled();
	const error = loadDocument();
	await reportServerFault(page, error, env, waitUntil);
	await reportServerFault(new Request(origin + "/docs"), error, env, waitUntil);
	expect(send).toHaveBeenCalledOnce();
	const body = send.mock.calls[0]?.[1]?.body;
	expect(body).toContain('"event":"$exception"');
	expect(body).toContain('"$exception_fingerprint":"crust:server:docs_loader:TypeError"');
	expect(body).not.toMatch(/private|secret/);
});

it("omits the browser URL, cookies and search text and respects browser privacy signals", () => {
	const send = vi.fn<typeof fetch>().mockRejectedValue(new Error("offline"));
	vi.stubGlobal("fetch", send);
	vi.stubGlobal("location", new URL(origin + "/es/docs?key=secret"));
	vi.stubGlobal("navigator", {});
	const search = { event: "search_completed", result_count: 0, selected: false } as const;
	track(search);
	expect(send).toHaveBeenCalledWith(
		"/api/telemetry",
		expect.objectContaining({
			credentials: "omit",
			referrerPolicy: "no-referrer",
			body: JSON.stringify({ locale: "es", action: search }),
		}),
	);
	vi.stubGlobal("navigator", { doNotTrack: "1" });
	track(search);
	vi.stubGlobal("navigator", { globalPrivacyControl: true });
	track(search);
	vi.stubGlobal("navigator", {});
	vi.stubGlobal("location", new URL("https://preview.example/"));
	track(search);
	expect(send).toHaveBeenCalledTimes(1);
});
