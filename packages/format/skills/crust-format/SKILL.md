---
name: crust-format
description: Lay out terminal text with @crustjs/format. Use for typed tables, multiline cells, Unicode or ANSI alignment, wrapping, truncation and migrating layout from @crustjs/style.
---

# Budget visible columns

Check the installed `@crustjs/format` declarations. It returns strings, not stream output. Decide first whether the caller wants a human display or a data format. Send the original records to a JSON serializer or an explicit TSV writer; a borderless table is still a display.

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

The caller chooses the width. Reserve space for fixed columns, headers and two spaces between borderless columns. Use `stringWidth` instead of `.length` for visible text. Pass `wrap(text, width)` inside a cell to keep all lines under that column. Long words can overflow unless you pass `{ hard: true }`. Use `truncate` when losing the tail is acceptable; the ellipsis counts toward the budget.

When migrating, declare the layout dependency directly. For a matrix replace positional headers with column descriptors such as `{ header: "Name", value: ([name]) => name }`. Set `border: true` to keep pipe borders and the header separator.

Check an empty typed list, a long unbroken value and a multiline cell beside a right-aligned number. Include a colored label and a wide glyph. Compare the following column's visible start position on every physical line.
