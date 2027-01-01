import { afterEach, describe, expect, it, vi } from "vite-plus/test";

import { defineContext } from "../../src/api/context.ts";
import { defineExtension } from "../../src/api/extension.ts";
import type { OwnedKeyRule } from "../../src/api/extension.ts";
import { defineArg, defineFlag } from "../../src/api/flags.ts";
import { defineCommand } from "../../src/command/crust.ts";
import { snapshot } from "../../src/command/invocation.ts";
import { run } from "../../src/command/run-invocation.ts";
import { CrustError } from "../../src/errors.ts";
import type { DefinitionErrorReason } from "../../src/errors.ts";
import type { FlagDef } from "../../src/types.ts";
import { defined, extraKeys, extraValues, unwrap } from "../support/helpers.ts";

// TypeScript checks types and structure. Use dynamic inputs here for rules like duplicate
// Extension ids that TypeScript can also catch when given literals. Definition checks run
// from source and in `crust build`, which defines `__CRUST_BUILT__` to omit them from artifacts.

/** Builds a definition, or the snapshot that checks its assembled tree. */
type Define = () => object | Promise<object>;

/** The `DEFINITION` reason a definition throws or rejects with, if any. */
async function definitionReason(define: Define): Promise<string | undefined> {
	try {
		await define();
	} catch (error) {
		if (error instanceof CrustError && error.is("DEFINITION")) {
			return error.details?.reason;
		}
		throw error;
	}
	return undefined;
}

const ext = (id: string) => defineExtension(id);
const modeOwner = defineContext("owner")
	.flags({ mode: { type: "string" } })
	.setup(() => 1);
let captured: ReturnType<typeof defineCommand<"first">> | undefined;
const dynamicFlags: Record<string, FlagDef> = {};
const hinted = { type: "string" as const, ...extraValues({ hint: "x" }) };
const owner = ext("owner").owns(...extraKeys("hint"));

/** A surface of `.owns({…})` whose keys only a package's augmentation would declare. */
function ownedSurface(spec: Readonly<Record<string, OwnedKeyRule<FlagDef>>>): never {
	// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the fixture supplies keys only a consumer would declare
	return spec as never;
}

