import JSZip from 'jszip'
import { readFile } from 'node:fs/promises'
import { validRange } from './public/generation.js'

const template = new URL('./templates/accomplishment.docx', import.meta.url)
const dateFormat = new Intl.DateTimeFormat('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' })

function xmlText(value) {
  return value.replace(/[^\u0009\u000A\u000D\u0020-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/gu, '')
    .replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
}

function wordLines(text) {
  return text.split(/\r\n|\r|\n/).map(xmlText).join('</w:t><w:br/><w:t xml:space="preserve">')
}

export async function exportAccomplishment(entries, options) {
  const { from, to, author, position = '' } = options || {}
  if (!validRange('accomplishment', from, to) || typeof author !== 'string' || !author.trim() ||
      author.length > 200 || typeof position !== 'string' || position.length > 200) {
    throw Object.assign(new Error('Enter your name and a valid reporting period.'), { status: 400 })
  }
  const projects = new Map()
  const matches = entries.filter(e => e.date >= from && e.date <= to)
    .sort((a,b) => a.date.localeCompare(b.date) || a.project.localeCompare(b.project) || a.module.localeCompare(b.module))
  for (const entry of matches) {
    if (!projects.has(entry.project)) projects.set(entry.project, [])
    projects.get(entry.project).push(entry)
  }
  if (!projects.size) throw Object.assign(new Error('No work entries match these dates.'), { status: 400 })
  const zip = await JSZip.loadAsync(await readFile(template))
  const path = 'word/document.xml'
  const document = await zip.file(path).async('string')
  const rows = Array.from(document.matchAll(/<w:tr(?=[\s>])[\s\S]*?<\/w:tr>/g), match => match[0])
  const projectRow = rows.find(row => row.includes('{{PROJECT}}'))
  const taskRow = rows.find(row => row.includes('{{ACTIVITY}}'))
  if (!projectRow || !taskRow || !document.includes(projectRow + taskRow)) throw new Error('Invalid accomplishment template.')
  const content = []
  let totalMinutes = 0n
  let hasTime = false
  for (const [project, projectEntries] of projects) {
    content.push(projectRow.replace('{{PROJECT}}', () => xmlText(project)))
    for (const entry of projectEntries) {
      const activity = entry.module + ' — ' + dateFormat.format(new Date(entry.date))
      const values = { ACTIVITY: xmlText(activity), OUTPUT: wordLines(entry.output ?? ''), REMARKS: wordLines(entry.tasks),
        HOURS: String(entry.hours ?? ''), MINS: String(entry.mins ?? '') }
      content.push(taskRow.replace(/\{\{(ACTIVITY|OUTPUT|HOURS|MINS|REMARKS)\}\}/g, (_, key) => values[key]))
      if (entry.hours != null || entry.mins != null) {
        hasTime = true
        totalMinutes += BigInt(entry.hours ?? 0) * 60n + BigInt(entry.mins ?? 0)
      }
    }
  }
  const fields = { AUTHOR: author.trim(), POSITION: position.trim(),
    PERIOD: dateFormat.format(new Date(from)) + ' – ' + dateFormat.format(new Date(to)),
    TOTAL_HOURS: hasTime ? String(totalMinutes / 60n) : '', TOTAL_MINS: hasTime ? String(totalMinutes % 60n) : '' }
  const filled = document.replace(/\{\{(AUTHOR|POSITION|PERIOD|TOTAL_HOURS|TOTAL_MINS)\}\}/g, (_, key) => xmlText(fields[key]))
    .replace(projectRow + taskRow, () => content.join(''))
  zip.file(path, filled)
  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' })
}
