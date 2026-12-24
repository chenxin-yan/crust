import { expect, it, vi } from "vite-plus/test";

import { createLogger } from "../src/logger.ts";
import type { LogEvent } from "../src/logger.ts";

it("checks the inherited threshold before inspecting any fields", () => {
	const sink = vi.fn();
	const read = vi.fn(() => []);
	const fields = new Proxy({}, { ownKeys: read });
	const log = createLogger({ sink, fields });
	log.child(fields).debug("filtered", fields);
	createLogger({ sink, level: "silent" }).error("filtered", fields);
	expect(read).not.toHaveBeenCalled();
	expect(sink).not.toHaveBeenCalled();
});

it.each([
	{ level: "debug", expected: ["debug", "info", "warn", "error"] },
	{ level: "info", expected: ["info", "warn", "error"] },
	{ level: "warn", expected: ["warn", "error"] },
	{ level: "error", expected: ["error"] },
	{ level: "silent", expected: [] },
] as const)("filters at $level", ({ level, expected }) => {
	const events: Array<LogEvent> = [];
	const log = createLogger({ sink: (event) => events.push(event), level });
	for (const method of ["debug", "info", "warn", "error"] as const) {
		log[method]("event");
	}
	expect(events).toEqual(
		expected.map((severity) => ({ level: severity, message: "event", fields: {} })),
	);
});

it("shallow-merges child and event fields without changing parent, siblings or original values", () => {
	const events: Array<LogEvent> = [];
	const parent = createLogger({
		sink: (event) => events.push(event),
		fields: { service: "api", attempt: 1 },
	});
	const child = parent.child({ attempt: 2 }).child({ path: "/users" });
	const error = new Error("offline");
	child.error("failed", { attempt: 3, error, ["__proto__"]: "data" });
	child.info("retry");
	parent.child({ service: "worker" }).info("start");
	parent.info("ready");
	expect(events[0]?.fields.error).toBe(error);
	expect(events.map((event) => event.fields)).toEqual([
		{ service: "api", attempt: 3, path: "/users", error, ["__proto__"]: "data" },
		{ service: "api", attempt: 2, path: "/users" },
		{ service: "worker", attempt: 1 },
		{ service: "api", attempt: 1 },
	]);
});
