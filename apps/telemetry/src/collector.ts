import { BUN_TARGET_NAMES, NODE_TARGET_NAMES } from "@crustjs/cli/metadata";
import { z } from "zod";

import gt from "../../docs/gt.config.json" with { type: "json" };

const stagedProjectSites = ["manifest", "validate_manifest", "publish_project"] as const;
const faultSites = {
	build: [
		"plan_build",
		"build",
		"distribute",
		"config",
		"plan_release",
		"entries",
		"stage",
		"bun_runner",
		"bun_compiler",
		"node_compiler",
		"snapshot",
		"binary",
		"bundle",
	],
	combine: ["combine", "config", "plan_release", "entries", "stage", ...stagedProjectSites],
	publish: ["publish", "config", ...stagedProjectSites],
} as const;
const cliFault = z.strictObject({
	code: z.enum([...faultSites.build, ...faultSites.combine, ...faultSites.publish]),
	type: z.enum(["ReferenceError", "TypeError", "RangeError"]),
	line: z.int().positive().max(10_000_000),
	column: z.int().positive().max(10_000_000),
});
const version = z.string().regex(/^\d{1,4}\.\d{1,4}\.\d{1,4}$/);
const locale = z.enum([gt.defaultLocale, ...gt.locales]);
const page = z.string().max(150);
const docs = z.union([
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
	ci: z.boolean(),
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
		if (v.code_cache !== undefined && (v.bytecode || v.artifact !== "package")) {
			return false;
		}
		if (v.bytecode_applied && (!v.bytecode || v.outcome !== "completed")) {
			return false;
		}
		if (
			v.code_cache_applied &&
			(v.outcome !== "completed" ||
				(v.artifact === "package" ? !v.code_cache : v.runtime !== "node"))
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

const commandFinished = z
	.union([command, publish, publish.extend({ runtime, artifact }), build])
	.refine((event) => {
		if (event.outcome !== "failed") {
			return !event.exception && !event.failure_stage;
		}
		if (event.exception) {
			const { code } = event.exception;
			if (!faultSites[event.command].some((site) => site === code)) {
				return false;
			}
		}
		const stage = event.failure_stage;
		if (!stage) {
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
	});

const payload = z.union([
	z.strictObject({ locale, action: docs }),
	z.strictObject({ event: z.literal("project_created"), version, ci: z.boolean() }),
	z.strictObject({ event: z.literal("monthly_active_installation") }),
	commandFinished,
]);

// Bound the actual input, including requests with no Content-Length.
async function readEvent(request: Request) {
	const reader: ReadableStreamDefaultReader<Uint8Array> | undefined = request.body?.getReader();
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

type TelemetryBindings = {
	token: string | undefined;
	allow: (key: string) => Promise<boolean>;
	waitUntil: (task: Promise<unknown>) => void;
};

export async function collect(
	request: Request,
	{ token, allow, waitUntil }: TelemetryBindings,
	catalogs: ReadonlyArray<ReadonlySet<string>>,
) {
	if (new URL(request.url).pathname !== "/api/telemetry") {
		return new Response(null, { status: 404 });
	}
	if (request.method !== "POST") {
		return new Response(null, { status: 405, headers: { Allow: "POST" } });
	}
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

	const send = sender(token, waitUntil);
	if ("action" in data) {
		const { action } = data;
		// One site version must account for the whole action, including the result count.
		const valid = catalogs.some((pages) => {
			if (action.event === "search_completed") {
				return (
					action.result_count <= pages.size && (!action.selected || pages.has(action.selected_page))
				);
			}
			return !("page" in action) || action.page === "/" || pages.has(action.page);
		});
		if (!valid) {
			return new Response(null, { status: 400 });
		}
		const { event, ...properties } = action;
		send(event, { ...properties, locale: data.locale });
	} else if (data.event === "command_finished") {
		const { event, exception, ...properties } = data;
		send(event, properties);
		if (exception) {
			send("$exception", exceptionProperties(exception, data));
		}
	} else {
		const { event, ...properties } = data;
		send(event, properties);
	}
	return new Response(null, { status: 204 });
}

function sender(token: string, waitUntil: TelemetryBindings["waitUntil"]) {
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
	fault: z.infer<typeof cliFault>,
	report: z.infer<typeof commandFinished>,
) {
	const { code, type } = fault;
	const frame = {
		platform: "custom",
		lang: "javascript",
		in_app: true,
		resolved: true,
		module: "crust",
		function: code,
		lineno: fault.line,
		colno: fault.column,
	};
	return {
		release: report.version,
		command: report.command,
		failure_stage: report.failure_stage,
		ci: report.ci,
		host_runtime: report.host_runtime,
		host_runtime_version: report.host_runtime_version,
		os: report.os,
		arch: report.arch,
		error_code: code,
		$issue_name: `crust ${code}: ${type}`,
		$issue_description: `First reported by crust ${report.version} during ${report.command} (${report.failure_stage}).`,
		$exception_fingerprint: `crust:cli:${code}:${type}`,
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
