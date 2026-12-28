import { BUN_TARGET_NAMES, NODE_TARGET_NAMES } from "@crustjs/cli/metadata";
import { z } from "zod";

import type { telemetryBindings } from "@/worker/bindings.server";

import { failureCategories } from "../../../../packages/crust/src/measurements.ts";
import { docsSites, identifyFault, workerHandlers } from "./faults";
import { i18n } from "./locales";

const nativeType = z.enum(["ReferenceError", "TypeError", "RangeError"]);
const position = {
	line: z.int().positive().max(10_000_000),
	column: z.int().positive().max(10_000_000),
};
const cliFault = z.strictObject({
	code: z.enum(["plan_build", "build", "distribute", "publish", "combine"]),
	type: nativeType,
	...position,
});
const docsFault = z.union([
	z.strictObject({ code: z.literal("docs_missing_page"), type: z.literal("Error") }),
	z.strictObject({
		code: z.enum(docsSites).refine((code) => !workerHandlers[code]),
		type: nativeType,
		...position,
	}),
]);
const version = z.string().regex(/^\d{1,4}\.\d{1,4}\.\d{1,4}$/);
const locale = z.enum(i18n.languages);
const page = z.string().max(150);
const docs = z.union([
	z.strictObject({
		event: z.literal("docs_fault"),
		release: z
			.string()
			.regex(/^[0-9a-f]{40}$/)
			.refine((value) => value === CRUST_DOCS_RELEASE),
		surface: z.literal("browser"),
		exception: docsFault,
	}),
	z.strictObject({
		event: z.literal("install_copy"),
		manager: z.enum(["npm", "pnpm", "yarn", "bun"]),
		placement: z.enum(["hero", "tabs"]),
	}),
	z.strictObject({ event: z.literal("quick_start_click"), page }),
	z
		.strictObject({
			event: z.literal("outbound_click"),
			page,
			destination: z.enum(["github", "discord", "npm"]),
			placement: z.literal("star_invite").optional(),
		})
		.refine(
			({ placement, page: path, destination }) =>
				!placement || (path === "/" && destination === "github"),
		),
	z.strictObject({ event: z.literal("code_copy"), page }),
	z.strictObject({ event: z.literal("docs_feedback"), page, helpful: z.boolean() }),
	z.strictObject({
		event: z.literal("feedback_reason"),
		page,
		reason: z.enum(["unclear", "missing", "incorrect", "outdated"]),
	}),
	z.strictObject({ event: z.literal("markdown_copy_click"), page }),
	z.strictObject({
		event: z.literal("ai_open"),
		page,
		service: z.enum(["chatgpt", "claude", "cursor", "scira"]),
	}),
	z.strictObject({
		event: z.literal("search_completed"),
		selected: z.literal(false),
		result_count: z.int().nonnegative(),
	}),
	z
		.strictObject({
			event: z.literal("search_completed"),
			result_count: z.int().positive(),
			selected: z.literal(true),
			selected_page: page,
			selected_position: z.int().positive(),
		})
		.refine((s) => s.selected_position <= s.result_count),
]);
export type DocsEvent = z.infer<typeof docs>;

const runtime = z.enum(["bun", "node"]);
const artifact = z.enum(["package", "binary"]);
const coverage = z.enum(["none", "some", "all"]);
const command = z.strictObject({
	event: z.literal("command_finished"),
	command: z.enum(["build", "combine", "publish"]),
	version,
	arch: z.enum(["x64", "arm64", "arm", "ia32", "riscv64", "other"]),
	host_runtime: runtime,
	host_runtime_version: version.optional(),
	outcome: z.enum(["completed", "failed", "cancelled"]),
	duration_ms: z.int().nonnegative(),
	exception: cliFault.optional(),
	failure_stage: z
		.enum([
			"command",
			"plan",
			"toolchain",
			"typecheck",
			"validation",
			"compile",
			"stage",
			"combine",
			"publish",
			"registry",
		])
		.optional(),
	failure_category: z.enum(failureCategories).optional(),
	os: z.enum(["darwin", "linux", "win32", "other"]),
});

