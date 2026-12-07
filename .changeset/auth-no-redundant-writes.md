---
"@crustjs/auth": patch
---

Logins that start at the same time on a new credentials file no longer rewrite the file once each: only the first creates it, and the others read it.
