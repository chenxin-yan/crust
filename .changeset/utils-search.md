---
"@crustjs/utils": minor
---

`@crustjs/utils/search` exports `createSearchIndex(entries, itemOf)`, the word ranking behind `search()` in `@crustjs/extensions` and `search_tools` in `@crustjs/mcp`. It indexes the caller's own entries, each searched by the item `itemOf` returns for it, which gives its texts in three weight classes (`names`, `descriptions`, `details`); the returned `SearchIndex<T>` takes a query and a limit and returns the best-matching entries themselves, best first, ties in entry order, and none for a limit below 1. A word counts more the fewer items it matches, and a match counts more in a short field than in a long one. `commandSearchItem(path, command)` builds the item of a command from its path, name, aliases, description, arguments, and the flags no Extension declares.
