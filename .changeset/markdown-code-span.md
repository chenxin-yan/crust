---
"@crustjs/core": minor
"@crustjs/skills": patch
"@crustjs/extensions": patch
---

Generated skill files and the `--llms` index keep a command, alias, argument or flag name that contains backticks inside its code span: the span is fenced with more backticks than the name holds, so `` a`b `` reads as one name instead of breaking the Markdown. `@crustjs/core/tooling` exports the helper, `markdownCodeSpan()`.
