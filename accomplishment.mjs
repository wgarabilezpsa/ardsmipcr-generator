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
  const { from, to, author, position = '', department = '' } = options || {}
  if (!validRange('accomplishment', from, to) || typeof author !== 'string' || !author.trim() ||
      author.length > 200 || typeof position !== 'string' || position.length > 200 ||
      typeof department !== 'string' || department.length > 200) {
    throw Object.assign(new Error('Check your name, position, department, and reporting dates.'), { status: 400 })
  }
  const projects = new Map()
  const matches = entries.filter(e => e.date >= from && e.date <= to)
    .sort((a,b) => a.date.localeCompare(b.date) || a.project.localeCompare(b.project) || a.module.localeCompare(b.module))
  for (const entry of matches) {
    if (!projects.has(entry.project)) projects.set(entry.project, new Map())
    const activities = projects.get(entry.project)
    const output = (entry.output ?? '').replace(/\r\n?/g, '\n')
    const key = JSON.stringify([entry.module, output])
    if (!activities.has(key)) activities.set(key, { module: entry.module, output, entries: [] })
    activities.get(key).entries.push(entry)
  }
  if (!projects.size) throw Object.assign(new Error('No work entries match these dates.'), { status: 400 })
  const zip = await JSZip.loadAsync(await readFile(template))
  const path = 'word/document.xml'
  const document = await zip.file(path).async('string')
  const rows = Array.from(document.matchAll(/<w:tr(?=[\s>])[\s\S]*?<\/w:tr>/g), match => match[0])
  const projectRow = rows.find(row => row.includes('{{PROJECT}}'))
  const taskRow = rows.find(row => row.includes('{{ACTIVITY}}'))
  if (!projectRow || !taskRow?.includes('{{QTY}}') || !document.includes(projectRow + taskRow)) throw new Error('Invalid accomplishment template.')
  const content = []
  let totalMinutes = 0n
  let hasTime = false
  for (const [project, activities] of projects) {
    content.push(projectRow.replace('{{PROJECT}}', () => xmlText(project)))
    for (const activity of activities.values()) {
      const remarks = []
      let minutes = 0n
      let hasHours = false
      let hasMinutes = false
      for (const entry of activity.entries) {
        const date = dateFormat.format(new Date(entry.date))
        remarks.push(`${date} - ${entry.tasks}`)
        hasHours ||= entry.hours != null
        hasMinutes ||= entry.mins != null
        minutes += BigInt(entry.hours ?? 0) * 60n + BigInt(entry.mins ?? 0)
      }
      const hours = minutes / 60n
      const values = {
        ACTIVITY: xmlText(activity.module), QTY: String(activity.entries.length), OUTPUT: wordLines(activity.output),
        HOURS: hasHours || hours > 0n ? String(hours) : '', MINS: hasMinutes ? String(minutes % 60n) : '',
        REMARKS: wordLines(remarks.join('\n'))
      }
      content.push(taskRow.replace(/\{\{(ACTIVITY|QTY|OUTPUT|HOURS|MINS|REMARKS)\}\}/g, (_, key) => values[key]))
      if (hasHours || hasMinutes) {
        hasTime = true
        totalMinutes += minutes
      }
    }
  }
  const name = author.trim()
  const fields = { AUTHOR: name, PREPARED_BY: name.toUpperCase(), POSITION: position.trim(),
    DEPARTMENT: department.trim() || 'Systems Development Division - ITDS',
    SIGNATURE_DEPARTMENT: department.trim() || 'Systems Development Division',
    PERIOD: dateFormat.format(new Date(from)) + ' – ' + dateFormat.format(new Date(to)),
    TOTAL_HOURS: hasTime ? String(totalMinutes / 60n) : '', TOTAL_MINS: hasTime ? String(totalMinutes % 60n) : '' }
  const filled = document.replace(/\{\{(AUTHOR|PREPARED_BY|POSITION|DEPARTMENT|SIGNATURE_DEPARTMENT|PERIOD|TOTAL_HOURS|TOTAL_MINS)\}\}/g, (_, key) => xmlText(fields[key]))
    .replace(projectRow + taskRow, () => content.join(''))
  zip.file(path, filled)
  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' })
}
