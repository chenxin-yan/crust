import { spawnSync } from "node:child_process";

import { expect, it } from "vite-plus/test";

const run = (runtime: string, source: string) =>
	spawnSync(runtime, ["--input-type=module", "-e", source], {
		cwd: import.meta.dirname,
		env: { ...process.env, FORCE_COLOR: "0", NO_COLOR: undefined, TERM: "xterm" },
		encoding: "utf8",
		timeout: 10_000,
	});

it.each(["node", "bun"])("keeps stdout and exit status untouched in %s", (runtime) => {
	const child = run(
		runtime,
		`
		import { createLogger, jsonLines, text } from "@crustjs/log";
		createLogger({ sink: text() }).error("failed", { reason: new Error("offline") });
		createLogger({ sink: jsonLines() }).info("retry", { count: 2n });
	`,
	);
	expect(child.status, child.error?.message ?? child.stderr).toBe(0);
	expect(child.stdout).toBe("");
	expect(child.stderr).toBe(
		'error  failed  reason: offline\n{"level":"info","message":"retry","fields":{"count":"2"}}\n',
	);
});

it.each(["node", "bun"])(
	"keeps cancellation details without extra error properties in %s",
	(runtime) => {
		const child = run(
			runtime,
			`
		import { createLogger, jsonLines, text } from "@crustjs/log";
		const error = Object.assign(new DOMException("Cancelled", "AbortError"), { cause: "SIGINT" });
		for (const sink of [text(), jsonLines()]) createLogger({ sink }).error("stopped", { error });
	`,
		);
		expect(child.status, child.stderr).toBe(0);
		expect(child.stderr).toBe(
			'error  stopped  error: Cancelled\n{"level":"error","message":"stopped","fields":{"error":{"name":"AbortError","message":"Cancelled"}}}\n',
		);
	},
);

it("clears and redraws live progress around complete stderr events, not injected output", () => {
	const child = run(
		"node",
		`
		import { registerLiveFrame } from "@crustjs/utils/terminal";
		import { createLogger, jsonLines, text } from "@crustjs/log";
		process.getBuiltinModule("node:fs").fstatSync = () => { throw new Error("EPERM"); };
		process.getBuiltinModule("node:tty").isatty = fd => fd === 2;
		const release = registerLiveFrame({
			clear: () => process.stderr.write("<clear>"),
			redraw: () => process.stderr.write("<redraw>"),
		});
		createLogger({ sink: text() }).info("a", { x: [1] });
		createLogger({ sink: text({ output: { write: s => process.stdout.write(s) } }) }).info("b");
		createLogger({ sink: jsonLines() }).info("c");
		release();
	`,
	);
	expect(child.status, child.error?.message ?? child.stderr).toBe(0);
	expect(child.stdout).toBe("info   b\n");
	expect(child.stderr).toBe(
		'<clear>• a\n│  x  [1]\n<redraw><clear>{"level":"info","message":"c","fields":{}}\n<redraw>',
	);
});
