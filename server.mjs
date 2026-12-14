import http from 'node:http'
import { readFile, writeFile, mkdir, readdir, rename, unlink } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { resolve, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { templates } from './public/templates.js'
import { accomplishmentProfile, ipcrEmployeeProfile } from './public/account-model.js'
import { authenticate, checkAccountProfile, publicUser, sessionUser } from './auth.mjs'
import { openStore } from './workbook.mjs'
import { exportAccomplishment } from './accomplishment.mjs'
import { checkReview, checkSettings, exportIpcr } from './ipcr.mjs'
import { initialSettings, userCommitments, withSignerDefaults } from './public/ipcr-model.js'

const root = fileURLToPath(new URL('.', import.meta.url))
const directory = resolve(process.env.REPORT_DATA_DIR || join(root, 'data'))
await mkdir(directory, { recursive: true })
const store = await openStore(directory)
const staticFiles = new Map([
  ['/account-model.js', ['public/account-model.js', 'text/javascript']],
  ['/ipcr-model.js', ['public/ipcr-model.js', 'text/javascript']],
  ['/generation.js', ['public/generation.js', 'text/javascript']],
  ['/', ['public/index.html', 'text/html']],
  ['/app.js', ['public/app.js', 'text/javascript']],
  ['/templates.js', ['public/templates.js', 'text/javascript']],
  ['/style.css', ['public/style.css', 'text/css']],
  ['/vue.js', ['node_modules/vue/dist/vue.esm-browser.prod.js', 'text/javascript']]
])
function fail(status, message) {
  throw Object.assign(new Error(message), { status })
}
async function body(req) {
  let size = 0
  const chunks = []
  for await (const chunk of req) {
    size += chunk.length
    if (size > 512000) fail(413, 'Report exceeds 500 KB.')
    chunks.push(chunk)
  }
  try { return JSON.parse(Buffer.concat(chunks).toString()) }
  catch { fail(400, 'Expected a JSON report.') }
}
function validateEntry(record) {
  const entry = {}
  for (const [key, limit] of Object.entries({ date: 10, project: 200, module: 200, tasks: 10000 })) {
    const value = record?.[key]
    if (typeof value !== 'string' || !value.trim() || value.length > limit) fail(400, 'Check the ' + key + ' field.')
    entry[key] = value.trim()
  }
  const date = new Date(entry.date + 'T00:00:00Z')
  if (!/^\d{4}-\d\d-\d\d$/.test(entry.date) || !Number.isFinite(+date) || date.toISOString().slice(0, 10) !== entry.date) fail(400, 'Enter a valid calendar date.')
  const impediments = record.impediments ?? ''
  if (typeof impediments !== 'string' || impediments.length > 10000) fail(400, 'Check the impediments field.')
  const output = record.output ?? ''
  if (typeof output !== 'string' || output.length > 10000) fail(400, 'Check the output field.')
  for (const key of ['hours', 'mins']) {
    const value = record[key]
    if (value == null || value === '') { entry[key] = null; continue }
    const number = typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : value
    if (!Number.isSafeInteger(number) || number < 0 || (key === 'mins' && number > 59)) {
      fail(400, key === 'mins' ? 'Enter whole minutes from 0 to 59.' : 'Enter a nonnegative whole number of hours.')
    }
    entry[key] = number
  }
  const commitmentId = record.commitmentId ?? ''
  if (typeof commitmentId !== 'string' || !/^[\w-]{0,80}$/.test(commitmentId)) fail(400,'Invalid commitment.')
  return { ...entry, commitmentId, output: output.trim(), impediments: impediments.trim() }
}
const server = http.createServer(async (req, res) => {
  res.setHeader('X-Frame-Options', 'DENY')
  res.setHeader('X-Content-Type-Options', 'nosniff')
  function json(status, value) {
    res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
    res.end(JSON.stringify(value))
  }
  try {
    const path = new URL(req.url, 'http://localhost').pathname
    if (req.method === 'GET' && staticFiles.has(path)) {
      const [file, mime] = staticFiles.get(path)
      const content = await readFile(join(root, file))
      res.writeHead(200, { 'Content-Type': mime + '; charset=utf-8' })
      return res.end(content)
    }
    if (!['GET', 'HEAD'].includes(req.method)) {
      if (req.headers['sec-fetch-site'] === 'cross-site' || (req.headers.origin &&
          !['http://' + req.headers.host, 'https://' + req.headers.host].includes(req.headers.origin))) fail(403, 'Same-origin requests required.')
      if (req.headers['content-type']?.split(';')[0] !== 'application/json') fail(415, 'Send application/json.')
    }
    const user = sessionUser(req)
    if (path === '/api/session' && req.method === 'GET') {
      return json(200, { user: user ? publicUser(await store.accountById(user.id)) : null })
    }
    const auth = /^\/api\/(register|login|logout)$/.exec(path)
    if (auth && req.method === 'POST') return json(200, await authenticate(auth[1], req, res, await body(req), store))
    if (!user) fail(401, 'Sign in to access your workspace.')
    if (path === '/api/account' && req.method === 'PUT') {
      const profile = checkAccountProfile(await body(req))
      return json(200, { user: publicUser(await store.saveAccountProfile(user.id, profile)) })
    }
    if (path === '/api/ipcr-settings') {
      const folder = join(directory,'workspaces',user.id)
      const file = join(folder,'ipcr-settings.json')
      if (req.method === 'GET') {
        try {
          const settings = JSON.parse(await readFile(file,'utf8'))
          return json(200,{ ...settings, commitments:userCommitments(settings.commitments), profile: withSignerDefaults(settings.profile) })
        }
        catch(e) { if(e.code==='ENOENT') return json(200,initialSettings()); throw e }
      }
      if (req.method === 'PUT') {
        const settings=checkSettings(await body(req))
        await mkdir(folder,{recursive:true})
        const temp=file+'.'+randomUUID()+'.tmp'
        try { await writeFile(temp,JSON.stringify(settings)); await rename(temp,file) }
        finally { await unlink(temp).catch(()=>{}) }
        return json(200,settings)
      }
    }
    if(path==='/api/exports/ipcr' && req.method==='POST') {
      const input = await body(req)
      const [account, entries] = await Promise.all([store.accountById(user.id), store.entries(user.id)])
      if (!account) fail(401, 'Sign in to access your workspace.')
      const profile = { ...ipcrEmployeeProfile(account), ...input?.profile }
      const review=checkReview({ ...input, profile },entries,true)
      const bytes=await exportIpcr(review)
      res.writeHead(200,{'Content-Type':'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Content-Disposition':'attachment; filename="IPCR_'+review.range.from+'_'+review.range.to+'.xlsx"','Cache-Control':'no-store'})
      return res.end(bytes)
    }
    if (path === '/api/exports/accomplishment' && req.method === 'POST') {
      const input = await body(req)
      const [account, entries] = await Promise.all([store.accountById(user.id), store.entries(user.id)])
      if (!account) fail(401, 'Sign in to access your workspace.')
      const options = { ...accomplishmentProfile(account), ...input }
      const bytes = await exportAccomplishment(entries, options)
      res.writeHead(200, { 'Content-Type': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        'Content-Disposition': 'attachment; filename="AR_' + options.from + '_' + options.to + '.docx"', 'Cache-Control': 'no-store' })
      return res.end(bytes)
    }
    if (req.method === 'GET' && path === '/api/templates') return json(200, templates)
    const match = /^\/api\/(reports|entries)(?:\/([0-9a-f-]{36}))?$/.exec(path)
    if (!match) fail(404, 'Resource not found.')
    const [, collection, id] = match
    if (collection === 'entries') {
      if (req.method === 'GET') {
        const entries = await store.entries(user.id)
        if (!id) return json(200, entries)
        const entry = entries.find(record => record.id === id)
        if (!entry) fail(404, 'Entry not found.')
        return json(200, entry)
      }
      if ((req.method === 'POST' && !id) || (req.method === 'PUT' && id)) {
        return json(id ? 200 : 201, await store.saveEntry(user.id, id, validateEntry(await body(req))))
      }
      fail(405, 'Method unavailable for this resource.')
    }
    const folder = join(directory, 'workspaces', user.id, collection)
    await mkdir(folder, { recursive: true })
    const file = key => join(folder, key + '.json')
    const load = async name => JSON.parse(await readFile(name, 'utf8'))
    if (req.method === 'GET') {
      if (id) return json(200, await load(file(id)))
      const files = (await readdir(folder)).filter(name => name.endsWith('.json'))
      const records = await Promise.all(files.map(name => load(join(folder, name))))
      return json(200, records.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)))
    }
    res.setHeader('Allow', 'GET')
    fail(405, 'Reports are export-only. Download the completed document instead.')
  } catch (err) {
    if (['EBUSY','EPERM','ELOCKED'].includes(err.code)) return json(503, { error: 'Storage is busy. Close the workbook in Excel and try again.' })
    const status = err.status || (err.code === 'ENOENT' ? 404 : 500)
    json(status, { error: err.status ? err.message : status === 404 ? 'Resource not found.' : 'Unable to access report storage.' })
  }
})
server.listen(Number(process.env.PORT || 5173), '127.0.0.1', () => console.log('Report Desk at http://127.0.0.1:' + server.address().port))
