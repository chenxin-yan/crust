---
"@crustjs/config": patch
---

A project file that is a link whose target is missing now counts as the nearest project file: it holds no values, and `set(values, { project: true })` refuses to save in it instead of saving in a parent folder's project file.
