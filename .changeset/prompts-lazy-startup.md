---
"@crustjs/prompts": patch
---

Importing `@crustjs/prompts` no longer slows down commands that never prompt: the grapheme segmenter and `node:readline` load when a prompt first needs them, and an unused default theme drops from a bundle. A built CLI that imports a prompt starts about 97 M instructions faster on Node and 27 M on Bun.
