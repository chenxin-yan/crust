import { afterEach, describe, expect, it, vi } from "vite-plus/test";

import { defined, extraKeys, unwrap } from "../../tests/helpers.ts";
import { defineContext } from "../api/context.ts";
import { defineExtension } from "../api/extension.ts";
import type { ExtensionFlagDef, OwnedKeyRule } from "../api/extension.ts";
import { defineArg, defineFlag } from "../api/flags.ts";
import type { CommandRecipeResult } from "../command/crust-types.ts";
import { Crust, defineCommand } from "../command/crust.ts";
import { run } from "../command/run-invocation.ts";
import { CrustError } from "../errors.ts";
import type { DefinitionErrorReason } from "../errors.ts";
import type { CommandExtras, FlagDef, FlagExtras } from "../types.ts";

// Each definition rule has one check. TypeScript owns rules about types and structure; the
// definition checks own string contents and the assembled tree. The checks run from source
// (dev, tests) and inside `crust build`, which defines `__CRUST_BUILT__` in the artifacts it
// bundles so they compile out. A rule here compiles without a `@ts-expect-error`, and a rule
// TypeScript owns has no runtime check.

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
const action = <Built>(command: { action(run: () => void): Built }): Built =>
	command.action(() => {});

let captured: CommandRecipeResult | undefined;
const dynamicFlags: Record<string, ExtensionFlagDef> = {};
// A package's augmentation types the key whether or not its Extension is installed; the casts
// stand in for it.
const hinted = { type: "string" as const, ...({ hint: "x" } as FlagExtras) };
const owner = ext("owner").owns(...extraKeys("hint"));

/** A surface of `.owns({…})` whose keys only a package's augmentation would declare. */
function ownedSurface(spec: Readonly<Record<string, OwnedKeyRule<FlagDef>>>): never {
	// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- core's own sources declare no extra key, so a surface takes none here; the cast stands in for the augmentation
	return spec as never;
}

