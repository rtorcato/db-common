// Postgres SQLSTATE codes for the constraint violations apps usually map to an
// HTTP status. https://www.postgresql.org/docs/current/errcodes-appendix.html
const NOT_NULL_VIOLATION = '23502'
const FOREIGN_KEY_VIOLATION = '23503'
const UNIQUE_VIOLATION = '23505'
const CHECK_VIOLATION = '23514'

// A SQLSTATE is exactly five digits or uppercase letters. Some Node system codes
// fit that too (`EPIPE`, `EPERM`, `EBUSY`, `E2BIG`), so reject them: no Postgres
// code is `E` plus four letters.
const SQLSTATE = /^(?!E[A-Z]{4}$|E2BIG$)[0-9A-Z]{5}$/

// Drizzle nests the driver error one level down; allow a few more for apps that
// wrap it again, and stop there so a cyclic `cause` can't loop.
const MAX_DEPTH = 5

/**
 * Read the Postgres SQLSTATE (`23505`, `23503`, ...) from a database error, or
 * `undefined` when `err` carries none. Drizzle wraps the driver error, so the
 * code is on `err.cause.code` for a `DrizzleQueryError` and on `err.code` for a
 * raw driver error; both node-postgres and PGlite are covered. Walks `cause`
 * a few levels deep.
 *
 *   try { await db.insert(users).values(row) }
 *   catch (err) { if (pgErrorCode(err) === '23505') return conflict() }
 */
export function pgErrorCode(err: unknown): string | undefined {
	let current = err
	for (let depth = 0; depth < MAX_DEPTH; depth++) {
		if (typeof current !== 'object' || current === null) return undefined
		const { code, cause } = current as { code?: unknown; cause?: unknown }
		if (typeof code === 'string' && SQLSTATE.test(code)) return code
		current = cause
	}
	return undefined
}

/** `true` when `err` is a unique-constraint violation (SQLSTATE `23505`). */
export function isUniqueViolation(err: unknown): boolean {
	return pgErrorCode(err) === UNIQUE_VIOLATION
}

/** `true` when `err` is a foreign-key violation (SQLSTATE `23503`). */
export function isForeignKeyViolation(err: unknown): boolean {
	return pgErrorCode(err) === FOREIGN_KEY_VIOLATION
}

/** `true` when `err` is a not-null violation (SQLSTATE `23502`). */
export function isNotNullViolation(err: unknown): boolean {
	return pgErrorCode(err) === NOT_NULL_VIOLATION
}

/** `true` when `err` is a check-constraint violation (SQLSTATE `23514`). */
export function isCheckViolation(err: unknown): boolean {
	return pgErrorCode(err) === CHECK_VIOLATION
}
