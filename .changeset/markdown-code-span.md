---
"@crustjs/utils": minor
"@crustjs/skills": patch
"@crustjs/extensions": patch
---

Generated skill files keep a command, command alias, argument or flag name that contains backticks inside its code span, and so does the `--llms` index for the command usages, arguments and flags it lists: the span is fenced with more backticks than the name holds, so `` a`b `` reads as one name instead of breaking the Markdown. `@crustjs/utils/markdown` exports the helper, `markdownCodeSpan()`, and `markdownFlagSpellings()`, which writes a documented flag's spellings as code spans.
