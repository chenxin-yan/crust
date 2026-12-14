---
name: crust-style
description: Compose colors, links and themes with @crustjs/style, including stderr color detection, nested styles and migrations from fluent chains.
---

# Bind appearance to its destination

Check the installed `@crustjs/style` exports and declarations. This recipe targets the function API. Keep an existing chain-based project on its installed API unless asked to migrate.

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

`pipe(a, b)(text)` means `b(a(text))`. When migrating, preserve the outside wrapper: `style.bold.red` becomes `pipe(red, bold)`. For a configured chain use `paint(red, bold)`. Replace text-first calls with `fg(color)(text)`, `bg(color)(text)` or `link(url)(text)`. Invalid colors and URLs still fail with styling off.

Do layout separately with `@crustjs/format` if needed. Measure visible columns, not escape bytes. Verify the actual writer with stdout piped and stderr interactive, then reverse them. Pin color overrides in tests. Check plain text with color disabled and that an inner reset doesn't strip the rest of an outer style.
