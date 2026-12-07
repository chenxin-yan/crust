---
"@crustjs/config": patch
---

`config set` refuses text that converts to no value (`""` for a boolean, only delimiters for a delimited setting) instead of printing "Saved" and removing the setting, and saves a `multiple` setting with `parse` as a list of texts, as its JSON Schema states.
