---
name: crust-style
description: Use when styling terminal text, links or themes with @crustjs/style, especially when stdout and stderr have different color support.
---

# Bind appearance to its destination

Named styles such as `bold` and `green` check **stdout** and the environment when called. For stderr or an injected writer, bind styles to that output so redirecting stdout doesn't change diagnostics.

```ts
import { bold, createStyle, red } from "@crustjs/style";

const paint = createStyle({ output: process.stderr });
const error = paint(bold, red);
process.stderr.write(error("Build failed") + "\n");
```

Create the composer after applying color policy: it resolves settings once. Pass built-in styles directly. A callback that calls a default style still consults stdout.

## Preserve nesting

`pipe(a, b)(text)` means `b(a(text))`. For bold red text, use `pipe(red, bold)` or `paint(red, bold)` for a configured output. `fg(color)`, `bg(color)` and `link(url)` return styles. Invalid colors and URLs fail even when styling is off.

Do layout separately with `@crustjs/format` if needed. Measure visible columns, not escape bytes. Verify the actual writer with stdout piped and stderr interactive, then reverse them. Pin color in tests with `output`, `mode` or `FORCE_COLOR`: named styles ask file descriptor 1, so stubbing `process.stdout.isTTY` has no effect. Check plain text with color disabled and that an inner reset doesn't strip the rest of an outer style.
