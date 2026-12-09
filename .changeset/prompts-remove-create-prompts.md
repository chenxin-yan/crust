---
"@crustjs/prompts": minor
---

**Breaking:** `createPrompts()`, `CreatePromptsOptions` and `PromptsInstance` are removed. To share a theme, keep the overrides in one object and pass it as `theme` to each prompt that takes one: `const shared = { prefix: magenta }; await input({ message, theme: shared });`. Where a call also passed its own `theme`, merge the two: `theme: { ...shared, ...overrides }`. The object is read at each call rather than copied once, so do not change it between prompts. A custom prompt passes the same object as `theme` to `runPrompt()` and receives the resolved theme as the last argument of `render`, `renderSubmitted` and `renderCancelled`. Where you read `prompts.theme` outside a prompt, use `{ ...defaultTheme, ...theme }`.
