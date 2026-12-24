import { type AddressInfo, type Server, type Socket, connect, createServer } from 'node:net'
import { PGlite } from '@electric-sql/pglite'
import { PGLiteSocketServer } from '@electric-sql/pglite-socket'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { createDb } from './connection.js'

// A TCP proxy in front of PGlite, so a test can cut the connection the way a
// server restart or a network drop does.
let pglite: PGlite
let server: PGLiteSocketServer
let proxy: Server
let connectionString: string
const sockets = new Set<Socket>()

const drop = () => {
	for (const socket of sockets) socket.destroy()
	sockets.clear()
}

beforeAll(async () => {
	pglite = await PGlite.create()
	server = new PGLiteSocketServer({ db: pglite, host: '127.0.0.1', port: 0, maxConnections: 5 })
	await server.start()
	const [host, port] = server.getServerConn().split(':')
	proxy = createServer((client) => {
		const upstream = connect(Number(port), host)
		sockets.add(client).add(upstream)
		client.on('error', () => {}).pipe(upstream)
		upstream.on('error', () => {}).pipe(client)
		client.on('close', () => upstream.destroy())
	})
	await new Promise<void>((resolve) => proxy.listen(0, '127.0.0.1', resolve))
	const { port: proxyPort } = proxy.address() as AddressInfo
	connectionString = `postgres://postgres@127.0.0.1:${proxyPort}/postgres`
})

afterEach(() => {
	vi.restoreAllMocks()
})

afterAll(async () => {
	drop()
	proxy?.close()
	await server?.stop()
	await pglite?.close()
})

describe('createDb connection loss', () => {
	it('logs a dropped idle connection and reconnects on the next query', async () => {
		const log = vi.spyOn(console, 'error').mockImplementation(() => {})
		const { pool } = createDb(connectionString)
		await pool.query('SELECT 1')

		drop()
		await vi.waitFor(() => expect(pool.totalCount).toBe(0))

		expect(log).toHaveBeenCalledExactlyOnceWith('db-drizzle: idle connection lost (Error)')
		expect((await pool.query('SELECT 1 AS one')).rows).toEqual([{ one: 1 }])
		await pool.end()
	})

	it('survives a drop while a connection is checked out, as in a transaction', async () => {
		const { pool } = createDb(connectionString)
		const client = await pool.connect()
		await client.query('SELECT 1')

		const ended = new Promise((resolve) => client.once('end', resolve))
		drop()
		await ended

		await expect(client.query('SELECT 1')).rejects.toThrow()
		client.release(true)
		await pool.end()
	})

	it('logs the SQLSTATE when the server sends one', () => {
		const log = vi.spyOn(console, 'error').mockImplementation(() => {})
		const { pool } = createDb(connectionString)

		pool.emit('error', Object.assign(new Error('secret detail'), { code: '57P01' }))

		expect(log).toHaveBeenCalledExactlyOnceWith('db-drizzle: idle connection lost (57P01)')
	})
})
