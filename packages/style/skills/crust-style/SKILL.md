---
name: crust-style
description: Compose colors, links and themes with @crustjs/style, including stderr color detection and nested styles.
---

# Bind appearance to its destination

Check the installed `@crustjs/style` exports and declarations.

1. Identify the writer. Named styles such as `bold` and `green` return text and check **stdout** and the environment when called. Use `pipe` to reuse a combination. A namespace import is enough; each style is an ordinary function you can pass to a theme.
2. For stderr or an injected writer, create a composer with that output. It resolves settings once, so create it after the caller sets color policy. The composer returns a style; it never writes. Pass built-in styles directly so it can bind nested compositions, colors and links. An opaque callback calling a default style still consults stdout.

```ts
import * as s from "@crustjs/style";

const emphasis = s.pipe(s.bold, s.underline);
const paint = s.createStyle({ output: process.stderr });
const warning = paint(emphasis, s.fg("#ff6600"));
process.stderr.write(warning("Retrying") + "\n");
```

## Preserve nesting

`pipe(a, b)(text)` means `b(a(text))`. For bold red text, use `pipe(red, bold)` or `paint(red, bold)` for a configured output. `fg(color)`, `bg(color)` and `link(url)` return styles. Invalid colors and URLs fail even when styling is off.

Do layout separately with `@crustjs/format` if needed. Measure visible columns, not escape bytes. Verify the actual writer with stdout piped and stderr interactive, then reverse them. Pin color overrides in tests. Check plain text with color disabled and that an inner reset doesn't strip the rest of an outer style.
