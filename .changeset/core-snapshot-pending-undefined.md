---
"@crustjs/core": minor
---

`CommandSnapshot`'s optional `outputSchema`, `output`, `extension`, and `groups` fields are typed `| undefined`. A pending child in an invocation snapshot has every field as a key, so an optional field the command lacks holds `undefined` instead of being absent; the types now say so under `exactOptionalPropertyTypes`. Reading a field is unchanged.
