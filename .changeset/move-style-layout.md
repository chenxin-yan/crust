---
"@crustjs/style": minor
"@crustjs/extensions": patch
"@crustjs/crust": patch
"@crustjs/progress": patch
"@crustjs/prompts": patch
"@crustjs/testing": patch
---

**Breaking for Style users:** install `@crustjs/format` and move imports of `stringWidth`, `padStart`, `padEnd`, `center`, and `table` there. Replace `table(headers, rows, options)` with `table(rows, { columns })`. Use scalar keys or `{ header, value: (row) => cell, align? }` columns and set `border: true` to keep pipe borders. Crust's terminal consumers now depend directly on Format for layout.
