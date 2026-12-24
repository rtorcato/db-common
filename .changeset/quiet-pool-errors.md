---
'@rtorcato/db-drizzle': patch
---

`createDb` no longer lets a dropped Postgres connection (restart, failover, network) end the process. A lost idle connection is logged and replaced on the next query; one lost while checked out, as in a transaction, fails the caller's query.
