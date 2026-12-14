import { randomBytes, randomUUID, scrypt, timingSafeEqual } from 'node:crypto'
import { promisify } from 'node:util'
import { accountFields, accountProfile } from './public/account-model.js'

const derive = promisify(scrypt)
const ttl = 8 * 60 * 60 * 1000
const sessions = new Map()
const attempts = new Map()
const fallbackSalt = randomBytes(16).toString('hex')
function reject(status, message) {
  throw Object.assign(new Error(message), { status })
}
function token(req) {
  return /(?:^|;\s*)desk_session=([a-f0-9]{64})(?:;|$)/.exec(req.headers.cookie || '')?.[1]
}
export function sessionUser(req) {
  const session = sessions.get(token(req))
  return session?.expires > Date.now() ? session.user : null
}
export function publicUser(account) {
  return account ? { id: account.id, username: account.username, ...accountProfile(account) } : null
}
export function checkAccountProfile(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) reject(400, 'Enter a valid account profile.')
  const profile = {}
  for (const [key, label] of Object.entries(accountFields)) {
    const value = input[key] === undefined ? '' : input[key]
    if (typeof value !== 'string' || value.length > 200 || /[\p{Cc}\u2028\u2029]/u.test(value)) {
      reject(400, label + ' must be a single line of up to 200 characters.')
    }
    profile[key] = value.trim()
  }
  return profile
}
setInterval(() => {
  for (const store of [sessions, attempts]) {
    for (const [key, item] of store) if (item.expires <= Date.now()) store.delete(key)
  }
}, 60000).unref()

export async function authenticate(action, req, res, input, store) {
  const cookieOptions = '; HttpOnly; SameSite=Strict; Path=/' + (process.env.NODE_ENV === 'production' ? '; Secure' : '')
  if (action === 'logout') {
    sessions.delete(token(req))
    res.setHeader('Set-Cookie', 'desk_session=; Max-Age=0' + cookieOptions)
    return { user: null }
  }
  const key = req.socket.remoteAddress
  let bucket = attempts.get(key)
  if (!bucket || bucket.expires <= Date.now()) {
    bucket = { count: 0, expires: Date.now() + 60000 }
    attempts.set(key, bucket)
  }
  if (++bucket.count > 12) reject(429, 'Too many attempts. Try again in a minute.')
  const username = typeof input?.username === 'string' ? input.username.trim().toLowerCase() : ''
  const password = input?.password
  if (!/^[a-z0-9_-]{3,40}$/.test(username) || typeof password !== 'string' || password.length > 256) {
    reject(400, 'Use a 3–40 character username with letters, numbers, underscores, or hyphens and a password up to 256 characters.')
  }
  let account
  if (action === 'register') {
    if (password.length < 15) reject(400, 'Choose a password of at least 15 characters.')
    const profile = checkAccountProfile(input)
    const salt = randomBytes(16).toString('hex')
    const hash = await derive(password, salt, 32, { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 })
    account = { id: randomUUID(), username, salt, hash: hash.toString('hex'), ...profile }
    await store.createAccount(account)
  } else {
    account = await store.account(username)
    const hash = await derive(password, account?.salt || fallbackSalt, 32, { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 })
    if (!account || !timingSafeEqual(hash, Buffer.from(account.hash, 'hex'))) reject(401, 'Incorrect username or password.')
  }
  const user = { id: account.id, username }
  const fresh = randomBytes(32).toString('hex')
  sessions.delete(token(req))
  sessions.set(fresh, { user, expires: Date.now() + ttl })
  res.setHeader('Set-Cookie', 'desk_session=' + fresh + '; Max-Age=' + ttl / 1000 + cookieOptions)
  return { user: publicUser(account) }
}
