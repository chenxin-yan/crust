---
"@crustjs/extensions": patch
---

`updateNotifier()` styles its notice for stderr, where it is written: the notice keeps its colors when stdout is piped (`my-cli | jq`) and stderr is a terminal.
