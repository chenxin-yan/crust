import { expect, it } from "vite-plus/test";

import { defineCommand } from "../../src/command/crust.ts";
import { run } from "../../src/command/run-invocation.ts";
import { parseArgs, validateParsed } from "../../src/parsing/parser.ts";
import { parseStructured } from "../../src/parsing/structured.ts";
import { makeNode, unwrap } from "../support/helpers.ts";

it("binds prototype-named canonical flags and aliases identically through both front doors", () => {
	for (const name of ["constructor", "toString", "hasOwnProperty"]) {
		const command = makeNode({
			meta: "cli",
			flags: { [name]: { type: "string", aliases: ["alias"] } },
		});
		const structured = parseStructured(command, { flags: { [name]: "value" } });
		expect(structured.flags).toEqual({ [name]: "value" });
		expect(parseArgs(command, [`--${name}`, "value"]).flags).toEqual(structured.flags);
		expect(parseArgs(command, ["--alias", "value"]).flags).toEqual(structured.flags);
		const aliasCommand = makeNode({
			meta: "cli",
			flags: { value: { type: "string", aliases: [name] } },
		});
		expect(parseArgs(aliasCommand, [`--${name}`, "value"]).flags.value).toBe("value");
	}
});

const required = { name: "__proto__", type: "string", required: true } as const;
const defaulted = { name: "__proto__", type: "string", default: "fallback" } as const;
const variadic = { name: "__proto__", type: "string", variadic: true } as const;

/** Binds a supplied `__proto__` positional through both front doors, then omits it on the same command. */
function bindThenOmit(definition: typeof required | typeof defaulted | typeof variadic) {
	const command = makeNode({ meta: "cli", args: [definition] });
	const value = "variadic" in definition ? ["value"] : "value";
	for (const parsed of [
		parseArgs(command, ["value"]),
		parseStructured(command, { args: { ["__proto__"]: value } }),
	]) {
		expect(Object.hasOwn(parsed.args, "__proto__")).toBe(true);
		expect(Object.getPrototypeOf(parsed.args)).toBe(Object.prototype);
		expect(parsed.args.__proto__).toEqual(value);
	}
	const omitted = [parseArgs(command, []), parseStructured(command, {})];
	for (const parsed of omitted) {
		expect(Object.hasOwn(parsed.args, "__proto__")).toBe(true);
	}
	return { command, omitted };
}

it("creates ordinary own positional properties for __proto__ in every binding branch", () => {
	const requiring = bindThenOmit(required);
	for (const omitted of requiring.omitted) {
		expect(() => validateParsed(requiring.command, omitted)).toThrow("Missing required");
	}
	for (const omitted of bindThenOmit(defaulted).omitted) {
		expect(omitted.args.__proto__).toEqual("fallback");
	}
	for (const omitted of bindThenOmit(variadic).omitted) {
		expect(omitted.args.__proto__).toEqual([]);
	}
});

it("delivers an own __proto__ positional value to the typed action", async () => {
	const app = defineCommand("cli")
		.args({ name: "__proto__", type: "string", required: true })
		.action(({ args }) => args.__proto__.toUpperCase());
	expect(await unwrap(run(app, [], { args: { ["__proto__"]: "value" } }))).toMatchObject({
		status: "completed",
		result: "VALUE",
	});
});
