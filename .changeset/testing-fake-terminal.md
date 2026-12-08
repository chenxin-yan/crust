---
"@crustjs/testing": minor
"@crustjs/prompts": minor
---

**Breaking:** `@crustjs/prompts/testing` is removed. Import `createPromptIO`, `renderPrompt`, `encodeKey` and the types `Key`, `NamedKey`, `PromptTestIO`, `RenderedPrompt` from `@crustjs/testing/interactive`, and install `@crustjs/testing` (which needs `@crustjs/core`) to test a custom prompt. `@crustjs/testing/interactive` no longer needs `@crustjs/prompts`.