const checkedRules: ReadonlyArray<readonly [DefinitionErrorReason, Define]> = [
	["empty-spelling", () => new Crust("cli").flags({ "": { type: "string" } })],
	["empty-spelling", () => defineFlag({ type: "string", short: "" })],
	["integer-like-name", () => new Crust("cli").flags({ "1": { type: "string" } })],
	["integer-like-name", () => new Crust("cli").flags({ "4294967295": { type: "string" } })],
	["reserved-no-prefix", () => new Crust("cli").flags({ "no-x": { type: "boolean" } })],
	["reserved-no-prefix", () => defineFlag({ type: "boolean", aliases: ["no-b"] })],
	["reserved-spelling", () => new Crust("cli").flags({ ["__proto__"]: { type: "string" } })],
	["invalid-flags", () => new Crust("cli").flags({ __proto__: { type: "string" } })],
	["invalid-spelling", () => new Crust("cli").flags({ "a b": { type: "string" } })],
	["invalid-spelling", () => new Crust("cli").flags({ "-a": { type: "string" } })],
	["invalid-spelling", () => new Crust("cli").flags({ "a=b": { type: "string" } })],
	["invalid-spelling", () => defineFlag({ type: "string", short: "-" })],
	["invalid-short", () => defineFlag({ type: "string", short: "ab" })],
	["invalid-short", () => defineFlag({ type: "string", short: "\u{1F600}f" })],
	["empty-env", () => defineFlag({ type: "string", env: "" })],
	["empty-delimiter", () => defineFlag({ type: "string", multiple: true, delimiter: "" })],
	["flag-collision", () => defineFlag({ type: "string", short: "x", aliases: ["x"] })],
	[
		"flag-collision",
		() =>
			new Crust("cli").flags({
				a: { type: "string", short: "x" },
				b: { type: "string", short: "x" },
			}),
	],
	[
		"flag-collision",
		() => new Crust("cli").flags({ a: { type: "string" } }).flags({ a: { type: "number" } }),
	],
	[
		"flag-collision",
		() =>
			new Crust("cli").flags({ mode: { type: "string" } }).provide(
				defineContext("owner")
					.flags({ mode: { type: "string" } })
					.setup(() => 1)(),
			),
	],
	[
		"flag-collision",
		() =>
			new Crust("cli")
				.extend(ext("trace").flags({ trace: { type: "boolean" } }))
				.add(defineCommand("child", (c) => action(c.flags({ trace: { type: "string" } }))))
				.snapshot(),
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
			new Crust("cli").flags({
				all: { type: "boolean" },
				scope: { type: "exclusive", flags: { all: { type: "boolean" } } },
			}),
	],
	[
		"flag-collision",
		() =>
			new Crust("cli")
				.flags({ scope: { type: "exclusive", flags: { mine: { type: "boolean", short: "m" } } } })
				.flags({ scope: { type: "string" } }),
	],
	[
		"flag-collision",
		() =>
			new Crust("cli")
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
			new Crust("cli").flags({
				scope: { type: "exclusive", flags: { "a b": { type: "boolean" } } },
			}),
	],
	["empty-name", () => new Crust("")],
	["empty-name", () => defineCommand("\u00a0", action)],
	["empty-name", () => new Crust("cli").args({ name: "", type: "string" })],
	["empty-name", () => defineArg("", { type: "string" })],
	["reserved-name", () => defineCommand("__proto__", action)],
	["invalid-name", () => defineCommand("a b", action)],
	["invalid-name", () => defineCommand("-a", action)],
	["invalid-name", () => defineCommand("a", action).as("-b")],
	["invalid-alias", () => defineCommand("a", { aliases: ["b c"] }, action)],
	["invalid-alias", () => defineCommand("a", { aliases: [""] }, action)],
	["alias-collision", () => defineCommand("a", { aliases: ["a"] }, action)],
	[
		"command-collision",
		() => new Crust("cli").add(defineCommand("a", action)).add(defineCommand("a", action)),
	],
	[
		"command-collision",
		() =>
			new Crust("cli")
				.add(defineCommand("a", action))
				.add(defineCommand("b", { aliases: ["a"] }, action)),
	],
	[
		"command-collision",
		() =>
			new Crust("cli")
				.add(defineCommand("build", action))
				.extend(ext("build").add(defineCommand("build", action)))
				.snapshot(),
	],
	["invalid-sections", () => new Crust("cli", { sections: [{ title: " ", body: "x" }] })],
	[
		"invalid-sections",
		() => defineCommand("a", { sections: [{ title: "a\nb", body: "x" }] }, action),
	],
	["invalid-sections", () => defineContext("env").sections({ title: "Env", body: " " })],
	// An audience id that could never match: an Extension's id is non-empty and trimmed.
	[
		"invalid-sections",
		() => new Crust("cli", { sections: [{ title: "Notes", body: "x", except: ["crust:help "] }] }),
	],
	[
		"invalid-sections",
		() => new Crust("cli", { sections: [{ title: "N", body: "x", only: [""] }] }),
	],
	[
		"duplicate-section",
		() =>
			new Crust("cli", { sections: [{ title: "Notes", body: "x" }] })
				.provide(
					defineContext("notes")
						.sections({ title: "Notes", body: "y" })
						.setup(() => 1)(),
				)
				.snapshot(),
	],
	[
		"invalid-section-path",
		() =>
			new Crust("cli")
				.extend(ext("docs").sections(() => [{ command: ["nope"], title: "T", body: "B" }]))
				.snapshot(),
	],
	[
		"duplicate-renderer",
		() =>
			new Crust("cli")
				.extend(
					ext("a").renderer(() => undefined),
					ext("b").renderer(() => undefined),
				)
				.snapshot(),
	],
	[
		"duplicate-no-action",
		() =>
			new Crust("cli")
				.extend(
					ext("a").noAction(() => {}),
					ext("b").noAction(() => {}),
				)
				.snapshot(),
	],
	[
		"flag-shape-mismatch",
		() =>
			new Crust("cli")
				.flags({ config: { type: "string", short: "c" } })
				.command("cp", (c) => c.flags({ copy: { type: "boolean", short: "c" } }).action(() => {}))
				.snapshot(),
	],
	[
		"flag-shape-mismatch",
		() =>
			new Crust("cli")
				.flags({ verbose: { type: "boolean" } })
				.command("db", (c) =>
					c.command("migrate", (m) => m.flags({ verbose: { type: "number" } }).action(() => {})),
				)
				.snapshot(),
	],
	["empty-id", () => ext("")],
	["empty-id", () => ext(" x")],
	[
		"foreign-command-builder",
		() =>
			new Crust("cli")
				.add(defineCommand("first", (c) => (captured = c)))
				.add(
					defineCommand("second", () => defined(captured, "the builder the first recipe captured")),
				)
				.snapshot(),
	],
	["unowned-key", () => new Crust("cli").flags({ a: hinted }).snapshot()],
	["unowned-key", () => new Crust("cli").args({ name: "a", ...hinted }).snapshot()],
	[
		"unowned-key",
		() =>
			new Crust("cli")
				.flags({ a: { type: "exclusive", flags: { b: hinted } } })
				.extend(ext("other").owns(...extraKeys("other")))
				.snapshot(),
	],
	[
		"unowned-key",
		() => new Crust("cli").command("deploy", { hint: "x" } as CommandExtras, action).snapshot(),
	],
	// An own `__proto__` key stays a key on the root, as on any other command.
	["unowned-key", () => new Crust("cli", JSON.parse('{"__proto__":{}}')).snapshot()],
	[
		"unowned-key",
		() =>
			new Crust("cli")
				.extend(
					ext("tool").add(defineCommand("serve", (c) => c.flags({ a: hinted }).action(() => {}))),
				)
				.snapshot(),
	],
	[
		"unowned-key",
		() =>
			new Crust("cli")
				.extend(ext("cmd-only").owns({ commands: ownedSurface({ hint: true }) }))
				.flags({ a: hinted })
				.snapshot(),
	],
	[
		"unowned-key",
		() =>
			new Crust("cli")
				.extend(ext("flag-only").owns({ flags: ownedSurface({ hint: true }) }))
				.args({ name: "a", ...hinted })
				.snapshot(),
	],
	[
		"duplicate-owner",
		() =>
			new Crust("cli")
				.extend(
					ext("first").owns({ flags: ownedSurface({ hint: true }) }),
					ext("second").owns({ flags: ownedSurface({ hint: true }) }),
				)
				.snapshot(),
	],
	[
		"duplicate-owner",
		() =>
			new Crust("cli")
				.extend(
					ext("first").owns({ flags: ownedSurface({ hint: { shared: true } }) }),
					ext("second").owns({ flags: ownedSurface({ hint: true }) }),
				)
				.snapshot(),
	],
	[
		"duplicate-owner",
		() =>
			new Crust("cli")
				.extend(
					// Shared, then exclusive: the exclusive claim holds whatever the order.
					ext("first")
						.owns({ flags: ownedSurface({ hint: { shared: true } }) })
						.owns({ flags: ownedSurface({ hint: true }) }),
					ext("second").owns({ flags: ownedSurface({ hint: { shared: true } }) }),
				)
				.snapshot(),
	],
	[
		"invalid-owned-key",
		() =>
			new Crust("cli")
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
				.flags({ a: hinted })
				.snapshot(),
	],
	["reserved-name", () => ext("bad").owns({ flags: ownedSurface({ toJSON: true }) })],
	["factory-id-mismatch", () => ext("a").factory(() => ext("b"))()],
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

	it.each(checkedRules.map(([reason, define]) => ({ reason, define })))(
		"$reason is checked from source",
		async ({ reason, define }) => {
			expect(await definitionReason(define)).toBe(reason);
		},
	);

	it("names a reused astral short with one dash when its shape differs", async () => {
		const app = new Crust("cli")
			.flags({ rocket: { type: "string", short: "🚀" } })
			.command("c", (c) => c.flags({ r: { type: "boolean", short: "🚀" } }).action(() => {}));
		await expect(app.snapshot()).rejects.toThrow(/^Flag "-🚀" takes no value on command "cli c"/);
	});

	it("allows the same key name on different surfaces and shared co-owners on the same surface", async () => {
		const calls: Array<string> = [];
		const app = new Crust("cli")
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
			.command("deploy", { hint: "x" } as CommandExtras, action);
		await expect(app.snapshot()).resolves.toBeDefined();
		expect(calls).toEqual(["a:plain:", "b:plain:", "a:member:scope", "b:member:scope"]);
	});

	it.each(checkedRules.map(([reason, define]) => ({ reason, define })))(
		"$reason is not checked in a built artifact",
		async ({ reason, define }) => {
			vi.stubGlobal("__CRUST_BUILT__", true);
			// Without its check, a definition may fail in some other way; it never reports the rule.
			const reported = await definitionReason(define).catch(() => undefined);
			expect(reported).not.toBe(reason);
		},
	);
});

