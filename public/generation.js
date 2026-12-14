export function previousDate(date) {
  const day = new Date(date + 'T00:00:00Z')
  if (!Number.isFinite(+day)) return ''
  day.setUTCDate(day.getUTCDate() - 1)
  return day.toISOString().slice(0, 10)
}

export function validRange(type, from, to) {
  const valid = date => typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date) &&
    Number.isFinite(Date.parse(date + 'T00:00:00Z')) && new Date(date + 'T00:00:00Z').toISOString().slice(0, 10) === date
  return valid(from) && valid(to) && from <= to && (type !== 'standup' || from === previousDate(to))
}

export function generate(type, entries, from, to) {
  if (!validRange(type, from, to)) return []
  return entries.filter(e => e.date >= from && e.date <= to)
    .sort((a,b) => a.date.localeCompare(b.date) || a.project.localeCompare(b.project) || a.module.localeCompare(b.module) || a.id.localeCompare(b.id))
    .map(e => {
      const context = [e.date, e.project, e.module].join(' · ')
      const row = type === 'ipcr' ? [context, '', e.tasks, '', '', '', ''] :
        type === 'standup' ? [e.date, e.project, e.module, e.tasks] : [context + '\n' + e.tasks, '', '']
      return { id: e.id, row }
    })
}

function groupRows(rows) {
  const projects = new Map()
  for (const [, project, module, text] of rows) {
    const tasks = (text || '').split(/\r?\n/).map(line => line.trim().replace(/^[-*•]\s+/, '')).filter(Boolean)
    if (!tasks.length) continue
    if (!projects.has(project)) projects.set(project, new Map())
    const modules = projects.get(project)
    if (!modules.has(module)) modules.set(module, [])
    modules.get(module).push(...tasks)
  }
  return Array.from(projects, ([name, modules]) => ({
    name, modules: Array.from(modules, ([name, tasks]) => ({ name, tasks }))
  }))
}

export function standupSections(rows, to) {
  const yesterday = previousDate(to)
  const days = [[yesterday, 'What I did yesterday'], [to, 'Target for today']]
  const sections = days.map(([date, title]) => ({ title, projects: groupRows(rows.filter(row => row[0] === date)) }))
  const blockers = rows.filter(row => row[0] === yesterday || row[0] === to)
    .map(([date, project, module, , impediments]) => [date, project, module, impediments])
  return [...sections, { title: 'Impediments', projects: groupRows(blockers) }]
}

function discordText(text) {
  return text.replace(/[\\*_`~|<>\[\]]/g, '\\$&').replace(/@/g, '@\u200b')
}

export function discordMessages(sections, identity = '') {
  const messages = []
  let message = discordText(identity)
  for (const { title, projects } of sections) {
    const heading = '**' + title + '**'
    let prefix = heading + '\n'
    if (!projects.length) {
      const block = prefix + 'None'
      if (message && message.length + block.length + 2 > 2000) { messages.push(message); message = '' }
      message += (message ? '\n\n' : '') + block
    }
    for (const project of projects) {
      const projectLabel = project.name.replace(/\s+/g, ' ').split('`')
        .map(part => part ? '`' + part + '`' : '').join('\\`') + '\n'
      prefix += projectLabel
      for (const module of project.modules) {
        const moduleLabel = '- *' + discordText(module.name.replace(/\s+/g, ' ')) + '*\n'
        prefix += moduleLabel
        const context = heading + '\n' + projectLabel + moduleLabel
        for (const task of module.tasks) {
          let line = '  - '
          for (const char of task) {
            const token = discordText(char)
            if (message.length + (message ? 2 : 0) + prefix.length + line.length + token.length > 2000) {
              if (line.length > 4) message += (message ? '\n' : '') + prefix + line
              if (message) messages.push(message)
              message = ''
              prefix = context
              line = '  - '
            }
            line += token
          }
          message += (message ? (prefix.startsWith(heading) ? '\n\n' : '\n') : '') + prefix + line
          prefix = ''
        }
      }
    }
  }
  if (message) messages.push(message)
  return messages
}
