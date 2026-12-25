---
name: crust-effect
description: Use when integrating Effect with Crust actions, Contexts, Layers, errors or schemas through @crustjs/effect.
---

# Put Effect inside the command

Check installed declarations and peer ranges for `@crustjs/effect`, the framework and `effect`. Resolve one copy of each peer in the app and integration so service identities agree.

Put `handler` from `@crustjs/effect` inline in `.action()` to infer inputs and services. Return an Effect or use a generator. Crust supplies the invocation signal. For streaming command events, use a native async generator action instead.

## Choose the lifetime

- **Already a Crust Context?** Keep the original factory. Supply its instance with `.provide(factory())`, declare `.use(factory)` on every command whose handler reads it (including the root), and `yield* service(factory)` inside the handler. Setup stays lazy and shared. A different factory with the same name isn't a substitute; use the original's `.of(value)` for a double.
- **Already an Effect Layer?** Compose away all requirements first. With `const db = layer("db", DbLive)`, supply `.provide(db())`, declare `.use(db)` on each command that needs its services, and yield the Effect service itself. Handlers build all declared Layers, even on branches that don't yield their services. Declare only what the command needs. Finalizers see the handler's `Exit`, not subsequent result validation or printing errors. Validate inside the program if a commit depends on it.

## Preserve the failure channel

`tryCrust` maps built-in `CrustError` codes to tagged failures and `AbortError` to interruption. Other exceptions, including `NonInteractiveError`, are defects. For JSON clients, give domain errors a stable `code` as well as an Effect tag.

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
