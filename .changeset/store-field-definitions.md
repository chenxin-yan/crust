---
"@crustjs/store": patch
---

`createStore()` checks each field of a `fields` object typed as the wide `FieldsDef` for the `FIX_JSON_OUTPUT` constraint, as it does a literal one: such a field may be a schema whose output is not JSON data, so it is a compile error. The store keeps a copy of each field definition from `createStore()`, so changing the `fields` object afterwards does not reconfigure a live store.

`update()` calls its updater with the current config even when a schema field named `then` holds a function, instead of waiting on it.