it("accepts a key an installed Extension owns", async () => {
	const app = new Crust("cli")
		.flags({ a: hinted })
		.args({ name: "b", ...hinted })
		.command("deploy", { hint: "x" } as CommandExtras, action)
		.extend(owner);
	await expect(app.snapshot()).resolves.toBeDefined();
});

describe("rules TypeScript owns", () => {
	it("has no runtime check", async () => {
		const typeOnly = [
			() =>
				new Crust("cli").flags({
					// @ts-expect-error -- default outside choices
					a: { type: "string", choices: ["x", "y"], default: "z" },
				}),
			() =>
				new Crust("cli").args(
					// @ts-expect-error -- default outside choices
					{ name: "a", type: "string", choices: ["x"], default: "z" },
				),
			() =>
				new Crust("cli").flags({
					// @ts-expect-error -- delimiter requires multiple
					a: { type: "string", delimiter: "," },
				}),
			() =>
				new Crust("cli").flags({
					// @ts-expect-error -- env names at least one variable
					a: { type: "string", env: [] },
				}),
			() =>
				new Crust("cli").flags({
					// @ts-expect-error -- only a boolean is negatable
					a: { type: "string", negatable: true },
				}),
			() =>
				new Crust("cli").args(
					// @ts-expect-error -- duplicate name
					{ name: "a", type: "string" },
					{ name: "a", type: "string" },
				),
			() =>
				new Crust("cli").args(
					// @ts-expect-error -- variadic must be last
					{ name: "a", type: "string", variadic: true },
					{ name: "b", type: "string" },
				),
			() =>
				new Crust("cli").args(
					// @ts-expect-error -- "afterDoubleDash" must be last
					{ name: "a", type: "string", variadic: "afterDoubleDash" },
					{ name: "b", type: "string" },
				),
			() =>
				new Crust("cli").args(
					// @ts-expect-error -- "passthrough" must be last
					{ name: "a", type: "string", variadic: "passthrough" },
					{ name: "b", type: "string" },
				),
			() =>
				new Crust("cli").args(
					// @ts-expect-error -- a required argument after an optional one
					{ name: "a", type: "string" },
					{ name: "b", type: "string", required: true },
				),
		];
		for (const define of typeOnly) {
			expect(await definitionReason(define)).toBeUndefined();
		}

		// A parser's Promise is its value: only the types require `parse` to be synchronous.
		const pending = Promise.resolve("x");
		const app = new Crust("cli")
			.flags({
				// @ts-expect-error -- parse must be synchronous
				a: { type: "string", parse: () => pending },
			})
			.action(({ flags }) => flags.a);
		const outcome = await unwrap(run(app, [], { flags: { a: "x" } }));
		expect(outcome).toMatchObject({ status: "completed", result: pending });
	});
});
