---
"crustjs": minor
---

**Breaking (types only):** Extension hooks now see `ParsedFlagValue` for flags whose `recursive` option can be `false`. A child command can reuse a root-only flag name with a different type. Narrow the value in hooks (for example, `typeof flags.port === "number"`) before using it. Command Action types and runtime behavior are unchanged.
