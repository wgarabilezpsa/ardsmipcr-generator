import test from 'node:test'
import assert from 'node:assert/strict'
import ExcelJS from 'exceljs'
import { checkReview, exportIpcr } from '../ipcr.mjs'
import { initialSettings, makeItem } from '../public/ipcr-model.js'

test('Excel groups linked and unlinked commitments without counting planned work as an accomplishment', async () => {
  const review = { ...initialSettings(), type:'ipcr', version:2, title:'Review',
    range:{from:'2026-12-01',to:'2026-12-31'}, comments:'', items:[] }
  for (const key in review.profile) review.profile[key] ||= 'Example'
  const entries = []
  for (const [category,rating] of [['core',4],['strategic',2],['support',5]]) {
    const entry = {id:category,date:review.range.from,project:'Example',module:'Review',output:'Actual '+category}
    entries.push(entry)
    const commitment = {id:category,category,project:'',module:'',output:'Linked '+category,target:'Target'}
    review.commitments.push(commitment, {...commitment,id:'plan-'+category,output:'Planned '+category})
    review.items.push({...makeItem(entry,'core'),commitmentId:category,completion:'Complete',ratings:Array(3).fill(rating)})
  }
  async function inspect() {
    const workbook = new ExcelJS.Workbook()
    await workbook.xlsx.load(await exportIpcr(checkReview(review,entries,true)))
    const rows = new Map()
    let section
    const main=workbook.worksheets[0]
    assert.match(main.getCell('A26').text,/Strengthened ICT Competency/)
    assert.match(main.getCell('A27').text,/Capacity Building/)
    assert.equal(main.getCell('D28').master.address,'C28')
    assert.equal(main.getCell('A29').text,'Core Function')
    const strategic=review.items.filter(i=>i.commitmentId==='strategic')
    assert.equal(main.getCell('C28').value,strategic.length ? strategic.map(()=> 'Actual strategic - Complete on December 1, 2026').join('\n') : null)
    main.eachRow(row => {
      const label = row.getCell(1).result ?? row.getCell(1).value
      if (['Strategic Priority','Core Functions','Support Functions'].includes(label)) section=label
      if (typeof label==='string') rows.set(label,{section,actual:row.getCell(3).value,score:row.getCell(8).value})
    })
    workbook.getWorksheet('Strategic details')?.eachRow((row,i)=>{
      if(i>1) rows.set(row.getCell(1).value,{section:'Strategic Priority',actual:row.getCell(3).value,score:row.getCell(8).value})
    })
    return rows
  }
  let rows=await inspect()
  for (const [category,section] of [['strategic','Strategic Priority'],['support','Support Functions']]) {
    assert.equal(rows.get('Linked '+category).section,section)
    assert.match(rows.get('Linked '+category).actual,new RegExp('Actual '+category))
    assert.equal(rows.get('Planned '+category).section,section)
    assert.equal(rows.get('Planned '+category).actual,null)
    assert.match(rows.get('Planned '+category).score.formula,/AVERAGE\(E\d+:G\d+\)/)
  }
  assert.equal(rows.get('Final Rating').score.result.toFixed(2),'3.70')
  const another={...review.items.find(i=>i.commitmentId==='strategic'),id:'another',ratings:[4,'','']}
  review.items.push(another)
  rows=await inspect()
  assert.equal(rows.get('Final Rating').score.result.toFixed(2),'3.90')
  review.items=review.items.filter(item=>item.commitmentId!=='strategic')
  review.commitments.find(c=>c.id==='plan-support').includeInExport=false
  rows=await inspect()
  assert.equal(rows.has('Planned support'),false)
  assert.equal(rows.get('Linked strategic').actual,null)
  assert.equal(rows.get('Core Functions (70%)').score.result.toFixed(2),'2.80')
  assert.ok(!rows.get('Final Rating').score.result)
  review.commitments=review.commitments.filter(c=>c.category!=='strategic')
  rows=await inspect()
  assert.equal(rows.get('Core Functions (90%)').score.result.toFixed(2),'3.60')
  assert.equal(rows.get('Final Rating').score.result.toFixed(2),'4.10')
})
