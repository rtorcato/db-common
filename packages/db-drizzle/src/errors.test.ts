import { PGlite } from '@electric-sql/pglite'
import { PGLiteSocketServer } from '@electric-sql/pglite-socket'
import { sql } from 'drizzle-orm'
import { drizzle as drizzleNodePg } from 'drizzle-orm/node-postgres'
import { drizzle as drizzlePglite } from 'drizzle-orm/pglite'
import pg from 'pg'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import {
	isCheckViolation,
	isForeignKeyViolation,
	isNotNullViolation,
	isUniqueViolation,
	pgErrorCode,
} from './errors.js'

const SCHEMA = `
	CREATE TABLE parents (id integer PRIMARY KEY, email text UNIQUE);
	CREATE TABLE children (
		id integer PRIMARY KEY,
		parent_id integer REFERENCES parents (id),
		name text NOT NULL,
		age integer CHECK (age >= 0)
	);
	INSERT INTO parents (id, email) VALUES (1, 'a@example.com');
`

// The same statements run against both drivers, each wrapped by Drizzle.
const violations = {
	unique: "INSERT INTO parents (id, email) VALUES (2, 'a@example.com')",
	foreignKey: "INSERT INTO children (id, parent_id, name) VALUES (1, 99, 'x')",
	notNull: 'INSERT INTO children (id, parent_id, name) VALUES (2, 1, NULL)',
	check: "INSERT INTO children (id, parent_id, name, age) VALUES (3, 1, 'x', -1)",
}

type Run = (statement: string) => Promise<unknown>

/** Run a statement that must fail and hand back the error Drizzle throws. */
async function caught(run: Run, statement: string): Promise<unknown> {
	try {
		await run(statement)
	} catch (err) {
		return err
	}
	throw new Error(`expected a database error from: ${statement}`)
}

function suite(name: string, run: () => Run) {
	describe(`${name} (through Drizzle)`, () => {
		it('reads the SQLSTATE of each violation', async () => {
			expect(pgErrorCode(await caught(run(), violations.unique))).toBe('23505')
			expect(pgErrorCode(await caught(run(), violations.foreignKey))).toBe('23503')
			expect(pgErrorCode(await caught(run(), violations.notNull))).toBe('23502')
			expect(pgErrorCode(await caught(run(), violations.check))).toBe('23514')
		})

		it('matches only its own predicate', async () => {
			const unique = await caught(run(), violations.unique)
			expect(isUniqueViolation(unique)).toBe(true)
			expect(isForeignKeyViolation(unique)).toBe(false)
			expect(isNotNullViolation(unique)).toBe(false)
			expect(isCheckViolation(unique)).toBe(false)

			expect(isForeignKeyViolation(await caught(run(), violations.foreignKey))).toBe(true)
			expect(isNotNullViolation(await caught(run(), violations.notNull))).toBe(true)
			expect(isCheckViolation(await caught(run(), violations.check))).toBe(true)
		})

		it('reads the code from the error cause, not the Drizzle wrapper', async () => {
			const err = await caught(run(), violations.unique)
			expect((err as { code?: unknown }).code).toBeUndefined()
			expect((err as { cause?: { code?: unknown } }).cause?.code).toBe('23505')
		})

		it('has no code for a syntax error that is not a constraint violation', async () => {
			expect(pgErrorCode(await caught(run(), 'SELEC 1'))).toBe('42601')
			expect(isUniqueViolation(await caught(run(), 'SELEC 1'))).toBe(false)
		})
	})
}

let pglite: PGlite
let server: PGLiteSocketServer
let connectionString: string

beforeAll(async () => {
	pglite = await PGlite.create()
	await pglite.exec(SCHEMA)
	server = new PGLiteSocketServer({ db: pglite, host: '127.0.0.1', port: 0, maxConnections: 1 })
	await server.start()
	connectionString = `postgres://postgres@${server.getServerConn()}/postgres`
})

afterAll(async () => {
	await server?.stop()
	await pglite?.close()
})

suite('PGlite', () => {
	const db = drizzlePglite(pglite)
	return (statement) => db.execute(sql.raw(statement))
})

// PGlite's socket server drops a connection after a failed query, so each
// statement gets its own short-lived `pg` client.
suite('node-postgres', () => async (statement) => {
	const client = new pg.Client({ connectionString })
	await client.connect()
	try {
		return await drizzleNodePg(client).execute(sql.raw(statement))
	} finally {
		await client.end().catch(() => {})
	}
})

describe('pgErrorCode', () => {
	it('reads a code from a raw driver error', () => {
		expect(pgErrorCode(Object.assign(new Error('dup'), { code: '23505' }))).toBe('23505')
	})

	it('walks nested causes', () => {
		const inner = Object.assign(new Error('fk'), { code: '23503' })
		const outer = new Error('outer', { cause: new Error('middle', { cause: inner }) })
		expect(pgErrorCode(outer)).toBe('23503')
	})

	it('prefers the outermost code', () => {
		const err = Object.assign(new Error('outer', { cause: { code: '23503' } }), { code: '23505' })
		expect(pgErrorCode(err)).toBe('23505')
	})

	it('ignores codes that are not a SQLSTATE', () => {
		expect(
			pgErrorCode(Object.assign(new Error('refused'), { code: 'ECONNREFUSED' }))
		).toBeUndefined()
		expect(pgErrorCode({ code: 23505 })).toBeUndefined()
		expect(pgErrorCode({ code: '23505x' })).toBeUndefined()
		expect(pgErrorCode({ code: '2350a' })).toBeUndefined()
	})

	it('ignores five-character Node system codes', () => {
		for (const code of ['EPIPE', 'EPERM', 'EBUSY', 'E2BIG']) {
			expect(pgErrorCode(Object.assign(new Error(code), { code }))).toBeUndefined()
		}
		expect(pgErrorCode({ code: 'EPIPE', cause: { code: '23505' } })).toBe('23505')
	})

	it('returns undefined for non-errors and errors without a code', () => {
		for (const value of [undefined, null, 'boom', 42, {}, new Error('plain')]) {
			expect(pgErrorCode(value)).toBeUndefined()
		}
	})

	it('survives a cyclic cause', () => {
		const err: { cause?: unknown } = {}
		err.cause = err
		expect(pgErrorCode(err)).toBeUndefined()
	})
})
