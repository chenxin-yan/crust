import { describe, expect, it } from "vite-plus/test";

import { table } from "../src/table.ts";

describe("table", () => {
	it("selects keys in order, with a header even without data", () => {
		const rows: Array<{ id: number; name: string; optional?: string }> = [];
		expect(table(rows, { columns: ["name", "id"] })).toBe("name  id");
		rows.push({ id: 1, name: "api" });
		expect(table(rows, { columns: ["id", "optional", "name"] })).toBe(
			"id  optional  name\n1             api",
		);
	});

	it("mixes keys, styled values and computed columns without trailing padding", () => {
		const rows = [
			{ name: "web", info: { size: 187n }, ok: true },
			{ name: "db", info: { size: 8n }, ok: false },
		] as const;
		expect(
			table(rows, {
				columns: [
					"name",
					"ok",
					{ header: "SIZE", value: (row) => row.info.size, align: "right" },
					{ header: "state", value: (row) => (row.ok ? "\u001b[2mup\u001b[22m" : null) },
				],
			}),
		).toBe("name  ok     SIZE  state\nweb   true    187  \u001b[2mup\u001b[22m\ndb    false     8");
	});

	it("borders and aligns readonly matrices with missing cells", () => {
		const rows = [["Alice", 100, "OK"], ["Bob", 5, "FAIL"], ["界"]] as const;
		expect(
			table(rows, {
				border: true,
				columns: [
					{ header: "Name", value: ([name]) => name },
					{ header: "Score", value: ([, score]) => score, align: "right" },
					{ header: "Status", value: ([, , status]) => status, align: "center" },
				],
			}),
		).toBe(
			[
				"| Name  | Score | Status |",
				"|-------|-------|--------|",
				"| Alice |   100 |   OK   |",
				"| Bob   |     5 |  FAIL  |",
				"| 界    |       |        |",
			].join("\n"),
		);
	});

	it("aligns every physical line of multiline headers and cells", () => {
		const rows = [{ name: "a", note: "界\r\nbbbb\n", count: "1\n22\n3" }];
		expect(
			table(rows, {
				border: true,
				columns: [
					"name",
					{ header: "A\nB", value: (r) => r.note, align: "center" },
					{ header: "N", value: (r) => r.count, align: "right" },
				],
			}),
		).toBe(
			[
				"| name |  A   |  N |",
				"|      |  B   |    |",
				"|------|------|----|",
				"| a    |  界  |  1 |",
				"|      | bbbb | 22 |",
				"|      |      |  3 |",
			].join("\n"),
		);
	});

	it("does not split a control payload at an embedded newline", () => {
		const text = "a\u0090data\nmore\u009cb";
		expect(table([{ text }], { columns: ["text"], border: true })).toBe(
			"| text |\n|------|\n| " + text + "   |",
		);
	});

	it.each(["38;02;255;0;0", "38;05;0"])("isolates zero-padded SGR %s across cells", (color) => {
		const start = "\u001b[" + color + "m";
		const rows = [{ a: start + "A\nB\u001b[0m", b: "x" }];
		expect(table(rows, { columns: ["a", "b"] })).toBe(
			"a  b\n" + start + "A\u001b[0m  x\n" + start + "B\u001b[0m",
		);
	});

	it("keeps blank continuation lines without padding or dangling styles", () => {
		const rows = [{ id: "12\n3", value: "\u001b[31ma\n\n\u001b[39m" }];
		expect(table(rows, { columns: ["id", "value"] })).toBe(
			"id  value\n12  \u001b[31ma\u001b[0m\n3\n",
		);
	});

	it("isolates multiline styles and links from adjacent cells", () => {
		const link = "\u001b]8;;url\u0007";
		const end = "\u001b]8;;\u0007";
		const rows = [{ a: link + "x\ny" + end, b: "\u001b[31ma\nb\u001b[39m", c: "c\nd" }];
		expect(table(rows, { columns: ["a", "b", "c"] })).toBe(
			"a  b  c\n" +
				link +
				"x" +
				end +
				"  \u001b[31ma\u001b[0m  c\n" +
				link +
				"y" +
				end +
				"  \u001b[31mb\u001b[39m  d",
		);
	});
});