const checkedRules: ReadonlyArray<readonly [DefinitionErrorReason, Define]> = [
	["empty-spelling", () => defineCommand("cli").flags({ "": { type: "string" } })],
	["empty-spelling", () => defineFlag({ type: "string", short: "" })],
	["integer-like-name", () => defineCommand("cli").flags({ "1": { type: "string" } })],
	["integer-like-name", () => defineCommand("cli").flags({ "4294967295": { type: "string" } })],
	["reserved-no-prefix", () => defineCommand("cli").flags({ "no-x": { type: "boolean" } })],
	["reserved-no-prefix", () => defineFlag({ type: "boolean", aliases: ["no-b"] })],
	["reserved-spelling", () => defineCommand("cli").flags({ ["__proto__"]: { type: "string" } })],
	["invalid-flags", () => defineCommand("cli").flags({ __proto__: { type: "string" } })],
	["invalid-spelling", () => defineCommand("cli").flags({ "a b": { type: "string" } })],
	["invalid-spelling", () => defineCommand("cli").flags({ "-a": { type: "string" } })],
	["invalid-spelling", () => defineCommand("cli").flags({ "a=b": { type: "string" } })],
	["invalid-spelling", () => defineFlag({ type: "string", short: "-" })],
	["invalid-short", () => defineFlag({ type: "string", short: "ab" })],
	["invalid-short", () => defineFlag({ type: "string", short: "\u{1F600}f" })],
	["empty-env", () => defineFlag({ type: "string", env: "" })],
	["empty-delimiter", () => defineFlag({ type: "string", multiple: true, delimiter: "" })],
	["flag-collision", () => defineFlag({ type: "string", short: "x", aliases: ["x"] })],
	[
		"flag-collision",
		() =>
			defineCommand("cli").flags({
				a: { type: "string", short: "x" },
				b: { type: "string", short: "x" },
			}),
	],
	[
		"flag-collision",
		() =>
			defineCommand("cli")
				.flags({ a: { type: "string" } })
				.flags({ a: { type: "number" } }),
	],
	[
		"flag-collision",
		() =>
			snapshot(
				defineCommand("cli")
					.flags({ mode: { type: "string" } })
					.provide(modeOwner())
					.use(modeOwner),
			),
	],
	[
		"flag-collision",
		() =>
			snapshot(
				defineCommand("cli")
					.extend(ext("trace").globalFlags({ trace: { type: "boolean" } }))
					.add(
						defineCommand("child")
							.flags({ trace: { type: "string" } })
							.action(() => {}),
					),
			),
	],
	[
		"flag-collision",
		() =>
			defineContext("ctx")
				.flags({ a: { type: "string" } })
				.flags({ b: { type: "string", aliases: ["a"] } }),
	],
	// An exclusive group's name and its members' spellings share the flag namespace.
	[
		"flag-collision",
		() =>
			defineCommand("cli").flags({
				all: { type: "boolean" },
				scope: { type: "exclusive", flags: { all: { type: "boolean" } } },
			}),
	],
	[
		"flag-collision",
		() =>
			defineCommand("cli")
				.flags({ scope: { type: "exclusive", flags: { mine: { type: "boolean", short: "m" } } } })
				.flags({ scope: { type: "string" } }),
	],
	[
		"flag-collision",
		() =>
			defineCommand("cli")
				.flags({ scope: { type: "exclusive", flags: { mine: { type: "boolean", short: "m" } } } })
				.flags({ max: { type: "string", short: "m" } }),
	],
	[
		"flag-collision",
		() =>
			defineFlag({
				type: "exclusive",
				flags: { a: { type: "boolean", short: "x" }, b: { type: "boolean", short: "x" } },
			}),
	],
	[
		"invalid-spelling",
		() =>
			defineCommand("cli").flags({
				scope: { type: "exclusive", flags: { "a b": { type: "boolean" } } },
			}),
	],
	["empty-name", () => defineCommand("")],
	["empty-name", () => defineCommand("\u00a0").action(() => {})],
	["empty-name", () => defineCommand("cli").args({ name: "", type: "string" })],
	["empty-name", () => defineArg("", { type: "string" })],
	["reserved-name", () => defineCommand("__proto__").action(() => {})],
	["invalid-name", () => defineCommand("a b").action(() => {})],
	["invalid-name", () => defineCommand("-a").action(() => {})],
	[
		"invalid-name",
		() =>
			defineCommand("a")
				.action(() => {})
				.as("-b"),
	],
	["invalid-alias", () => defineCommand("a", { aliases: ["b c"] }).action(() => {})],
	["invalid-alias", () => defineCommand("a", { aliases: [""] }).action(() => {})],
	["alias-collision", () => defineCommand("a", { aliases: ["a"] }).action(() => {})],
	[
		"command-collision",
		() =>
			defineCommand("cli")
				.add(defineCommand("a").action(() => {}))
				.add(defineCommand("a").action(() => {})),
	],
	[
		"command-collision",
		() =>
			defineCommand("cli")
				.add(defineCommand("a").action(() => {}))
				.add(defineCommand("b", { aliases: ["a"] }).action(() => {})),
	],
	[
		"command-collision",
		() =>
			snapshot(
				defineCommand("cli")
					.add(defineCommand("build").action(() => {}))
					.extend(ext("build").add(defineCommand("build").action(() => {}))),
			),
	],
	["invalid-sections", () => defineCommand("cli", { sections: [{ title: " ", body: "x" }] })],
	[
		"invalid-sections",
		() => defineCommand("a", { sections: [{ title: "a\nb", body: "x" }] }).action(() => {}),
	],
	["invalid-sections", () => defineContext("env").sections({ title: "Env", body: " " })],
	// An audience id that could never match: an Extension's id is non-empty and trimmed.
	[
		"invalid-sections",
		() =>
			defineCommand("cli", { sections: [{ title: "Notes", body: "x", except: ["crust:help "] }] }),
	],
	[
		"invalid-sections",
		() => defineCommand("cli", { sections: [{ title: "N", body: "x", only: [""] }] }),
	],
	[
		"duplicate-section",
		() =>
			snapshot(
				defineCommand("cli", { sections: [{ title: "Notes", body: "x" }] }).provide(
					defineContext("notes")
						.sections({ title: "Notes", body: "y" })
						.setup(() => 1)(),
				),
			),
	],
	[
		"invalid-section-path",
		() =>
			snapshot(
				defineCommand("cli").extend(
					ext("docs").sections(() => [{ command: ["nope"], title: "T", body: "B" }]),
				),
			),
	],
	[
		"duplicate-renderer",
		() =>
			snapshot(
				defineCommand("cli").extend(
					defineExtension("a", { scope: "root" }).renderer(() => undefined),
					defineExtension("b", { scope: "root" }).renderer(() => undefined),
				),
			),
	],
	[
		"duplicate-no-action",
		() =>
			snapshot(
				defineCommand("cli").extend(
					ext("a").noAction(() => {}),
					ext("b").noAction(() => {}),
				),
			),
	],
	[
		"flag-shape-mismatch",
		() =>
			snapshot(
				defineCommand("cli")
					.flags({ config: { type: "string", short: "c" } })
					.add(
						defineCommand("cp")
							.flags({ copy: { type: "boolean", short: "c" } })
							.action(() => {}),
					),
			),
	],
	[
		"flag-shape-mismatch",
		() =>
			snapshot(
				defineCommand("cli")
					.flags({ verbose: { type: "boolean" } })
					.add(
						defineCommand("db").add(
							defineCommand("migrate")
								.flags({ verbose: { type: "number" } })
								.action(() => {}),
						),
					),
			),
	],
	["empty-id", () => ext("")],
	["empty-id", () => ext(" x")],
	["duplicate-id", () => defineCommand("cli").extend(ext("a"), ext("b"), ext("a"))],
	[
		"foreign-command-builder",
		() =>
			snapshot(
				defineCommand("cli")
					.add(defineCommand("first").defer((c) => (captured = c)))
					.add(
						defineCommand("second").defer(() =>
							// @ts-expect-error -- also check lineage at runtime for a foreign builder.
							defined(captured, "the builder the first declaration captured"),
						),
					),
			),
	],
	["unowned-key", () => snapshot(defineCommand("cli").flags({ a: hinted }))],
	["unowned-key", () => snapshot(defineCommand("cli").args({ name: "a", ...hinted }))],
	[
		"unowned-key",
		() =>
			snapshot(
				defineCommand("cli")
					.flags({ a: { type: "exclusive", flags: { b: hinted } } })
					.extend(ext("other").owns(...extraKeys("other"))),
			),
	],
	[
		"unowned-key",
		() =>
			snapshot(
				defineCommand("cli").add(
					defineCommand("deploy", extraValues({ hint: "x" })).action(() => {}),
				),
			),
	],
	// An own `__proto__` key stays a key on the root, as on any other command.
	["unowned-key", () => snapshot(defineCommand("cli", JSON.parse('{"__proto__":{}}')))],
	[
		"unowned-key",
		() =>
			snapshot(
				defineCommand("cli").extend(
					ext("tool").add(
						defineCommand("serve")
							.flags({ a: hinted })
							.action(() => {}),
					),
				),
			),
	],
	[
		"unowned-key",
		() =>
			snapshot(
				defineCommand("cli")
					.extend(ext("cmd-only").owns({ commands: ownedSurface({ hint: true }) }))
					.flags({ a: hinted }),
			),
	],
	[
		"unowned-key",
		() =>
			snapshot(
				defineCommand("cli")
					.extend(ext("flag-only").owns({ flags: ownedSurface({ hint: true }) }))
					.args({ name: "a", ...hinted }),
			),
	],
	[
		"duplicate-owner",
		() =>
			snapshot(
				defineCommand("cli").extend(
					ext("first").owns({ flags: ownedSurface({ hint: true }) }),
					ext("second").owns({ flags: ownedSurface({ hint: true }) }),
				),
			),
	],
	[
		"duplicate-owner",
		() =>
			snapshot(
				defineCommand("cli").extend(
					ext("first").owns({ flags: ownedSurface({ hint: { shared: true } }) }),
					ext("second").owns({ flags: ownedSurface({ hint: true }) }),
				),
			),
	],
	[
		"duplicate-owner",
		() =>
			snapshot(
				defineCommand("cli").extend(
					// Shared, then exclusive: the exclusive claim holds whatever the order.
					ext("first")
						.owns({ flags: ownedSurface({ hint: { shared: true } }) })
						.owns({ flags: ownedSurface({ hint: true }) }),
					ext("second").owns({ flags: ownedSurface({ hint: { shared: true } }) }),
				),
			),
	],
	[
		"invalid-owned-key",
		() =>
			snapshot(
				defineCommand("cli")
					.extend(
						ext("checked").owns({
							flags: ownedSurface({
								hint: ({ name }: { name: string }) => {
									throw new CrustError("DEFINITION", `bad hint on --${name}`, {
										subject: "flag",
										name,
										reason: "invalid-owned-key",
									});
								},
							}),
						}),
					)
					.flags({ a: hinted }),
			),
	],
	["reserved-name", () => ext("bad").owns({ flags: ownedSurface({ toJSON: true }) })],
	["factory-id-mismatch", () => ext("a").factory(() => ext("b"))()],
	[
		"factory-scope-mismatch",
		// @ts-expect-error -- a JavaScript factory can return another handle with the same id
		() => ext("a").factory(() => defineExtension("a", { scope: "root" }))(),
	],
	[
		"renderer-scope",
		// @ts-expect-error -- reject a subtree selector at declaration, before attachment
		() => ext("a").renderer(() => undefined),
	],
	[
		"unknown-handle-flag",
		() =>
			ext("dynamic")
				.flags(dynamicFlags)
				.handle("nope", () => {}),
	],
];