const publish = command.extend({ command: z.literal("publish"), dry_run: z.boolean() });
const build = command
	.extend({
		command: z.literal("build"),
		runtime,
		artifact,
		runtime_source: z.enum(["explicit", "inferred", "default"]),
		entry_count: z.int().positive(),
		typecheck_duration_ms: z.int().nonnegative().optional(),
		validation_duration_ms: z.int().nonnegative().optional(),
		compile_duration_ms: z.int().nonnegative().optional(),
		output_size_bytes: z.int().nonnegative().optional(),
		typecheck: z.boolean(),
		validate: z.boolean(),
		bytecode: z.boolean(),
		aot: z.boolean(),
		code_cache: z.boolean().optional(),
		bytecode_applied: coverage.optional(),
		code_cache_applied: coverage.optional(),
		targets: z
			.array(z.enum([...BUN_TARGET_NAMES, ...NODE_TARGET_NAMES]))
			.nonempty()
			.optional(),
	})
	.refine((v) => {
		if (v.output_size_bytes !== undefined && v.outcome !== "completed") {
			return false;
		}
		if (
			(!v.typecheck && v.typecheck_duration_ms !== undefined) ||
			(!v.validate && v.validation_duration_ms !== undefined)
		) {
			return false;
		}
		if (v.aot && (v.bytecode || v.runtime !== "bun" || v.artifact !== "binary")) {
			return false;
		}
		if (v.bytecode && v.runtime !== "bun") {
			return false;
		}
		if (v.code_cache !== undefined && (v.runtime !== "node" || v.artifact !== "package")) {
			return false;
		}
		if (v.bytecode_applied && (!v.bytecode || v.outcome !== "completed")) {
			return false;
		}
		if (
			v.code_cache_applied &&
			(v.outcome !== "completed" ||
				v.runtime !== "node" ||
				(v.artifact === "package" && !v.code_cache))
		) {
			return false;
		}
		if (v.artifact === "package") {
			return !v.targets;
		}
		const names: ReadonlyArray<string> = v.runtime === "bun" ? BUN_TARGET_NAMES : NODE_TARGET_NAMES;
		return (
			v.targets &&
			new Set(v.targets).size === v.targets.length &&
			v.targets.every((t) => names.includes(t))
		);
	});
const payload = z
	.union([
		z.strictObject({ locale, action: docs }),
		command,
		publish,
		publish.extend({ runtime, artifact }),
		build,
	])
	.refine((event) => {
		if ("action" in event) {
			return true;
		}
		if (event.outcome === "failed") {
			if (event.exception) {
				const { code } = event.exception;
				if (event.command !== (code === "combine" || code === "publish" ? code : "build")) {
					return false;
				}
			}
			const stage = event.failure_stage;
			if (!stage || failureCategories[stage] !== event.failure_category) {
				return false;
			}
			if (stage === "command") {
				return true;
			}
			if (stage === "combine") {
				return event.command === "combine";
			}
			if (stage === "publish" || stage === "registry") {
				return event.command === "publish";
			}
			return event.command === "build";
		}
		return !event.exception && !event.failure_stage && !event.failure_category;
	});

// Bound the actual input, including requests with no Content-Length.
async function readEvent(request: Request) {
	const reader = request.body?.getReader();
	if (!reader) {
		return null;
	}
	const bytes = new Uint8Array(1024);
	let size = 0;
	for (;;) {
		const chunk = await reader.read();
		if (chunk.done) {
			const json = new TextDecoder().decode(bytes.subarray(0, size));
			return payload.safeParse(JSON.parse(json)).data;
		}
		if (chunk.value.length > bytes.length - size) {
			await reader.cancel();
			return null;
		}
		bytes.set(chunk.value, size);
		size += chunk.value.length;
	}
}

type TelemetryBindings = ReturnType<typeof telemetryBindings>;

