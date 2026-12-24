---
name: crust-effect
description: Author Crust actions with @crustjs/effect. Use when bridging Contexts to Effect services, scoping Layers, handling tagged errors or adapting Effect schemas.
---

# Put Effect inside the command

Check installed declarations and peer ranges for `@crustjs/effect`, the framework and `effect`. Resolve one copy of each peer in the app and integration so service identities agree.

Wrap the action in `handler` from `@crustjs/effect`, not an Extension. Place it inline in `.action()` to infer inputs and available services. Return an Effect or use a generator. Let Crust run it with the invocation signal and render the result.

## Choose the lifetime

- **Already a Crust Context?** Keep the original factory. Supply its instance with `.provide(factory())`, declare `.use(factory)` on every command whose handler reads it (including the root), and `yield* service(factory)` inside the handler. Setup stays lazy and shared. A different factory with the same name isn't a substitute; use the original's `.of(value)` for a double.
- **Already an Effect Layer?** Compose away all requirements first. With `const db = layer("db", DbLive)`, supply `.provide(db())`, declare `.use(db)` on each command that needs its services, and yield the Effect service itself. A handler builds every `layer()` Context the command `.use()`s, even if a branch doesn't yield all of its services; commands that don't `.use(db)` never build it. Use scoped acquisition and release for resources. Finalizers see the handler's exit, including interruption.

## Preserve the failure channel

Use `tryCrust` to lift code that throws built-in `CrustError` values. Catch the matching tag in Effect; unrelated exceptions are defects and aborts interrupt. For a domain failure meant for JSON clients, give the error a stable `code` in addition to its Effect tag.

For an Effect schema, apply `standardSchema` last so later annotations don't remove validation or JSON Schema metadata. The decoder must not require services. Keep decoded command results plain JSON.

```ts
import { standardSchema } from "@crustjs/effect";
import { defineCommand } from "crustjs";
import { Schema } from "effect";

const Status = Schema.Struct({ port: Schema.Finite, state: Schema.Literals(["up", "down"]) });

defineCommand("status")
	.result(standardSchema(Status))
	.flags({ port: { type: "string", schema: standardSchema(Schema.FiniteFromString) } })
	.action(({ flags }) => ({ port: flags.port, state: "up" }));
```

Type-check on the actual command path. Run with a test provider and assert the returned value, then interrupt a blocked operation and verify release runs once. Exercise a sibling command that doesn't `.use()` the Layer to confirm it stays unbuilt.
