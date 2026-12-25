---
name: crust-format
description: Use when laying out tables or measuring, wrapping and truncating Unicode or styled terminal text with @crustjs/format.
---

# Budget visible columns

A borderless table is still a display. In Crust, return records from the action and call `table` in `.print()` so JSON callers get data, not formatted text. In other hosts, write the returned string to the chosen stream.

## Render records, not parallel arrays

Derive the row type from the input, including for an empty list. Specify `columns` in display order: a scalar key uses the key as its heading. Use a callback to rename a heading, extract a nested value, style a cell or set alignment. Keep numbers numeric and let nullish values render empty.

```ts
import { table, truncate } from "@crustjs/format";

const services = [
	{ name: "api", port: 3000, description: "Public HTTP API" },
	{ name: "worker", port: 808, description: "Background job processing" },
];

const report = table(services, {
	columns: [
		"name",
		{ header: "PORT", value: (s) => s.port, align: "right" },
		{ header: "DESCRIPTION", value: (s) => truncate(s.description, 20) },
	],
});
console.log(report);
```

The caller chooses the width. Reserve space for fixed columns, headers and two spaces between borderless columns. Use `stringWidth` instead of `.length` for visible text. Pass `wrap(text, width)` inside a cell to keep all lines under that column. Long words can overflow unless you pass `{ hard: true }`. `truncate` budgets the entire string, including the ellipsis. For a per-line limit, truncate each line separately.

For tuple rows select cells by position, e.g. `{ header: "Name", value: ([name]) => name }`. Set `border: true` for pipe borders and a header separator.

Check an empty typed list, a long unbroken value and a multiline cell beside a right-aligned number. Include a colored label and a wide glyph. Compare the following column's visible start position on every physical line.
