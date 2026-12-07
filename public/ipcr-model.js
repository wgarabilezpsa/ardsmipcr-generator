export const categories = [
  { id: 'strategic', label: 'Strategic Priority', weight: 0.2 },
  { id: 'core', label: 'Core Functions', weight: 0.7 },
  { id: 'support', label: 'Support Functions', weight: 0.1 }
]
export const profileLabels = {
  name: 'Employee name', position: 'Position', division: 'Division', service: 'Service',
  supervisor: 'Immediate supervisor', supervisorRole: 'Supervisor designation',
  approver: 'Approving officer', approverRole: 'Approving officer designation'
}
const templateSigners = [
  ['supervisor', 'supervisorRole', 'KARINA PAZ B. BACUYAG', 'Chief-Systems Development Division'],
  ['approver', 'approverRole', 'JING B. JALISAN', '(Information Technology Officer III)\nOfficer-in-Charge, Assistant National Statistician\nInformation Technology and Dissemination Service']
]
export function withSignerDefaults(profile) {
  const result = { ...profile }
  for (const [nameKey, roleKey, name, role] of templateSigners) {
    if (!result[nameKey]?.trim()) result[nameKey] = name
    if (!result[roleKey]?.trim() && result[nameKey].trim().toUpperCase() === name) result[roleKey] = role
  }
  return result
}
export function itemCategory(item, commitments) {
  return commitments?.find(c => c.id === item.commitmentId)?.category ?? item.category
}
export function reviewCategories(review) {
  const hasKnowledge = review.items.some(item => itemCategory(item, review.commitments) === 'strategic') ||
    review.commitments.some(c => c.category === 'strategic' && c.includeInExport !== false && (c.output.trim() || c.target.trim()))
  if (hasKnowledge) return categories
  return categories.map(c => ({ ...c, weight: c.id === 'core' ? 0.9 : c.id === 'strategic' ? 0 : c.weight }))
}
export function userCommitments(commitments) {
  const previousPresets = [
    ['knowledge', 'strategic', 'Knowledge-Sharing Session', 'Attend Knowledge-Sharing Session', '', ''],
    ['development', 'core', 'Data Processing System', '', 'OWS-ISLE', ''],
    ['technical', 'support', 'Provide Technical Support for QSPBI SMDs', '', 'QSPBI', ''],
    ['reports', 'support', 'Daily, weekly, monthly and administrative reports', '', '', ''],
    ['workshops', 'support', 'Workshops and SAD sprints', '', '', '']
  ]
  return commitments.filter(c => !previousPresets.some(p =>
    [c.id,c.category,c.output,c.target,c.project,c.module].every((v,i) => v === p[i])))
}
export function initialSettings() {
  return {
    profile: withSignerDefaults(Object.fromEntries(Object.keys(profileLabels).map(key => [key, '']))),
    commitments: []
  }
}
export function suggest(entry, commitments) {
  if (commitments.some(c => c.id === entry.commitmentId)) return entry.commitmentId
  const normal = s => s.trim().toLowerCase()
  const matches = commitments.filter(c => c.project && normal(c.project) === normal(entry.project) &&
    (!c.module || normal(c.module) === normal(entry.module)))
  const specific = matches.filter(c => c.module)
  const best = specific.length ? specific : matches
  return best.length === 1 ? best[0].id : ''
}
const dateFormat = new Intl.DateTimeFormat('en-US', { month:'long', day:'numeric', year:'numeric', timeZone:'UTC' })
export function accomplishmentText(item) {
  return item.actual + ' - ' + item.completion.trim() + ' on ' + dateFormat.format(new Date(item.date + 'T00:00:00Z'))
}
export function makeItem(entry, category) {
  return { id:crypto.randomUUID(), category, sources:[entry.id], project:entry.project, module:entry.module,
    actual:entry.output || '', date:entry.date, completion:'', commitmentId:'', commitment:'', indicator:'', remarks:entry.impediments || '', ratings:['','',''] }
}
export function finalIssues(review) {
  const issues = []
  for (const [key,label] of Object.entries(profileLabels)) if (!review.profile[key]?.trim()) issues.push('Enter ' + label.toLowerCase() + '.')
  if (!review.items.length) issues.push('Add an accomplishment from the work log.')
  for (const [i,item] of review.items.entries()) {
    const label = 'Accomplishment ' + (i + 1)
    if (!item.actual.trim()) issues.push(label + ' needs an Output in Data entry.')
    if (!item.completion.trim()) issues.push(label + ' needs a completion status or percentage.')
  }
  return issues
}
