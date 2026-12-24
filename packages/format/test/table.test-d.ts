import { table } from "../src/index.ts";

const rows = [{ id: 1, data: { tags: ["a"] } }] as const;
table(rows, {
	columns: ["id", { header: "Tag", value: (row) => row.data.tags[0] }],
});
// @ts-expect-error Unknown field.
table(rows, { columns: ["name"] });
// @ts-expect-error Nested values need a scalar projection.
table(rows, { columns: ["data"] });
const mixed = [{ value: "scalar" }, { value: { nested: true } }] as const;
// @ts-expect-error A key must select scalar cells across the whole input.
table(mixed, { columns: ["value"] });
// @ts-expect-error Callbacks must return cells, not arrays.
table(rows, { columns: [{ header: "Tags", value: (row) => row.data.tags }] });
// @ts-expect-error A column selection is required.
table(rows, {});
