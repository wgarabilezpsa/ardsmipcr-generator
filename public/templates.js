export const templates = [
  { id: 'accomplishment', name: 'Accomplishment report', category: 'Progress', color: 'mint',
    description: 'Capture completed work, measurable results, and supporting evidence.',
    fields: ['Reporting period', 'Office or unit'], row: 'Accomplishment',
    columns: ['Activity or deliverable', 'Result achieved', 'Evidence or reference'] },
  { id: 'standup', name: 'Daily stand-up', category: 'Meeting notes', color: 'blue',
    description: 'Keep the team aligned on yesterday’s progress, today’s plans, and blockers.',
    fields: ['Team', 'Meeting date'], row: 'Team update',
    columns: ['Team member', 'Completed since last meeting', 'Plan for today', 'Blockers or help needed'] },
  { id: 'ipcr', name: 'IPCR form', category: 'Performance', color: 'peach',
    description: 'Record individual commitments, success indicators, accomplishments, and ratings.',
    fullName: 'Individual Performance Commitment Review (IPCR) Form',
    fields: ['Rating period', 'Position and office', 'Supervisor or reviewer'], row: 'Commitment',
    columns: ['Major final output', 'Success indicator and target', 'Actual accomplishment', 'Quality', 'Efficiency', 'Timeliness', 'Remarks'] }
]
