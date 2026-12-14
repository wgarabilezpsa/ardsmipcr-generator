import { createApp, computed, ref, watch } from '/vue.js'
import { discordMessages, previousDate, standupSections } from './generation.js'
import { templates } from './templates.js'
import { accountFields, accountProfile, accomplishmentProfile, ipcrEmployeeProfile } from './account-model.js'
import { accomplishmentText, categories, finalIssues, initialSettings, itemCategory, makeItem, profileLabels, reviewCategories, suggest } from './ipcr-model.js'

async function api(path, options) {
  const response = await fetch('/api/' + path, options)
  const result = await response.json()
  if (!response.ok) {
    if (response.status === 401 && path !== 'login') window.dispatchEvent(new Event('session-expired'))
    throw new Error(result.error || 'Unable to access your workspace.')
  }
  return result
}
createApp({
  setup() {
    const signingOut = ref(false), draft = ref(null), page = ref('Workspace')
    const saving = ref(false), loading = ref(true)
    const notice = ref(''), error = ref('')
    const user = ref(null), ready = ref(false), register = ref(false)
    const username = ref(''), password = ref(''), entries = ref([])
    const accountForm = ref(accountProfile())
    const defaults = ref(initialSettings())
    const chosen = ref([])
    const selectedProject = ref('')
    const periodEntries = computed(() => entries.value.filter(e => draft.value?.range &&
      e.date >= draft.value.range.from && e.date <= draft.value.range.to))
    const projects = computed(() => [...new Set(periodEntries.value.map(e => e.project))].sort((a,b)=>a.localeCompare(b)))
    const projectEntries = computed(() => periodEntries.value.filter(e=>!selectedProject.value || e.project === selectedProject.value))
    watch(projects, names => { if (!names.includes(selectedProject.value)) selectedProject.value='' })
    watch(projectEntries, visible => { chosen.value = chosen.value.filter(id => visible.some(e => e.id === id)) })
    function addCommitment() {
      draft.value.commitments.push({id:crypto.randomUUID(),category:'core',project:selectedProject.value,module:'',output:'',target:''})
    }
    const issues = computed(() => draft.value?.version === 2 ? finalIssues(draft.value) : [])
    function addAccomplishments() {
      const d = draft.value
      for (const entry of projectEntries.value) {
        if (!chosen.value.includes(entry.id) || d.items.some(i => i.sources.includes(entry.id))) continue
        const tag = suggest(entry, d.commitments)
        const match = d.commitments.find(c => c.id === tag)
        const item = makeItem(entry,match?.category || 'core')
        item.commitmentId = tag
        d.items.push(item)
      }
      chosen.value=[]
      error.value=''
    }
    async function saveDefaults() {
      saving.value=true
      try {
        defaults.value=await write('ipcr-settings',{profile:draft.value.profile,commitments:draft.value.commitments},'PUT')
        notice.value='Profile and commitments saved for future periods.'
        error.value=''
      } catch(e){error.value=e.message} finally{saving.value=false}
    }
    async function downloadIpcr() {
      if (issues.value.length || saving.value) return
      saving.value=true
      error.value=notice.value=''
      try {
        const r=await fetch('/api/exports/ipcr',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(draft.value)})
        if(r.status===401){location.reload();return}
        if(!r.ok)throw new Error((await r.json()).error)
        const url=URL.createObjectURL(await r.blob()), link=document.createElement('a')
        link.href=url
        link.download='IPCR_'+draft.value.range.from+'_'+draft.value.range.to+'.xlsx'
        document.body.append(link);link.click();link.remove()
        setTimeout(()=>URL.revokeObjectURL(url),60000)
        original = JSON.stringify(draft.value)
        notice.value='IPCR workbook exported.'
      }catch(e){error.value=e.message}finally{saving.value=false}
    }
    const blankEntry = () => ({ date: new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0,10), project: '', module: '', tasks: '', output: '', hours: null, mins: null, commitmentId: null, impediments: '' })
    const meetingDate = ref(blankEntry().date)
    const ar = ref({})
    const arCount = computed(() => entries.value.filter(e => e.date >= ar.value.from && e.date <= ar.value.to).length)
    function openAr(range, author) {
      const today = blankEntry().date
      const profile = accomplishmentProfile(user.value)
      ar.value = { ...profile, from: range?.from || today.slice(0, 8) + '01', to: range?.to || today,
        author: author || profile.author }
      home('Accomplishment report')
    }
    async function downloadAr() {
      if (saving.value) return
      saving.value = true
      notice.value = error.value = ''
      try {
        const response = await fetch('/api/exports/accomplishment', { method: 'POST',
          headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(ar.value) })
        if (response.status === 401) { location.reload(); return }
        if (!response.ok) throw new Error((await response.json()).error || 'Export failed.')
        const url = URL.createObjectURL(await response.blob())
        const link = document.createElement('a')
        link.href = url
        link.download = 'AR_' + ar.value.from + '_' + ar.value.to + '.docx'
        document.body.append(link)
        link.click()
        link.remove()
        setTimeout(() => URL.revokeObjectURL(url), 60000)
        notice.value = 'Word document ready. Your download has started.'
      } catch (e) { error.value = e.message }
      finally { saving.value = false }
    }
    const meetingEntries = computed(() => entries.value.filter(item => meetingDate.value &&
      (item.date === meetingDate.value || item.date === previousDate(meetingDate.value))))
    const liveSections = computed(() => standupSections(meetingEntries.value.map(item =>
      [item.date, item.project, item.module, item.tasks, item.impediments]), meetingDate.value))
    const standupIdentity = computed(() => Object.values(accountProfile(user.value)).filter(Boolean).join(' · '))
    const messages = computed(() => discordMessages(liveSections.value, standupIdentity.value))
    const manualCopy = ref(null)
    async function copyDiscord(index) {
      manualCopy.value = null
      try {
        await navigator.clipboard.writeText(messages.value[index])
        notice.value = messages.value.length === 1 ? 'Copied for Discord.' : 'Copied part ' + (index + 1) + '.'
      } catch {
        manualCopy.value = index
        notice.value = 'Select and copy the formatted message below.'
      }
    }
    const entry = ref(blankEntry())
    const write = (path, payload, method = 'POST') => api(path, {
      method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload)
    })
    async function signIn() {
      if (saving.value) return
      saving.value = true
      error.value = notice.value = ''
      try {
        const credentials = { username: username.value, password: password.value }
        const session = register.value ? await write('register', { ...credentials, ...accountForm.value }) : await write('login', credentials)
        password.value = ''
        user.value = session.user
        await refresh()
      } catch (e) { error.value = e.message }
      finally { saving.value = false }
    }
    async function saveAccount() {
      if (saving.value) return
      saving.value = true
      error.value = notice.value = ''
      try {
        const session = await write('account', accountForm.value, 'PUT')
        user.value = session.user
        accountForm.value = accountProfile(session.user)
        notice.value = 'Account profile saved.'
      } catch (e) { error.value = e.message }
      finally { saving.value = false }
    }
    async function signOut() {
      if (saving.value || !discard()) return
      saving.value = signingOut.value = true
      error.value = ''
      try {
        await write('logout', {})
        user.value = draft.value = manualCopy.value = null
        entries.value = chosen.value = []
        defaults.value = initialSettings()
        accountForm.value = accountProfile()
        ar.value = {}
        resetEntry()
        username.value = password.value = original = ''
        register.value = false
        page.value = 'Workspace'
        notice.value = 'You are signed out.'
        window.scrollTo(0,0)
      } catch (e) { error.value = e.message }
      finally { saving.value = signingOut.value = false }
    }
    function resetEntry() { entry.value = blankEntry(); entryOriginal = JSON.stringify(entry.value) }
    let entryOriginal = JSON.stringify(entry.value)
    function discard() {
      const dirty = draft.value ? JSON.stringify(draft.value) !== original :
        (page.value === 'Data entry' && JSON.stringify(entry.value) !== entryOriginal) ||
        (page.value === 'Account' && JSON.stringify(accountForm.value) !== JSON.stringify(accountProfile(user.value)))
      return !dirty || confirm('Discard unsaved changes?')
    }
    async function saveEntry() {
      if (saving.value) return
      saving.value = true
      error.value = notice.value = ''
      try {
        const id = entry.value.id
        await write(id ? 'entries/' + id : 'entries', entry.value, id ? 'PUT' : 'POST')
        resetEntry()
        notice.value = 'Entry saved.'
        await refresh()
      } catch (e) { error.value = e.message }
      finally { saving.value = false }
    }
    function editEntry(item) {
      if (saving.value || !discard()) return
      entry.value = { ...item, commitmentId: item.commitmentId || null }
      entryOriginal = JSON.stringify(entry.value)
      notice.value = error.value = ''
      window.scrollTo(0,0)
    }
    let original = ''
    async function refresh() {
      loading.value = true
      const owner = user.value
      try {
        const [workEntries, settings] = await Promise.all([api('entries'), api('ipcr-settings')])
        if (owner === user.value) { entries.value = workEntries; defaults.value = settings }
      }
      catch (e) { error.value = e.message }
      finally { loading.value = false }
    }
    function home(target) {
      if (!user.value || saving.value || !discard()) return
      resetEntry()
      if (target === 'Account') accountForm.value = accountProfile(user.value)
      page.value = target
      draft.value = null
      error.value = notice.value = ''
      refresh()
      window.scrollTo(0, 0)
    }
    function edit(report) {
      selectedProject.value=''
      chosen.value=[]
      if (report.type === 'accomplishment') return openAr(report.range, report.author)
      draft.value = JSON.parse(JSON.stringify(report))
      original = JSON.stringify(draft.value)
      error.value = notice.value = ''
      window.scrollTo(0, 0)
    }
    function start(t) {
      if (t.id === 'accomplishment') return openAr()
      const today = blankEntry().date
      if (t.id === 'standup') {
        manualCopy.value = null
        meetingDate.value = today
        home('Daily stand-up')
        return
      }
      const quarterMonth = 1 + 3*Math.floor((Number(today.slice(5,7))-1)/3)
      const year = Number(today.slice(0,4))
      const range = {from:today.slice(0,5)+String(quarterMonth).padStart(2,'0')+'-01', to:new Date(Date.UTC(year,quarterMonth+2,0)).toISOString().slice(0,10)}
      const profile = { ...defaults.value.profile, ...ipcrEmployeeProfile(user.value) }
      edit({ ...defaults.value, profile, type:'ipcr', version:2, title:'IPCR '+range.from+' to '+range.to,
        range, items:[], comments:'', signDates:{} })
    }
    window.addEventListener('session-expired', () => { location.reload() }, { once: true })
    api('session').then(async session => {
      user.value = session.user
      if (user.value) await refresh()
    }).catch(e => { error.value = e.message }).finally(() => { ready.value = true })
    return { user, ready, register, username, password, signIn, signOut, accountFields, accountForm, saveAccount,
      entries, entry, saveEntry, editEntry, signingOut, meetingDate, liveSections, standupIdentity, messages, copyDiscord, manualCopy,
      defaults, categories, reviewCategories, itemCategory, profileLabels, accomplishmentText, chosen, periodEntries, projects, projectEntries, selectedProject, addCommitment, issues, addAccomplishments, saveDefaults, downloadIpcr,
      ar, arCount, downloadAr, templates, draft, page, saving, loading, notice, error, home, start }
  }
}).mount('#app')
