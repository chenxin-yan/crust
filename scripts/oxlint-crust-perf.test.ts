import { RuleTester } from "vite-plus/lint/plugins-dev";
import { describe, it } from "vite-plus/test";

import { droppableBuildMarker, noProcessIsTty } from "./oxlint-crust-perf.ts";

RuleTester.describe = describe;
RuleTester.it = it;
const tester = new RuleTester({ languageOptions: { parserOptions: { lang: "ts" } } });

tester.run("droppable-build-marker", droppableBuildMarker, {
	valid: [
		'if (typeof __CRUST_BUILT__ === "undefined") { check(); }',
		'if (typeof __CRUST_BUILT__ !== "undefined") { run(); } else { check(); }',
		'const checks = typeof __CRUST_BUILT__ !== "undefined" ? {} : { check };',
		'function hook(extension) { return typeof __CRUST_BUILT__ !== "undefined" ? extension : extension.build(render); }',
		'if (typeof __CRUST_BUILT__ === "undefined" && renderer) { check(); }',
		'if (typeof __CRUST_BUILT__ !== "undefined" || cached) { run(); } else { check(); }',
		'const value = typeof __CRUST_BUILT__ === "undefined" && renderer ? check() : run();',
		// An early return that the source takes leaves the code after it, which a build runs.
		'function f() { if (typeof __CRUST_BUILT__ === "undefined") { return check(); } return run(); }',
	],
	invalid: [
		{
			name: "a const alias",
			code: 'const built = typeof __CRUST_BUILT__ !== "undefined"; if (!built) { check(); }',
			errors: [{ message: /condition of an `if`/ }],
		},
		{
			name: "a function that returns the test",
			code: 'function isCrustBundle() { return typeof __CRUST_BUILT__ !== "undefined"; }',
			errors: [{ message: /condition of an `if`/ }],
		},
		{
			name: "an early return in an owns()-like method",
			code: 'class Extension { owns(key) { if (typeof __CRUST_BUILT__ !== "undefined") { return false; } return check(key); } }',
			errors: [{ message: /early return/ }],
		},
		{
			name: "an early return without a block",
			code: 'function f() { if (typeof __CRUST_BUILT__ !== "undefined") return; check(); }',
			errors: [{ message: /early return/ }],
		},
		{
			name: "a chain the test does not fold",
			code: 'if (typeof __CRUST_BUILT__ === "undefined" || verbose) { check(); }',
			errors: [{ message: /condition of an `if`/ }],
		},
		{
			name: "a chain that keeps the source branch",
			code: 'if (typeof __CRUST_BUILT__ !== "undefined" && cached) { run(); } else { check(); }',
			errors: [{ message: /condition of an `if`/ }],
		},
		{
			name: "an operand before the test, which a build still evaluates",
			code: 'if (hasSourceConfig() && typeof __CRUST_BUILT__ === "undefined") { check(); }',
			errors: [{ message: /first in its/ }],
		},
		{
			name: "a chain nested after another operand",
			code: 'if (renderer && (typeof __CRUST_BUILT__ === "undefined" && other)) { check(); }',
			errors: [{ message: /first in its/ }],
		},
		{
			name: "a logical expression as a statement",
			code: 'typeof __CRUST_BUILT__ === "undefined" && check();',
			errors: [{ message: /condition of an `if`/ }],
		},
		{
			name: "a direct read",
			code: "if (__CRUST_BUILT__) { run(); }",
			errors: [{ message: /the form a bundler replaces/ }],
		},
		{
			name: "a reversed comparison",
			code: 'if ("undefined" === typeof __CRUST_BUILT__) { check(); }',
			errors: [{ message: /the form a bundler replaces/ }],
		},
		{
			name: "the retired environment variable",
			code: 'if (process.env.CRUST_INTERNAL_BUILD !== "1") { check(); }',
			errors: [{ message: /retired/ }],
		},
		{
			name: "the retired environment variable by index",
			code: 'const building = process.env["CRUST_INTERNAL_BUILD"];',
			errors: [{ message: /retired/ }],
		},
	],
});

tester.run("no-process-is-tty", noProcessIsTty, {
	valid: [
		"const interactive = isTerminal(1);",
		// A stream the code holds, such as the one a command writes to.
		"if (ctx.stderr.isTTY) { draw(); }",
		"const color = output.isTTY ?? false;",
		"const width = process.stdout.columns;",
	],
	invalid: [
		{
			code: "if (process.stdin.isTTY) { ask(); }",
			errors: [{ message: /reading `process.stdin`/ }],
		},
		{
			code: "const color = process.stdout?.isTTY ?? false;",
			errors: [{ message: /reading `process.stdout`/ }],
		},
		{
			code: "const interactive = process.stdin.isTTY && process.stderr.isTTY;",
			errors: 2,
		},
		{
			name: "a process stream as the fallback of a stream the code holds",
			code: "if (!(config.stdin ?? process.stdin).isTTY) { refuse(); }",
			errors: [{ message: /reading `process.stdin`/ }],
		},
	],
});
