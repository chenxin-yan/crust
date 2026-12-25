import { describe, expect, it } from "vite-plus/test";

import { definingOf } from "../src/api/context-keys.ts";
import { defineExtension } from "../src/api/extension.ts";
import { defineCommand } from "../src/command/crust.ts";
import { snapshot as snapshotApp } from "../src/command/invocation.ts";
import { normalizeSection, sectionsFor, visibleSectionsFor } from "../src/sections.ts";

const agentDocs = "agent-docs";
const terminal = "terminal";

describe("sectionsFor", () => {
	it("includes only sections addressed to the requested consumer", () => {
		const section = { title: "Agent notes", body: "For agents", only: [agentDocs] } as const;
		expect(sectionsFor([section], agentDocs)).toEqual([section]);
		expect(sectionsFor([section], terminal)).toEqual([]);
	});

	it("excludes sections from an excepted consumer", () => {
		const section = { title: "Human notes", body: "For humans", except: [agentDocs] } as const;
		expect(sectionsFor([section], terminal)).toEqual([section]);
		expect(sectionsFor([section], agentDocs)).toEqual([]);
	});

	it("accepts an Extension as the consumer", () => {
		const docs = defineExtension(agentDocs);
		const section = { title: "Agent notes", body: "For agents", only: [agentDocs] } as const;
		expect(sectionsFor([section], docs)).toEqual([section]);
		expect(sectionsFor([section], defineExtension(terminal))).toEqual([]);
	});

	it("merges same-title sections at their first position with a single newline", () => {
		expect(
			sectionsFor(
				[
					{ title: "Examples", body: "First example" },
					{ title: "Notes", body: "A note" },
					{ title: "Examples", body: "Second example" },
				],
				terminal,
			),
		).toEqual([
			{ title: "Examples", body: "First example\nSecond example" },
			{ title: "Notes", body: "A note" },
		]);
	});

	it("keeps a merged section literal when either part is", () => {
		expect(
			sectionsFor(
				[
					{ title: "Setup", body: "Add this line:" },
					{ title: "Setup", body: "source <(app completion bash)", literal: true },
				],
				terminal,
			),
		).toEqual([
			{ title: "Setup", body: "Add this line:\nsource <(app completion bash)", literal: true },
		]);
	});
});

const section = <const T extends string>(title: T) => ({ title, body: `${title} body` }) as const;

describe("visibleSectionsFor", () => {
	it("collects audience-visible sections in canonical path order and skips hidden trees", async () => {
		const app = defineCommand("demo", {
			sections: [section("Root"), { ...section("Agents"), only: [agentDocs] }],
		})
			.add(defineCommand("zeta", { sections: [section("Zeta")] }).action(() => {}))
			.add(
				defineCommand("hidden", { hidden: true, sections: [section("Hidden")] }).add(
					defineCommand("leak", { sections: [section("Leak")] }).action(() => {}),
				),
			)
			.add(
				defineCommand("branch", {}).add(
					defineCommand("leaf", {
						sections: [{ ...section("Terminal"), only: [terminal] }],
					}).action(() => {}),
				),
			)
			.add(defineCommand("alpha", { sections: [section("Alpha")] }).action(() => {}));

		const groups = visibleSectionsFor(await snapshotApp(app), terminal);

		expect(groups.map(({ path }) => path)).toEqual([[], ["alpha"], ["branch", "leaf"], ["zeta"]]);
		expect(groups.map(({ sections }) => sections.map(({ title }) => title))).toEqual([
			["Root"],
			["Alpha"],
			["Terminal"],
			["Zeta"],
		]);
	});

	it("lets an Extension name itself as the consumer in its own build hook", async () => {
		const webDocs = defineExtension("acme:web-docs").build(({ snapshot }) =>
			visibleSectionsFor(snapshot, webDocs).map(({ path, sections }) => ({
				path: [...path, "docs.md"].join("/"),
				content: sections.map(({ title }) => title).join("\n"),
			})),
		);
		const deploy = defineCommand("deploy", {
			sections: [
				{ title: "Safety", body: "Run preview first." },
				{ title: "Screenshots", body: "![preview](preview.png)", only: [webDocs] },
				{ title: "Terminal", body: "Help only", except: [webDocs] },
			],
		}).action(() => {});
		const snapshot = await snapshotApp(defineCommand("my-cli").add(deploy).extend(webDocs));

		expect(
			await definingOf(webDocs).build?.({
				snapshot,
				scope: { command: snapshot, path: [snapshot.meta.name] },
			}),
		).toEqual([{ path: "deploy/docs.md", content: "Safety\nScreenshots" }]);
	});
});

// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- an audience as untyped input can pass it, empty or sparse, where the types take a non-empty list of Extension ids
const untypedAudience = (ids: Array<string>): never => ids as never;

describe("normalizeSection", () => {
	it("keeps literal only when it is true", () => {
		const owner = { subject: "command", name: "cli" } as const;
		expect(normalizeSection({ title: "T", body: "B", literal: true }, owner)).toEqual({
			title: "T",
			body: "B",
			literal: true,
		});
		expect(normalizeSection({ title: "T", body: "B", literal: false }, owner)).toEqual({
			title: "T",
			body: "B",
		});
	});

	// Untyped input can pass an empty or sparse audience; it is kept, not dereferenced.
	it("keeps an empty or sparse audience from untyped input", () => {
		const owner = { subject: "command", name: "cli" } as const;
		const empty = untypedAudience([]);
		expect(normalizeSection({ title: "T", body: "B", only: empty }, owner).only).toEqual([]);
		const holey: Array<string> = [];
		holey[1] = "acme:docs";
		const sparse = untypedAudience(holey);
		const except = normalizeSection({ title: "T", body: "B", except: sparse }, owner).except;
		expect(except).toHaveLength(2);
		expect(except?.[1]).toBe("acme:docs");
	});
});
