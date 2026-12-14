import ExcelJS from 'exceljs'
import lockfile from 'proper-lockfile'
import { randomUUID } from 'node:crypto'
import { readFile, readdir, rename, unlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { accountFields } from './public/account-model.js'

const columns = {
  Users: ['id', 'username', 'salt', 'hash', ...Object.keys(accountFields)],
  Entries: ['id', 'userId', 'date', 'project', 'module', 'tasks', 'updatedAt', 'impediments', 'output', 'hours', 'mins', 'commitmentId']
}
const legacyColumnCounts = { Users: [4], Entries: [7, 8, 11] }

async function files(folder) {
  try { return (await readdir(folder)).filter(name => name.endsWith('.json')) }
  catch (error) { if (error.code === 'ENOENT') return []; throw error }
}

async function importLegacy(directory) {
  const book = new ExcelJS.Workbook()
  for (const [name, keys] of Object.entries(columns)) {
    const sheet = book.addWorksheet(name, { views: [{ state: 'frozen', ySplit: 1 }] })
    sheet.columns = keys.map(key => ({ header: key, key, width: key === 'tasks' ? 64 : 32 }))
    sheet.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } }
    sheet.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF173E40' } }
  }
  const accounts = join(directory, 'accounts')
  for (const name of await files(accounts)) {
    const user = JSON.parse(await readFile(join(accounts, name), 'utf8'))
    book.getWorksheet('Users').addRow(columns.Users.map(key => user[key]))
    const folder = join(directory, 'workspaces', user.id, 'entries')
    for (const file of await files(folder)) {
      const entry = JSON.parse(await readFile(join(folder, file), 'utf8'))
      entry.userId = user.id
      book.getWorksheet('Entries').addRow(columns.Entries.map(key => entry[key]))
    }
  }
  return book
}

function rows(book, name) {
  const result = []
  book.getWorksheet(name).eachRow((row, number) => {
    if (number > 1) result.push({ number, value: Object.fromEntries(columns[name].map((key,i) => [key, row.getCell(i+1).value])) })
  })
  return result
}

export async function openStore(directory) {
  const filename = join(directory, 'report-desk.xlsx')
  async function load(upgrade = false) {
    const bytes = await readFile(filename)
    const book = new ExcelJS.Workbook()
    await book.xlsx.load(bytes)
    let upgraded = false
    for (const [name, keys] of Object.entries(columns)) {
      const sheet = book.getWorksheet(name)
      if (upgrade && legacyColumnCounts[name].includes(sheet?.columnCount) &&
          keys.slice(0,sheet.columnCount).every((key,i) => sheet.getCell(1,i+1).value === key)) {
        for (const key of keys.slice(sheet.columnCount)) {
          const column = sheet.getColumn(keys.indexOf(key) + 1)
          column.header = key
          column.width = ['hours','mins'].includes(key) ? 12 : 48
        }
        upgraded = true
      }
      if (!sheet || keys.some((key,i) => sheet.getCell(1,i+1).value !== key)) throw new Error('Invalid workbook headers in ' + name)
    }
    if (upgraded) await persist(book)
    return book
  }
  async function persist(book) {
    const temp = filename + '.' + randomUUID() + '.tmp'
    try {
      await writeFile(temp, await book.xlsx.writeBuffer(), { flag: 'wx', mode: 0o600 })
      await rename(temp, filename)
    } finally { await unlink(temp).catch(() => {}) }
  }
  let queue = Promise.resolve()
  function locked(action) {
    const pending = queue.then(async () => {
      const release = await lockfile.lock(filename, { realpath: false, retries: { retries: 12, minTimeout: 50, maxTimeout: 500 } })
      try { return await action() }
      finally { await release() }
    })
    queue = pending.catch(() => {})
    return pending
  }
  await locked(async () => {
    try { await load(true) }
    catch (e) {
      if (e.code !== 'ENOENT') throw e
      await persist(await importLegacy(directory))
    }
  })
  function update(action) {
    return locked(async () => {
      const book = await load()
      const value = action(book)
      await persist(book)
      return value
    })
  }
  return {
    async account(username) {
      return rows(await load(), 'Users').find(r => r.value.username === username)?.value
    },
    async accountById(userId) {
      return rows(await load(), 'Users').find(r => r.value.id === userId)?.value
    },
    createAccount(account) {
      return update(book => {
        if (rows(book,'Users').some(r => r.value.username === account.username)) throw Object.assign(new Error('Choose another username.'), { status: 409 })
        book.getWorksheet('Users').addRow(columns.Users.map(key => account[key]))
      })
    },
    saveAccountProfile(userId, profile) {
      return update(book => {
        const existing = rows(book, 'Users').find(r => r.value.id === userId)
        if (!existing) throw Object.assign(new Error('Account not found.'), { status: 404 })
        const account = { ...existing.value, ...profile }
        book.getWorksheet('Users').getRow(existing.number).values = columns.Users.map(key => account[key])
        return account
      })
    },
    async entries(userId) {
      return rows(await load(), 'Entries').filter(r => r.value.userId === userId)
        .map(({ value: { userId: owner, ...entry } }) => ({ ...entry, impediments: entry.impediments || '' })).sort((a,b) => b.updatedAt.localeCompare(a.updatedAt))
    },
    saveEntry(userId, id, input) {
      return update(book => {
        const sheet = book.getWorksheet('Entries')
        const entry = { ...input, id: id || randomUUID(), updatedAt: new Date().toISOString() }
        const values = columns.Entries.map(key => key === 'userId' ? userId : entry[key])
        if (id) {
          const existing = rows(book,'Entries').find(r => r.value.userId === userId && r.value.id === id)
          if (!existing) throw Object.assign(new Error('Entry not found.'), { status: 404 })
          sheet.getRow(existing.number).values = values
        } else sheet.addRow(values)
        return entry
      })
    }
  }
}