describe("definition checks", () => {
	afterEach(() => {
		vi.unstubAllGlobals();
		captured = undefined;
	});

	it.each(checkedRules)("%s is checked from source", async (reason, define) => {
		expect(await definitionReason(define)).toBe(reason);
	});

	it("names a reused astral short with one dash when its shape differs", async () => {
		const app = defineCommand("cli")
			.flags({ rocket: { type: "string", short: "🚀" } })
			.add(
				defineCommand("c")
					.flags({ r: { type: "boolean", short: "🚀" } })
					.action(() => {}),
			);
		await expect(snapshot(app)).rejects.toThrow(/^Flag "-🚀" takes no value on command "cli c"/);
	});

	it("retries failed preparation and shares success by parent and canonical name", async () => {
		const checked: Array<string> = [];
		const failure = new Error("first check failed");
		const check = ext("check").owns({
			flags: ownedSurface({
				hint: ({ commandPath }) => {
					checked.push(commandPath);
					if (checked.length === 1) {
						throw failure;
					}
				},
			}),
		});
		const list = defineCommand("list", { aliases: ["ls"] })
			.flags({ query: hinted })
			.action(() => "ok");
		const east = defineCommand("east").add(list);
		const app = defineCommand("cli").extend(check).add(east, east.as("west"));

		expect(await run(app, ["east", "ls"])).toMatchObject({ status: "failed", error: failure });
		expect(await unwrap(run(app, ["east", "list"]))).toMatchObject({ result: "ok" });
		expect(await unwrap(run(app, ["east", "ls"]))).toMatchObject({ result: "ok" });
		expect(checked).toEqual(["cli east list", "cli east list"]);

		await snapshot(app);
		expect(checked).toEqual(["cli east list", "cli east list", "cli west list"]);
	});

	it("allows the same key name on different surfaces and shared co-owners on the same surface", async () => {
		const calls: Array<string> = [];
		const app = defineCommand("cli")
			.extend(
				ext("cmd-tag").owns({ commands: ownedSurface({ hint: true }) }),
				ext("flag-a").owns({
					flags: ownedSurface({
						hint: {
							shared: true,
							validate: ({ name, exclusiveGroup }) => {
								calls.push(`a:${name}:${exclusiveGroup ?? ""}`);
							},
						},
					}),
				}),
				ext("flag-b").owns({
					flags: ownedSurface({
						hint: {
							shared: true,
							validate: ({ name, exclusiveGroup }) => {
								calls.push(`b:${name}:${exclusiveGroup ?? ""}`);
							},
						},
					}),
				}),
			)
			.flags({
				plain: hinted,
				scope: { type: "exclusive", flags: { member: hinted } },
			})
			.add(defineCommand("deploy", extraValues({ hint: "x" })).action(() => {}));
		await snapshot(app);
		expect(calls).toEqual(["a:plain:", "b:plain:", "a:member:scope", "b:member:scope"]);
	});

	it.each(checkedRules)("%s is not checked in a built artifact", async (reason, define) => {
		vi.stubGlobal("__CRUST_BUILT__", true);
		// Without its check, a definition may fail in some other way; it never reports the rule.
		const reported = await definitionReason(define).catch(() => undefined);
		expect(reported).not.toBe(reason);
	});
});

