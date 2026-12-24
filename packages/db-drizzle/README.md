<!-- brand-kit:banner:start -->
<picture>
  <source media="(max-width: 640px)" srcset="https://raw.githubusercontent.com/rtorcato/db-common/main/brand/banner-mobile.png">
  <img src="https://raw.githubusercontent.com/rtorcato/db-common/main/brand/banner.png" alt="Shared, tree-shakeable TypeScript database utilities for Node projects." width="1600">
</picture>
<!-- brand-kit:banner:end -->

# db-drizzle

> Drizzle ORM adapters for [`db-common`](../../README.md) shapes — Postgres.

[<img src="https://cdn.buymeacoffee.com/buttons/v2/default-yellow.png" alt="Buy me a coffee" height="40">](https://buymeacoffee.com/rtorcato)

Maps db-common's plain shapes (`where`, `orderBy`, `paginate`, `cursorPaginate`)
into Drizzle query fragments. `db-common` stays driver-agnostic; this package is
where Drizzle lives.

```bash
pnpm add @rtorcato/db-drizzle drizzle-orm  # + pg for ./connection, drizzle-kit for ./config
```

| Peer dependency | Version    | Needed for                                  |
| --------------- | ---------- | ------------------------------------------- |
| `drizzle-orm`   | `^0.45.2`  | everything (required)                       |
| `pg`            | `^8.13.0`  | `./connection` (optional)                   |
| `drizzle-kit`   | `^0.31.10` | `./config` (optional)                       |

Full guide with an example per adapter: <https://docs.torcato.dev/db-common/docs/guides/drizzle/>.

## Adapters

```ts
import { allow, orderBy, paginate, where } from '@rtorcato/db-common'
import { toDrizzleOrderBy, toDrizzleWhere, withPage } from '@rtorcato/db-drizzle'

const cols = { status: users.status, age: users.age, name: users.name }

let conds = where({ status: 'active', age: { gte: 18 } })
conds = allow(conds, ['status', 'age']) // allowlist query-string columns first

const rows = await withPage(
  db
    .select()
    .from(users)
    .where(toDrizzleWhere(conds, cols))
    .orderBy(...toDrizzleOrderBy(orderBy('name'), cols)),
  paginate({ page: 2, size: 25 })
)
```

- `toDrizzleWhere(Condition[], cols)` → `SQL | undefined` (`eq`/`ne` on `null`
  become `IS NULL`/`IS NOT NULL`; `in`/`notIn` → `inArray`/`notInArray`, which
  throw at build time on a non-array value, like `between` does on a bad value;
  `between` takes a `[min, max]` pair; `ilike` is Postgres-only).
- `toDrizzleValues(BulkInsertShape, cols)` → row objects for `.values()` (from
  `pickMany`; `cols` keys must be the table's property names).
- `toDrizzleOnConflict(OnConflict, cols)` → `{ target, set }` for
  `.onConflictDoUpdate()`; throws on an empty `set` (use `.onConflictDoNothing()`).
- `toDrizzleOrderBy(Sort[], cols)` → `SQL[]` for `.orderBy(...)`.
- `withPage(qb, Page)` → `qb.limit().offset()`.
- `toDrizzleCursor(CursorQuery, cols)` → `{ limit, where, orderBy }` (applies
  keyset pagination).

- `pgErrorCode(err)` → the Postgres SQLSTATE (`'23505'`, ...) of a failed query,
  or `undefined`. Reads `err.code`, then `err.cause.code` (where Drizzle puts the
  driver error), for node-postgres and PGlite alike. `isUniqueViolation`,
  `isForeignKeyViolation`, `isNotNullViolation` and `isCheckViolation` are
  shortcuts for `23505`, `23503`, `23502` and `23514`.

A `cols` map resolves db-common's string column names to real Drizzle columns;
unknown names throw. Allowlist with db-common's `allow()` first.

## Postgres helpers (subpath exports)

```ts
import { createDb } from '@rtorcato/db-drizzle/connection' // needs `pg`
import { pgConfig } from '@rtorcato/db-drizzle/config'      // needs `drizzle-kit`
import { id, timestamps } from '@rtorcato/db-drizzle'       // column conventions
```

- `createDb(url | PoolConfig, schema?)` → `{ db, pool }` (node-postgres). A
  dropped connection does not end the process: the pool logs it and opens a new
  one on the next query.
- `pgConfig({ schema, url, out? })` → a `drizzle.config.ts` default.
- `id()`, `timestamps()` → reusable `pgTable` column conventions.
