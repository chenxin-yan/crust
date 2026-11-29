---
"@crustjs/core": minor
"@crustjs/utils": minor
---

`.output()` accepts a Standard Typed declaration: an object whose `~standard` has `version` and `vendor` (and optionally Standard JSON Schema `jsonSchema` converters) but no `validate`. It declares the result's type, and its JSON Schema when it has converters, without validating the result: TypeScript's check of the action's completed result (awaited, or an async generator's `return` value) is the only check, and the result is returned as the action gave it. A declaration transforms nothing, so its input and output types must be the same, a union with a member that has no `validate` is rejected, and until an action is registered the result is typed `unknown` (a leaf without an action completes with `undefined`). A schema with `validate` behaves as before; `.output()` accepts a `validate` only as a validator. A command that returns data it already typed no longer needs a pass-through schema whose `validate` asserts its input to that type. See [`.output(schema)`](https://crustjs.com/docs/api/crust#outputschema).

`@crustjs/utils/schema` exports `StandardTyped<Input, Output>` (`StandardTypedV1` of `@standard-schema/spec` v1.1.0), and `InferInput` and `InferOutput` accept it: `InferOutput` of a declaration without `types` or `validate` is `unknown`. `standardJsonSchema()` from `@crustjs/core/tooling` accepts a declaration too.
