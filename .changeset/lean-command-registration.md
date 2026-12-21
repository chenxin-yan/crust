---
"crustjs": patch
---

Reduce command registration work by copying metadata for a rename only when you call `.as()`. Extensions can now look up a command definition without scanning every sibling name.
