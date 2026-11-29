---
"@crustjs/utils": minor
---

`createSearchIndex(entries, itemOf)` in `@crustjs/utils/search` indexes the caller's own entries, each searched by the `SearchItem` that `itemOf` returns for it, and a search returns those entries instead of their positions. `SearchIndex` takes the entry type as a parameter: `SearchIndex<T>`. Ranking and tie-breaking in entry order are unchanged. **Breaking:** replace `createSearchIndex(entries.map(itemOf))` and `entries[at]` with `createSearchIndex(entries, itemOf)` and the returned entries.
