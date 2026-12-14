import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import ExcelJS from 'exceljs'
import { publicUser } from '../auth.mjs'
import { openStore } from '../workbook.mjs'

test('existing workbooks gain editable account profiles and keep credentials and work logs', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'report-desk-profile-'))
  t.after(() => rm(directory, { recursive: true }))
  const credentials = { id: 'owner', username: 'alex', salt: 'example salt', hash: 'example hash' }
  const work = { id: 'work', userId: credentials.id, date: '2026-12-01', project: 'Example',
    module: 'Reports', tasks: 'Review the export', updatedAt: '2026-12-01T00:00:00.000Z' }
  const book = new ExcelJS.Workbook()
  const users = book.addWorksheet('Users')
  users.addRow(Object.keys(credentials))
  users.addRow(Object.values(credentials))
  const entries = book.addWorksheet('Entries')
  entries.addRow(Object.keys(work))
  entries.addRow(Object.values(work))
  await book.xlsx.writeFile(join(directory, 'report-desk.xlsx'))

  const store = await openStore(directory)
  assert.deepEqual(publicUser(await store.account('alex')), {
    id: 'owner', username: 'alex', fullName: '', position: '', department: ''
  })
  const profile = { fullName: 'Alex Cruz', position: 'Systems Analyst', department: 'Research & Statistics' }
  await store.saveAccountProfile(credentials.id, profile)
  const reopened = await openStore(directory)
  const account = await reopened.accountById(credentials.id)
  assert.deepEqual(account, { ...credentials, ...profile })
  assert.deepEqual(publicUser(account), { id: 'owner', username: 'alex', ...profile })
  assert.equal((await reopened.entries(credentials.id))[0].tasks, work.tasks)
})
