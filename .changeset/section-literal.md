---
"@crustjs/core": minor
"@crustjs/utils": minor
"@crustjs/man": patch
"@crustjs/skills": patch
"@crustjs/extensions": patch
"@crustjs/completion": patch
---

A documentation section takes `literal: true` when its body is preformatted lines, such as commands to copy. Help prints it line by line as every section; a man page shows it as a literal display (`.Bd -literal -offset indent`), and generated skills and `--llms` as a fenced code block whose fence is longer than any run of backticks in the body, so no renderer reflows the lines or reads `# …` as a heading. A merged section is literal when any part is. `completion()`'s `Setup` section is literal and no longer limited to help, so man pages, skills and `--llms` show the line to add for each shell too. `@crustjs/utils/markdown` exports `markdownCodeBlock()`. A man page also reads a CRLF line ending in a body as one line break, where the CR used to become a space at the end of the line.
