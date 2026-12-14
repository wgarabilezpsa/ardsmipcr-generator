export const accountFields = {
  fullName: 'Full name', position: 'Position', department: 'Department'
}

export function accountProfile(account) {
  return Object.fromEntries(Object.keys(accountFields).map(key => [key, account?.[key] ?? '']))
}

export function accomplishmentProfile(account) {
  return {
    author: account.fullName || account.username,
    position: account.position || 'Contract of Service Worker',
    department: account.department ?? ''
  }
}

export function ipcrEmployeeProfile(account) {
  const profile = {}
  if (account.fullName) profile.name = account.fullName
  if (account.position) profile.position = account.position
  if (account.department) profile.division = account.department
  return profile
}