export async function collect(
	request: Request,
	{ token, allow, waitUntil }: TelemetryBindings,
	pages: ReadonlySet<string>,
) {
	if (!token || request.headers.get("Sec-GPC") === "1" || request.headers.get("DNT") === "1") {
		return new Response(null, { status: 204 });
	}

	if (
		request.headers.has("content-encoding") ||
		request.headers.get("content-type") !== "application/json"
	) {
		return new Response(null, { status: 400 });
	}

	if (!(await allow(request.headers.get("cf-connecting-ip") ?? "unknown"))) {
		return new Response(null, { status: 429 });
	}

	const data = await readEvent(request).catch(() => null);
	if (!data) {
		return new Response(null, { status: 400 });
	}
	if ("action" in data) {
		const { action } = data;
		if ("page" in action && action.page !== "/" && !pages.has(action.page)) {
			return new Response(null, { status: 400 });
		}
		if (
			action.event === "search_completed" &&
			(action.result_count > pages.size || (action.selected && !pages.has(action.selected_page)))
		) {
			return new Response(null, { status: 400 });
		}
	}

	const send = sender(token, waitUntil);
	if ("action" in data) {
		const { action, locale: language } = data;
		if (action.event === "docs_fault") {
			send("$exception", exceptionProperties(action.exception, action.surface, action.release));
		} else {
			const { event, ...properties } = action;
			send(event, { ...properties, locale: language });
		}
	} else {
		const { event, exception, ...properties } = data;
		send(event, properties);
		if (exception) {
			send("$exception", {
				...exceptionProperties(exception, "cli", data.version),
				command: data.command,
				failure_stage: data.failure_stage,
				os: data.os,
				arch: data.arch,
				host_runtime: data.host_runtime,
				host_runtime_version: data.host_runtime_version,
			});
		}
	}
	return new Response(null, { status: 204 });
}

// The server never calls its own collection route. Apply the same header
// opt-outs and per-client limit before forwarding any internal fault.
export async function reportServerFault(
	request: Request,
	error: unknown,
	env: typeof bindings,
	waitUntil: (task: Promise<unknown>) => void,
) {
	const url = new URL(request.url);
	const token = env.POSTHOG_PROJECT_TOKEN;
	if (
		!token ||
		url.origin !== "https://crustjs.com" ||
		url.pathname === "/api/telemetry" ||
		request.headers.get("Sec-GPC") === "1" ||
		request.headers.get("DNT") === "1"
	) {
		return;
	}
	const release = CRUST_DOCS_RELEASE;
	const exception = await identifyFault(error);
	if (
		release &&
		exception &&
		(await env.TELEMETRY_LIMIT.limit({ key: request.headers.get("cf-connecting-ip") ?? "unknown" }))
			.success
	) {
		sender(token, waitUntil)("$exception", exceptionProperties(exception, "server", release));
	}
}

function sender(token: string, waitUntil: (task: Promise<unknown>) => void) {
	return (event: string, properties: object) => {
		waitUntil(
			fetch("https://us.i.posthog.com/i/v0/e/", {
				method: "POST",
				// This Worker compatibility date does not support redirect: "error".
				redirect: "manual",
				headers: { "content-type": "application/json" },
				body: JSON.stringify({
					api_key: token,
					distinct_id: crypto.randomUUID(),
					event,
					properties: { ...properties, $process_person_profile: false, $geoip_disable: true },
				}),
			}).catch(() => undefined),
		);
	};
}

// Build the entire error event here. The client cannot supply stack strings,
// fingerprints, arbitrary labels, request headers or identifying properties.
function exceptionProperties(
	fault: z.infer<typeof cliFault> | z.infer<typeof docsFault>,
	surface: "cli" | "browser" | "server",
	release: string,
) {
	const { code, type } = fault;
	const frame = {
		platform: "custom",
		lang: "javascript",
		in_app: true,
		resolved: true,
		module: surface === "cli" ? "crust" : "docs",
		function: code,
		...("line" in fault ? { lineno: fault.line, colno: fault.column } : null),
	};
	return {
		surface,
		release,
		error_code: code,
		$exception_fingerprint: `crust:${surface}:${code}:${type}`,
		$exception_list: [
			{
				type,
				value: code,
				mechanism: { synthetic: false },
				stacktrace: { type: "raw", frames: [frame] },
			},
		],
	};
}