it("accepts a key an installed Extension owns", async () => {
	const app = defineCommand("cli")
		.flags({ a: hinted })
		.args({ name: "b", ...hinted })
		.add(defineCommand("deploy", extraValues({ hint: "x" })).action(() => {}))
		.extend(owner);
	await expect(snapshot(app)).resolves.toMatchObject({
		flags: { a: { hint: "x" } },
		args: [{ name: "b", hint: "x" }],
		subCommands: { deploy: { meta: { hint: "x" } } },
	});
});

describe("rules TypeScript owns", () => {
	it("has no runtime check", async () => {
		const typeOnly = [
			() =>
				defineCommand("cli").flags({
					// @ts-expect-error -- default outside choices
					a: { type: "string", choices: ["x", "y"], default: "z" },
				}),
			() =>
				defineCommand("cli").args(
					// @ts-expect-error -- default outside choices
					{ name: "a", type: "string", choices: ["x"], default: "z" },
				),
			() =>
				defineCommand("cli").flags({
					// @ts-expect-error -- delimiter requires multiple
					a: { type: "string", delimiter: "," },
				}),
			() =>
				defineCommand("cli").flags({
					// @ts-expect-error -- env names at least one variable
					a: { type: "string", env: [] },
				}),
			() =>
				defineCommand("cli").flags({
					// @ts-expect-error -- only a boolean is negatable
					a: { type: "string", negatable: true },
				}),
			() =>
				defineCommand("cli").args(
					// @ts-expect-error -- duplicate name
					{ name: "a", type: "string" },
					{ name: "a", type: "string" },
				),
			() =>
				defineCommand("cli").args(
					// @ts-expect-error -- variadic must be last
					{ name: "a", type: "string", variadic: true },
					{ name: "b", type: "string" },
				),
			() =>
				defineCommand("cli").args(
					// @ts-expect-error -- "afterDoubleDash" must be last
					{ name: "a", type: "string", variadic: "afterDoubleDash" },
					{ name: "b", type: "string" },
				),
			() =>
				defineCommand("cli").args(
					// @ts-expect-error -- "passthrough" must be last
					{ name: "a", type: "string", variadic: "passthrough" },
					{ name: "b", type: "string" },
				),
			() =>
				defineCommand("cli").args(
					// @ts-expect-error -- a required argument after an optional one
					{ name: "a", type: "string" },
					{ name: "b", type: "string", required: true },
				),
		];
		for (const define of typeOnly) {
			expect(define).not.toThrow();
		}

		// A parser's Promise is its value: only the types require `parse` to be synchronous.
		const pending = Promise.resolve("x");
		const app = defineCommand("cli")
			.flags({
				// @ts-expect-error -- parse must be synchronous
				a: { type: "string", parse: () => pending },
			})
			.action(({ flags }) => Object.is(flags.a, pending));
		const outcome = await unwrap(run(app, [], { flags: { a: "x" } }));
		expect(outcome).toMatchObject({ status: "completed", result: true });
	});
});
