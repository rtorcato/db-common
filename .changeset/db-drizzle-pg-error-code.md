---
"@rtorcato/db-drizzle": minor
---

Add `pgErrorCode(err)` to read the Postgres SQLSTATE from a Drizzle error (`err.code`, then `err.cause.code`), plus `isUniqueViolation`, `isForeignKeyViolation`, `isNotNullViolation` and `isCheckViolation`. Works for node-postgres and PGlite alike.
