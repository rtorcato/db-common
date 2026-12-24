import { type NodePgDatabase, drizzle } from 'drizzle-orm/node-postgres'
import { Pool, type PoolConfig } from 'pg'
import { pgErrorCode } from './errors.js'

export interface DbHandle<TSchema extends Record<string, unknown>> {
	db: NodePgDatabase<TSchema>
	pool: Pool
}

/**
 * Create a node-postgres pool and a Drizzle instance over it. Accepts a
 * connection string or a `pg` `PoolConfig`. Returns both so the caller can
 * `pool.end()` on shutdown.
 *
 * A dropped connection (restart, failover, network) does not end the process: an
 * idle one is logged and replaced on the next query, and one in use fails its
 * caller's query.
 *
 * ponytail: node-postgres + a single pool covers the common case. Swap drivers
 * (postgres-js, Neon serverless) or expose pool tuning here if an app needs it.
 *
 *   const { db, pool } = createDb(process.env.DATABASE_URL!, schema)
 */
export function createDb<TSchema extends Record<string, unknown> = Record<string, never>>(
	config: string | PoolConfig,
	schema?: TSchema
): DbHandle<TSchema> {
	const pool = new Pool(typeof config === 'string' ? { connectionString: config } : config)
	// Without an 'error' listener either of these ends the process. Idle clients
	// report through the pool; a checked-out one (a transaction) only on itself,
	// where the caller's next query rejects, so there is nothing more to do.
	pool.on('error', (err) => {
		console.error(`db-drizzle: idle connection lost (${pgErrorCode(err) ?? err.name})`)
	})
	pool.on('connect', (client) => {
		client.on('error', () => {})
	})
	return { db: drizzle(pool, { schema }), pool }
}
