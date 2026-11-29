import 'server-only'

import { createCipheriv, createDecipheriv, createHash, randomBytes, randomUUID } from 'node:crypto'
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import type { OjvConnection } from './connection'
import { checkMockOjvSession, expireMockOjvSession, OjvConnectorError, signInToMockOjv } from './connector'
import fixture from './mock-credentials.json'

type Identity = { id: string; officeId: number }
type Credentials = typeof fixture
type SavedAccount = { credentials: Credentials; rejected: boolean }

const store = join(process.cwd(), 'tmp', 'ojv-mock-accounts')
const runtime = globalThis as typeof globalThis & {
  ojvMockTokens?: Map<string, string>
  ojvMockOperations?: Map<string, Promise<unknown>>
}
const tokens = runtime.ojvMockTokens ??= new Map()
const operations = runtime.ojvMockOperations ??= new Map()

function accountKey(user: Identity) {
  return createHash('sha256').update(JSON.stringify([user.officeId, user.id])).digest('hex')
}

function missingFile(error: unknown) {
  return (error as NodeJS.ErrnoException).code === 'ENOENT'
}

function encryptionKey() {
  const path = join(store, 'mock.key')
  try {
    return readFileSync(path)
  } catch (error) {
    if (!missingFile(error)) throw error
  }
  mkdirSync(store, { recursive: true })
  try {
    writeFileSync(path, randomBytes(32), { mode: 0o600, flag: 'wx' })
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
  }
  return readFileSync(path)
}

function accountPath(key: string) {
  return join(store, `${key}.bin`)
}

function readAccount(key: string): SavedAccount | null {
  let data: Buffer
  try {
    data = readFileSync(accountPath(key))
  } catch (error) {
    if (missingFile(error)) return null
    throw error
  }
  const cipher = createDecipheriv('aes-256-gcm', encryptionKey(), data.subarray(0, 12))
  cipher.setAAD(Buffer.from(key))
  cipher.setAuthTag(data.subarray(12, 28))
  return JSON.parse(Buffer.concat([cipher.update(data.subarray(28)), cipher.final()]).toString('utf8'))
}

function saveAccount(key: string, account: SavedAccount) {
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', encryptionKey(), iv)
  cipher.setAAD(Buffer.from(key))
  const encrypted = Buffer.concat([cipher.update(JSON.stringify(account)), cipher.final()])
  const path = accountPath(key)
  const temp = `${path}.${randomUUID()}.tmp`
  try {
    writeFileSync(temp, Buffer.concat([iv, cipher.getAuthTag(), encrypted]), { mode: 0o600, flag: 'wx' })
    renameSync(temp, path)
  } finally {
    rmSync(temp, { force: true })
  }
}

async function forAccount<T>(user: Identity, work: (key: string) => Promise<T>) {
  const key = accountKey(user)
  const result = (operations.get(key) ?? Promise.resolve()).catch(() => undefined).then(() => work(key))
  operations.set(key, result)
  try {
    return await result
  } finally {
    if (operations.get(key) === result) operations.delete(key)
  }
}

function connection(status: OjvConnection['status'], account?: SavedAccount): OjvConnection {
  return { status, ...(account && { maskedRut: `••••${account.credentials.rut.slice(-4)}` }) }
}

function isDenied(error: unknown) {
  return error instanceof OjvConnectorError && error.status === 401
}

async function login(key: string, account: SavedAccount) {
  try {
    const token = await signInToMockOjv(account.credentials)
    tokens.set(key, token)
    return token
  } catch (error) {
    if (isDenied(error)) saveAccount(key, { ...account, rejected: true })
    throw error
  }
}

export function connectOjvMock(user: Identity) {
  return forAccount(user, async key => {
    const account = readAccount(key)
    if (!account) return connection('unconfigured')
    if (account.rejected) return connection('rejected', account)
    try {
      const token = tokens.get(key)
      if (token) {
        try {
          await checkMockOjvSession(token)
          return connection('connected', account)
        } catch (error) {
          if (!isDenied(error)) throw error
          tokens.delete(key)
        }
      }
      await login(key, account)
      return connection('connected', account)
    } catch (error) {
      if (!(error instanceof OjvConnectorError)) throw error
      return connection(isDenied(error) ? 'rejected' : 'unavailable', account)
    }
  })
}

export function updateOjvMockAccount(user: Identity, credentials: Credentials) {
  return forAccount(user, async key => {
    // The development connector accepts only the published synthetic fixture.
    if (credentials.rut !== fixture.rut || credentials.password !== fixture.password) {
      throw new OjvConnectorError(401)
    }
    const token = await signInToMockOjv(credentials)
    const oldToken = tokens.get(key)
    const account = { credentials, rejected: false }
    try {
      saveAccount(key, account)
    } catch (error) {
      await expireMockOjvSession(token).catch(() => undefined)
      throw error
    }
    tokens.set(key, token)
    if (oldToken) await expireMockOjvSession(oldToken).catch(() => undefined)
    return connection('connected', account)
  })
}

export function removeOjvMockAccount(user: Identity) {
  return forAccount(user, async key => {
    rmSync(accountPath(key), { force: true })
    const token = tokens.get(key)
    tokens.delete(key)
    if (token) await expireMockOjvSession(token).catch(() => undefined)
    return connection('unconfigured')
  })
}

export function simulateOjvMockExpiry(user: Identity) {
  return forAccount(user, async key => {
    const token = tokens.get(key)
    if (token) await expireMockOjvSession(token)
  })
}

function sessionFor(user: Identity, deniedToken?: string) {
  return forAccount(user, async key => {
    const account = readAccount(key)
    if (!account || account.rejected) throw new OjvConnectorError(401)
    const token = tokens.get(key)
    if (token && token !== deniedToken) return token
    tokens.delete(key)
    return login(key, account)
  })
}

export async function withOjvMockSession<T>(
  user: Identity,
  run: (token: string) => Promise<T>,
  afterReconnect: (token: string) => Promise<T> = run,
) {
  const token = await sessionFor(user)
  try {
    return await run(token)
  } catch (error) {
    if (!isDenied(error)) throw error
    return afterReconnect(await sessionFor(user, token))
  }
}
