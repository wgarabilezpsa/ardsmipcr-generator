import ExcelJS from 'exceljs'
import { readFile } from 'node:fs/promises'
import { accomplishmentText, categories, finalIssues, itemCategory, profileLabels, reviewCategories } from './public/ipcr-model.js'
import { validRange } from './public/generation.js'

function invalid(message) { throw Object.assign(new Error(message), { status: 400 }) }
const string = value => typeof value === 'string' && value.length <= 32767
const identifier = value => typeof value === 'string' && /^[a-zA-Z0-9_-]{1,80}$/.test(value)
export function checkSettings(data) {
  if (!data?.profile || !Object.keys(profileLabels).every(k => string(data.profile[k])) ||
      !Array.isArray(data.commitments)) invalid('Check the IPCR profile and commitments.')
  const ids = new Set()
  for (const c of data.commitments) {
    if (!c || !identifier(c.id) || ids.has(c.id) || !categories.some(cat => cat.id === c.category) ||
      !['output','target','project','module'].every(k => string(c[k]))) invalid('Invalid IPCR commitment.')
    ids.add(c.id)
  }
  return { profile: data.profile, commitments: data.commitments }
}
export function checkReview(data, entries, final = false) {
  const settings = checkSettings({ profile:data?.profile, commitments:data?.commitments ?? [] })
  if (data.version !== 2 || data.type !== 'ipcr' || !string(data.title) || !data.title.trim() ||
      !validRange('ipcr',data.range?.from,data.range?.to) || !Array.isArray(data.items) || !string(data.comments)) invalid('Check the report title and dates.')
  const available = new Map(entries.filter(e => e.date >= data.range.from && e.date <= data.range.to).map(e => [e.id,e]))
  const ids = new Set()
  const items = []
  for (const item of data.items) {
    if (!item || !identifier(item.id) || ids.has(item.id) || !Array.isArray(item.sources) || !item.sources.length ||
        !item.sources.every(id => available.has(id))) invalid('Each accomplishment needs a work entry from your selected period.')
    const category = itemCategory(item, settings.commitments)
    const linked = settings.commitments.find(c=>c.id===item.commitmentId)
    const commitment = linked?.output ?? item.commitment ?? ''
    const indicator = linked?.target ?? item.indicator ?? ''
    const ratings = item.ratings ?? ['', '', '']
    if (!categories.some(c => c.id === category) || !string(commitment) || !string(indicator) || !string(item.completion) || !string(item.remarks) ||
      !Array.isArray(ratings) || ratings.length !== 3 ||
      !ratings.every(v => v == null || v === '' || [1,2,3,4,5].includes(v))) invalid('Check the accomplishment and its ratings.')
    for (const id of item.sources) {
      const e = available.get(id)
      items.push({ ...item, category, commitment, indicator, ratings, sources:[id], actual:e.output || '', date:e.date, project:e.project, module:e.module })
    }
    ids.add(item.id)
  }
  if (final) {
    const issues = finalIssues({ ...data, items })
    if (issues.length) invalid(issues[0])
  }
  const signDates={}
  for(const key of ['ratee','reviewed','approved','discussed','assessed','final']) {
    const date=data.signDates?.[key] || ''
    if(date && !validRange('ipcr',date,date)) invalid('Invalid sign-off date.')
    signDates[key]=date
  }
  return { ...settings, title: data.title.trim(), type:'ipcr', version:2, range:data.range,
    author:data.profile.name, items, comments:data.comments, signDates }
}

function groupBy(records, keyFor) {
  const groups=new Map()
  for (const record of records) {
    const key=keyFor(record)
    if (!groups.has(key)) groups.set(key,[])
    groups.get(key).push(record)
  }
  return groups
}
function alphabetic(number) {
  let text=''
  while (number>0) {
    number--
    text=String.fromCharCode(97+number%26)+text
    number=Math.floor(number/26)
  }
  return text
}
function fitRow(row, columns) {
  for (const [index,width] of columns) {
    const cell=row.getCell(index)
    cell.alignment={...cell.alignment,wrapText:true,vertical:'top'}
    const lines=String(cell.value ?? '').split('\n').reduce((n,line)=>n+Math.max(1,Math.ceil(line.length/width)),0)
    row.height=Math.max(row.height || 16,Math.min(409,15*lines+2))
  }
}

