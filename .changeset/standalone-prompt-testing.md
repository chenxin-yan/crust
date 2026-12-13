---
"@crustjs/prompts": minor
"@crustjs/testing": minor
---

**Breaking:** Import `createPromptIO`, `encodeKey`, `renderPrompt` and the types `Key`, `NamedKey`, `PromptTestIO` and `RenderedPrompt` from `@crustjs/prompts/testing` instead of `@crustjs/testing/interactive`. Install `@crustjs/prompts` directly to use these helpers without Core. Keep importing `runInteractive`, `InteractiveKey` and `InteractiveRun` from `@crustjs/testing/interactive`.
