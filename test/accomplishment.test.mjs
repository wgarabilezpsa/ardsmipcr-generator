import test from 'node:test'
import assert from 'node:assert/strict'
import JSZip from 'jszip'
import { exportAccomplishment } from '../accomplishment.mjs'

test('AR combines duplicate outputs, orders dated tasks, and includes every entry in the time totals', async () => {
  const activity = { project: 'Report Desk', module: 'Exports', output: 'Updated Word form' }
  const entries = [
    { ...activity, date: '2026-12-10', tasks: 'Check the final report', mins: 40 },
    { ...activity, date: '2026-12-02', tasks: 'Fix Qty & Remarks\r\nCheck <output>', hours: 1, mins: 35 },
    { ...activity, date: '2026-12-05', tasks: 'Verify the totals' },
    { ...activity, date: '2026-12-04', output: 'Updated Excel form', tasks: 'Check the workbook', mins: 50 },
    { ...activity, date: '2026-12-03', project: 'Other project', tasks: 'Review its Word form', hours: 0 },
    { ...activity, date: '2026-12-11', tasks: 'Outside the range', hours: 3 }
  ]
  const docx = await exportAccomplishment(entries, {
    from: '2026-12-02', to: '2026-12-10', author: 'Alex de la Cruz', position: 'Systems Analyst', department: 'Research Division'
  })
  const zip = await JSZip.loadAsync(docx)
  const xml = await zip.file('word/document.xml').async('string')
  const rows = Array.from(xml.matchAll(/<w:tr(?=[\s>])[\s\S]*?<\/w:tr>/g), ([row]) =>
    Array.from(row.matchAll(/<w:tc(?=[\s>])[\s\S]*?<\/w:tc>/g), ([cell]) =>
      Array.from(cell.matchAll(/<w:t(?: [^>]*)?>([\s\S]*?)<\/w:t>|<w:br\/>/g), ([, value]) => value ?? '\n').join('')))

  const firstProject = rows.findIndex(([name]) => name === 'Report Desk')
  assert.ok(firstProject >= 0)
  assert.deepEqual(rows.slice(firstProject, firstProject + 5), [
    ['Report Desk'],
    ['Exports', '3', 'Updated Word form', '100%', '2', '15',
      'December 2, 2026 - Fix Qty &amp; Remarks\nCheck &lt;output&gt;\nDecember 5, 2026 - Verify the totals\nDecember 10, 2026 - Check the final report'],
    ['Exports', '1', 'Updated Excel form', '100%', '', '50', 'December 4, 2026 - Check the workbook'],
    ['Other project'],
    ['Exports', '1', 'Updated Word form', '100%', '0', '', 'December 3, 2026 - Review its Word form']
  ])
  assert.deepEqual(rows[firstProject + 5].slice(1), ['3', '5', ''])
  assert.deepEqual(rows.find(([label]) => label === 'NAME:'), ['NAME:', 'Alex de la Cruz'])
  const signatureLabels = rows.findIndex(([label]) => label === 'PREPARED BY:')
  assert.ok(signatureLabels >= 0)
  assert.equal(rows[signatureLabels + 1][0], 'ALEX DE LA CRUZSystems AnalystResearch Division')
  assert.doesNotMatch(xml, /Outside the range|\{\{[A-Z_]+\}\}/)
})
