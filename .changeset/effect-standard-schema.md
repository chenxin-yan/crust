---
"@crustjs/effect": minor
---

`standardSchema(schema, options?)` makes an Effect schema one that Crust both validates with and describes: `.output(standardSchema(Status))`, or `schema: standardSchema(Schema.FiniteFromString)` on an argument or a flag. It is `Schema.toStandardJSONSchemaV1(Schema.toStandardSchemaV1(schema, options))`. With `Schema.toStandardSchemaV1` alone the value was validated but its JSON Schema was missing from the Command Snapshot, so the command's skill page, `schema` output, and MCP tool lacked it and nothing said so.