export async function exportIpcr(review) {
  const reference = new ExcelJS.Workbook()
  await reference.xlsx.load(await readFile(new URL('./templates/ipcr.xlsx', import.meta.url)))
  const original = reference.worksheets[0]
  const book = new ExcelJS.Workbook()
  book.calcProperties.fullCalcOnLoad = true
  const sheet = book.addWorksheet('IPCR', { pageSetup: { ...original.pageSetup } })
  for (let col = 1; col <= 9; col++) sheet.getColumn(col).width = original.getColumn(col).width
  let cursor = 0
  function styleRow(row, source, withText = false) {
    const old = original.getRow(source)
    row.height = old.height
    for (let col = 1; col <= 9; col++) {
      const cell = old.getCell(col)
      row.getCell(col).style = structuredClone(cell.style)
      if (withText && (!cell.isMerged || cell.master === cell)) row.getCell(col).value = cell.value
    }
    return row
  }
  function copyRow(source, withText = false) {
    return styleRow(sheet.getRow(++cursor),source,withText)
  }
  function block(start,end) {
    const offset = cursor + 1 - start
    for (let i=start;i<=end;i++) copyRow(i,true)
    for (const range of original.model.merges) {
      const [,a,r,b,s] = /^(\w+?)(\d+):(\w+?)(\d+)$/.exec(range)
      if (+r>=start && +s<=end) sheet.mergeCells(a+(+r+offset)+':'+b+(+s+offset))
    }
    return offset
  }
  function heading(templateRow,text) {
    const row = copyRow(templateRow)
    sheet.mergeCells(row.number,1,row.number,9)
    row.getCell(1).value = text
    row.height = Math.max(row.height || 16, 16 * Math.ceil(text.length / 95))
  }
  block(1,22)
  const p = review.profile
  const format = date => new Intl.DateTimeFormat('en-US',{month:'long',day:'numeric',year:'numeric',timeZone:'UTC'}).format(new Date(date))
  sheet.getCell('A8').value = 'I, '+p.name+', a '+p.position+' assigned at the '+p.division+' of '+p.service+', commit to deliver and agree to be rated on the attainment of the following targets in accordance with the indicated measures for the period '+format(review.range.from)+' to '+format(review.range.to)+'.'
  for (const [address,value] of Object.entries({G10:p.name,A14:p.supervisor,E14:p.approver,E18:p.approverRole})) sheet.getCell(address).value=value
  const dates=review.signDates || {}
  for(const [address,key] of [['H12','ratee'],['C14','reviewed'],['I14','approved']]) sheet.getCell(address).value=dates[key] || ''
  const summary = []
  const weighted = reviewCategories(review)
  const linkedIds = new Set(review.items.map(item => item.commitmentId))
  for (const category of weighted) {
    const items = review.items.filter(item => itemCategory(item,review.commitments) === category.id)
    const planned = review.commitments.filter(c => c.category === category.id && !linkedIds.has(c.id) &&
      c.includeInExport !== false && (c.output.trim() || c.target.trim()))
    const sectionRow = {strategic:23, core:29, support:47}[category.id]
    block(sectionRow,sectionRow)
    sheet.getCell(cursor,1).value = original.getCell(sectionRow,1).text.trim()
    if (category.id==='strategic') block(24,27)
    if (category.id==='core') block(30,32)
    const first = cursor+1, scores=[]
    const records = [...items, ...planned.map(c => ({
      project:c.project, module:c.module, commitment:c.output, indicator:c.target, planned:true
    }))]
    function detail(item, templateRow, showCommitment, destination=sheet) {
      const row=destination===sheet ? copyRow(templateRow) : styleRow(destination.getRow(destination.rowCount+1),templateRow)
      destination.mergeCells(row.number,3,row.number,4)
      const actual=item.planned ? '' : accomplishmentText(item)
      const ratings=item.ratings || []
      if (showCommitment) {
        row.getCell(1).value=item.commitment || null
        row.getCell(2).value=item.indicator || null
      }
      row.getCell(3).value=actual || null
      row.getCell(9).value=item.remarks || null
      ratings.forEach((v,i)=>{if(Number.isFinite(v)) row.getCell(5+i).value=v})
      const rated=ratings.filter(Number.isFinite)
      const score=rated.length ? rated.reduce((a,b)=>a+b,0)/rated.length : ''
      if (rated.length) scores.push(score)
      const range='E'+row.number+':G'+row.number
      row.getCell(8).value={formula:'IF(COUNT('+range+'),AVERAGE('+range+'),"")',result:score}
      fitRow(row,[[1,26],[2,20],[3,46],[9,20]])
    }
    if (category.id==='core') {
      let projectIndex=0
      for (const [project,projectItems] of groupBy(records,item=>item.project || 'Unassigned project')) {
        const prefix='1.'+(++projectIndex)
        heading(33,prefix+' '+project)
        let outputIndex=0
        for (const outputItems of groupBy(projectItems,item=>JSON.stringify([item.commitment || '',item.indicator || ''])).values()) {
          const letter=alphabetic(++outputIndex)
          let moduleIndex=0, mergeStart
          for (const [module,moduleItems] of groupBy(outputItems,item=>item.module || '')) {
            const row=copyRow(moduleIndex===0 ? 34 : 41)
            sheet.mergeCells(row.number,3,row.number,4)
            if (moduleIndex===0) {
              const item=moduleItems[0]
              row.getCell(1).value=item.commitment ? prefix+'.'+letter+'. '+item.commitment : null
              row.getCell(2).value=item.indicator || null
              mergeStart=row.number+1
            }
            moduleIndex++
            row.getCell(3).value=module ? letter+'.'+moduleIndex+' '+module : null
            fitRow(row,[[1,26],[2,20],[3,46]])
            for (const item of moduleItems) detail(item,35,false)
          }
          if (cursor>mergeStart) {
            sheet.mergeCells(mergeStart,1,cursor,1)
            sheet.mergeCells(mergeStart,2,cursor,2)
          }
        }
      }
    } else if (category.id==='strategic') {
      if (records.length<=1) {
        detail(records[0] || {planned:true},28,true)
      } else {
        // The form has exactly one Strategic value row. Retain per-entry ratings
        // in a detail sheet so optional ratings keep their individual weights.
        const details=book.addWorksheet('Strategic details')
        for(let col=1;col<=9;col++) details.getColumn(col).width=sheet.getColumn(col).width
        details.addRow(['Commitment','Success indicator','Actual accomplishment',null,'Quantity','Quality','Timeliness','Average','Remarks'])
        details.mergeCells('C1:D1')
        details.views=[{state:'frozen',ySplit:1}]
        for(const item of records) detail(item,28,true,details)
        const row=copyRow(28)
        sheet.mergeCells('C28:D28')
        const joined=values=>{
          const text=values.filter(Boolean).join('\n')
          return text.length<=32767 ? text : text.slice(0,32700)+'… (see Strategic details)'
        }
        row.getCell(1).value=joined([...new Set(records.map(item=>item.commitment))]) || null
        row.getCell(2).value=joined([...new Set(records.map(item=>item.indicator))]) || null
        row.getCell(3).value=joined(items.map(accomplishmentText)) || null
        row.getCell(9).value=joined(records.map(item=>item.remarks)) || null
        for(const [index,column] of ['E','F','G','H'].entries()) {
          const values=index===3 ? scores : items.map(item=>item.ratings[index]).filter(Number.isFinite)
          const range="'Strategic details'!"+column+'2:'+column+details.rowCount
          row.getCell(column).value={formula:'IF(COUNT('+range+'),AVERAGE('+range+'),"")',result:values.length?values.reduce((a,b)=>a+b,0)/values.length:''}
        }
        fitRow(row,[[1,26],[2,20],[3,46],[9,20]])
      }
    } else {
      for (const item of records.length ? records : [{planned:true}]) detail(item,48,true)
    }
    summary.push({first,last:cursor,result:scores.length ? scores.reduce((a,b)=>a+b,0)/scores.length*category.weight : null,weight:category.weight})
  }
  const offset=block(51,66)
  const cell=(column,sourceRow)=>sheet.getCell(column+(sourceRow+offset))
  const hasStrategic='OR(A28<>"",B28<>"",C28<>"",COUNT(E28:G28)>0)'
  const weights=['IF('+hasStrategic+',20%,0%)','IF('+hasStrategic+',70%,90%)','10%']
  summary.forEach((s,i)=>{
    const label=weighted[i].label
    cell('A',53+i).value={formula:'"'+label+' ("&TEXT('+weights[i]+',"0%")&")"',result:label+' ('+Math.round(s.weight*100)+'%)'}
    const rows='H'+s.first+':H'+s.last
    cell('H',53+i).value=s.first<=s.last ? {formula:'IF(COUNT('+rows+'),AVERAGE('+rows+')*'+weights[i]+',"")',result:s.result??''} : null
  })
  const active=summary.filter(s=>s.weight>0)
  const range='H'+(53+offset)+':H'+(55+offset)
  cell('H',56).value={formula:'IF(COUNT('+range+')=IF('+hasStrategic+',3,2),SUM('+range+'),"")',result:active.every(s=>s.result!==null)?active.reduce((a,b)=>a+b.result,0):''}
  cell('A',58).value=review.comments
  for(const [col,key] of [['B','discussed'],['F','assessed'],['I','final']]) cell(col,60).value=dates[key] || ''
  for(const [col,row,value] of [['A',60,p.name],['C',63,p.supervisor],['G',63,p.approver],['C',64,p.supervisorRole],['G',64,p.approverRole]])cell(col,row).value=value
  sheet.pageSetup.printArea='A1:I'+cursor
  // Keep the signature block on the same page for short reviews; let longer ones flow.
  let height = 0
  for (let i=1;i<=cursor;i++) height += sheet.getRow(i).height || 15
  if (height <= 1150) sheet.pageSetup.fitToHeight = 1
  return book.xlsx.writeBuffer()
}
