---
'@rtorcato/db-drizzle': patch
---

`pgErrorCode` no longer returns five-character Node system codes such as `EPIPE`, `EPERM` or `EBUSY` as if they were SQLSTATEs.
