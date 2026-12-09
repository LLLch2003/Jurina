import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createExcelExport, excelBeijingDate, exportFilename, exportRows, workbookParts} from '../extension/excel-export.mjs';
const qa = path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../qa');
fs.mkdirSync(qa,{recursive:true});
const now = new Date('2026-10-14T16:10:00Z');
const before = {asin:'B000000001',rating:4.5,count:8,offer:{status:'available',price:55.55,seller:'Shop One',sellerId:'SELLER001',collectedAt:'2026-10-14T15:55:00Z'}};
const after = {asin:'B000000001',rating:4.4,count:9,offer:{status:'available',price:49.99,seller:'Shop Two',sellerId:'SELLER002',collectedAt:'2026-10-14T16:05:00Z'}};
const state = {asin:'B000000001',url:'https://www.amazon.com/dp/B000000001?th=1',interval:5,enabled:true,status:'监控中',errors:0,
  baseline:{...after,title:'TEST ONLY =<商品>& "标题"',collectedAt:'2026-10-14T16:05:00Z',ratingText:'4.4 out of 5 stars',countText:'(9)'},
  lastAttempt:'2026-10-14T16:04:55Z',events:[{time:'2026-10-14T16:05:00Z',before,after,notification:'pending'},
    {time:'2026-10-14T15:55:00Z',before:{rating:4.6,count:10},after:before,notification:'sent'}]};

test('Excel export uses Beijing dates, typed numbers and exact changes',()=>{
  assert.equal(exportFilename(state,now),'评分监控_B000000001_2026-10-15_001000.xlsx');
  const rows=exportRows(state);
  assert.deepEqual(rows[0].slice(1,9),['B000000001',4.5,4.4,-0.1,8,9,1,'等待重试']);
  assert.deepEqual(rows[0].slice(9),[55.55,49.99,-5.56,'Shop One','Shop Two','SELLER001','SELLER002','可购买','可购买']);
  assert.equal(excelBeijingDate('2026-10-14T16:00:00Z'),46310);
  assert.equal(rows[1][7],-2);
  assert.equal(excelBeijingDate('invalid'),null);
  fs.writeFileSync(path.join(qa,'excel-export-test.xlsx'),createExcelExport(state,now));
});
test('empty history is explicit and missing data never becomes zero',()=>{
  const empty={...state,baseline:null,events:[]};
  fs.writeFileSync(path.join(qa,'excel-export-empty-test.xlsx'),createExcelExport(empty,now));
  const zero={...state,baseline:{...state.baseline,count:0},events:[{before:{rating:4.5,count:null},after:{rating:null,count:0},notification:'pending'}]};
  const row=exportRows(zero)[0];
  assert.deepEqual(row.slice(2,8),[4.5,null,null,null,0,null]);
  fs.writeFileSync(path.join(qa,'excel-export-missing-test.xlsx'),createExcelExport(zero,now));
  assert.throws(()=>createExcelExport(null,now));
});
test('XLSX escapes XML, emits text as text and keeps the full 500-record history',()=>{
  const malicious={...state,baseline:{...state.baseline,title:'=HYPERLINK("https://example.com","x")<>&\u0001'},url:'javascript:alert(1)'};
  const parts=workbookParts(malicious,now);
  assert.ok(parts['xl/worksheets/sheet2.xml'].includes('=HYPERLINK(&quot;'));
  assert.ok(!parts['xl/worksheets/sheet2.xml'].includes('<f>'));
  assert.ok(!parts['xl/worksheets/sheet2.xml'].includes('\u0001'));
  assert.ok(!parts['xl/worksheets/_rels/sheet2.xml.rels']);
  const full={...state,events:Array.from({length:500},(_,i)=>({...state.events[0],time:new Date(now.getTime()-i*60000).toISOString()}))};
  fs.writeFileSync(path.join(qa,'excel-export-500-test.xlsx'),createExcelExport(full,now));
  assert.equal(exportRows(full).length,500);
  assert.ok(workbookParts(full,now)['xl/worksheets/sheet1.xml'].includes('autoFilter ref="A4:R504"'));
});
test('Excel preserves missing count states, raw text, recovery and zero without fake deltas',()=>{
  const events=['missing','unavailable','no_reviews'].map((countState,index)=>({time:new Date(now.getTime()-index*60000).toISOString(),before,
    after:{...after,count:null,countState,countText:countState==='no_reviews'?'No customer reviews':countState==='unavailable'?'NA':''},notification:'sent'}));
  const abnormal={...state,events,baseline:events[2].after,countObservation:events[2].after};
  fs.writeFileSync(path.join(qa,'excel-export-count-states.xlsx'),createExcelExport(abnormal,now));
  const rows=exportRows(abnormal);
  assert.deepEqual(rows.map(row=>row[6]),['评分数未显示','评分数无法取得','No customer reviews（暂无买家评论）']);
  assert.ok(rows.every(row=>row[7]===null));
});
