import {DESIGN_PARTS, DESIGN_STYLES} from './xlsx-design.mjs';
import {offerStatus, knownOffer} from './offer.mjs';
import {countExport} from './count-state.mjs';

const NS = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const REL_NS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
export const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const encoder = new TextEncoder();
const numeric = value => typeof value === 'number' && Number.isFinite(value) ? value : null;
const delta = (before, after,precision=1) => numeric(before) !== null && numeric(after) !== null ? Math.round((after - before) * 10**precision) / 10**precision : null;
const offerValue=(offer,key)=>offer?.status==='available' ? offer[key] ?? null : null;
const escapeXml = value => String(value ?? '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '')
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');

export function excelBeijingDate(iso) {
  if (!iso) return null;
  const timestamp = new Date(iso).getTime();
  return Number.isFinite(timestamp) ? (timestamp + 8 * 3600000) / 86400000 + 25569 : null;
}

function beijingStamp(iso) {
  const value = new Date(iso);
  if (!Number.isFinite(value.getTime())) throw new Error('无效的导出时间');
  return new Date(value.getTime() + 8 * 3600000).toISOString().slice(0, 19);
}

export function exportFilename(state, now = new Date()) {
  const asin = /^[A-Z0-9]{10}$/.test(state?.asin || '') ? state.asin : '记录';
  return `评分监控_${asin}_${beijingStamp(now).replace('T', '_').replace(/:/g, '')}.xlsx`;
}

export function exportRows(state) {
  return (Array.isArray(state?.events) ? state.events : []).map(event => [
    excelBeijingDate(event.time), event.after?.asin || event.before?.asin || state.asin || '',
    numeric(event.before?.rating), numeric(event.after?.rating), delta(event.before?.rating, event.after?.rating),
    countExport(event.before), countExport(event.after), delta(event.before?.count, event.after?.count),
    event.notification === 'sent' ? '已发出' : event.notification === 'pending' ? '等待重试' : '未记录',
    numeric(offerValue(event.before?.offer,'price')),numeric(offerValue(event.after?.offer,'price')),
    delta(offerValue(event.before?.offer,'price'),offerValue(event.after?.offer,'price'),2),
    offerValue(event.before?.offer,'seller'),offerValue(event.after?.offer,'seller'),offerValue(event.before?.offer,'sellerId'),offerValue(event.after?.offer,'sellerId'),
    offerStatus(event.before?.offer),offerStatus(event.after?.offer)
  ]);
}

function cell(reference, value, style = 0) {
  if (value === null || value === undefined) return `<c r="${reference}" s="${style}"/>`;
  if (typeof value === 'number') return Number.isFinite(value) ? `<c r="${reference}" s="${style}" t="n"><v>${value}</v></c>` : `<c r="${reference}" s="${style}"/>`;
  // All text is inlineStr, including text starting with '='. No formulas or active content.
  return `<c r="${reference}" s="${style}" t="inlineStr"><is><t xml:space="preserve">${escapeXml(value)}</t></is></c>`;
}

function row(number, cells, height = 26) {
  return `<row r="${number}" ht="${height}" customHeight="1">${cells.join('')}</row>`;
}

function worksheet(data, widths, {lastRow, lastColumn, freeze = false, filter = false, hyperlink = false} = {}) {
  const pane = freeze ? '<pane xSplit="2" ySplit="4" topLeftCell="C5" activePane="bottomRight" state="frozen"/><selection pane="bottomRight" activeCell="C5" sqref="C5"/>' : '<selection activeCell="A1" sqref="A1"/>';
  const cols = widths.map((width, index) => `<col min="${index+1}" max="${index+1}" width="${width}" customWidth="1"/>`).join('');
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="${NS}" xmlns:r="${REL_NS}"><dimension ref="A1:${lastColumn}${lastRow}"/><sheetViews><sheetView showGridLines="0" workbookViewId="0">${pane}</sheetView></sheetViews><sheetFormatPr defaultRowHeight="25"/><cols>${cols}</cols><sheetData>${data.join('')}</sheetData>${filter ? `<autoFilter ref="A4:${lastColumn}${lastRow}"/>` : ''}${hyperlink ? '<hyperlinks><hyperlink ref="B8" r:id="productLink"/></hyperlinks>' : ''}<pageMargins left="0.3" right="0.3" top="0.5" bottom="0.5" header="0.2" footer="0.2"/></worksheet>`;
}

export function workbookParts(state, now = new Date()) {
  if (!state || typeof state !== 'object') throw new Error('尚无监控状态可导出，请先启动或刷新监控面板');
  const rows = exportRows(state);
  const mainStyle = DESIGN_STYLES.changes;
  const changes = [row(2,[cell('A2','Amazon 商品变化记录', mainStyle.A2)],30),
    row(3,[cell('A3',`时间为检查发现时间；统一使用北京时间（UTC+8）。共 ${rows.length} 条变化记录。`,mainStyle.A3)],24),
    row(4,['发现时间（北京时间）','ASIN','评分（变化前）','评分（变化后）','评分变化','评分数（变化前）','评分数（变化后）','评分数变化','通知状态','价格前（USD）','价格后（USD）','价格变化（USD）','售卖方（变化前）','售卖方（变化后）','卖家ID（变化前）','卖家ID（变化后）','报价状态（变化前）','报价状态（变化后）'].map((value,index) => cell(`${String.fromCharCode(65+index)}4`,value,mainStyle[`${String.fromCharCode(65+index)}4`])),38)];
  const textUnits=value=>[...String(value ?? '')].reduce((sum,ch)=>sum+(ch.charCodeAt(0)>255?2:1),0);
  rows.forEach((values, index) => changes.push(row(index+5, values.map((value,column) => {
    const letter = String.fromCharCode(65+column);
    return cell(`${letter}${index+5}`, value, mainStyle[`${letter}${index%2 ? 6 : 5}`]);
  }),Math.max(42,Math.min(400,Math.ceil(Math.max(textUnits(values[12])/26,textUnits(values[13])/26,
    typeof values[5]==='string'?textUnits(values[5])/18:0,typeof values[6]==='string'?textUnits(values[6])/18:0))*18+10)))));
  if (!rows.length) changes.push(row(5,[cell('A5','尚无变化记录，当前评分和运行状态见“监控概况”。',mainStyle.A3)],28));

  const baseline = state.baseline;
  const offer=baseline?.offer;
  const reference=state.offerReference || (knownOffer(offer) ? offer : null);
  const metadata = [
    ['导出时间（北京时间）',excelBeijingDate(now)],['ASIN',state.asin || ''],['商品标题',baseline?.title || ''],['商品链接',state.url || ''],
    ['检查间隔（分钟）',numeric(state.interval)],['定时检查',state.enabled ? '已启用' : '未启用'],['运行状态',state.status || ''],
    ['当前评分',numeric(baseline?.rating)],['当前评分数',countExport(state.countObservation || baseline)],['最近成功采集（北京时间）',excelBeijingDate(baseline?.collectedAt)],
    ['最近尝试（北京时间）',excelBeijingDate(state.lastAttempt)],['变化记录条数',rows.length],['连续采集失败次数',numeric(state.errors)],
    ['采集错误',state.lastError || state.scoreWarning || ''],['通知错误',state.notificationError || ''],['页面评分原文',baseline?.ratingText || ''],
    ['页面评分数原文',(state.countObservation || baseline)?.countText || ''],['记录说明','评分数缺失、无法取得及No customer reviews按状态记录，不当成0；恢复也通知。时间为检查发现时间。已发出表示Chrome接口接收成功。'],
    ['当前价格（USD）',numeric(offerValue(offer,'price'))],['购物车售卖方',offerValue(offer,'seller')],['卖家ID',offerValue(offer,'sellerId')],
    ['购物车报价状态',offerStatus(offer)],['最近有效报价（北京时间）',excelBeijingDate(reference?.collectedAt)],['报价采集提示',state.offerWarning || offer?.note || ''],
    ['页面价格原文',offer?.priceText || ''],['价格与售卖方口径','价格为当前购物车展示价，不另算优惠券、运费和税费；售卖方为Sold by，区别于Ships from。']
  ];
  const infoStyle = DESIGN_STYLES.overview;
  const overview = [row(2,[cell('A2','Amazon 监控概况',infoStyle.A2)],30),
    row(3,[cell('A3','数据来源：Amazon 商品页。所有时间为北京时间（UTC+8）。',infoStyle.A3)],24),
    row(4,[cell('A4','项目',infoStyle.A4),cell('B4','记录值',infoStyle.B4)],32)];
  metadata.forEach((values,index) => {
    const number = index+5;
    const defaultHeight=number===7?60:[18,19,22,28,30].includes(number)?42:25;
    const height=[7,13,18,19,21,22,24,28,30].includes(number) ? Math.max(defaultHeight,Math.min(400,Math.ceil(textUnits(values[1])/110)*18+10)) : defaultHeight;
    overview.push(row(number,[cell(`A${number}`,values[0],infoStyle[`A${number}`]),cell(`B${number}`,values[1],infoStyle[`B${number}`])],height));
  });
  let productLink = '';
  try {
    const url = new URL(state.url);
    if (url.protocol === 'https:' && url.hostname === 'www.amazon.com' && !url.username && !url.password) productLink = url.href;
  } catch {}
  const parts = {...DESIGN_PARTS,
    'xl/worksheets/sheet1.xml': worksheet(changes,[25,16,15,15,14,18,18,16,16,17,17,18,26,26,22,22,20,20],{lastRow:Math.max(5,rows.length+4),lastColumn:'R',freeze:true,filter:rows.length>0}),
    'xl/worksheets/sheet2.xml': worksheet(overview,[32,110],{lastRow:30,lastColumn:'B',hyperlink:!!productLink})
  };
  if (productLink) parts['xl/worksheets/_rels/sheet2.xml.rels'] = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="productLink" Type="${REL_NS}/hyperlink" Target="${escapeXml(productLink)}" TargetMode="External"/></Relationships>`;
  if (parts['docProps/core.xml']) parts['docProps/core.xml'] = parts['docProps/core.xml'].replace(/(<dcterms:(?:created|modified)[^>]*>)[^<]*(<\/dcterms:(?:created|modified)>)/g,(_,open,close)=>open+new Date(now).toISOString()+close);
  return parts;
}

const CRC_TABLE = Uint32Array.from({length:256},(_,n)=>{let v=n;for(let bit=0;bit<8;bit++)v=(v>>>1)^((v&1)?0xedb88320:0);return v>>>0;});
function crc32(data) {let crc=0xffffffff;for(const byte of data)crc=(crc>>>8)^CRC_TABLE[(crc^byte)&255];return (crc^0xffffffff)>>>0;}
function header(size) {const data=new Uint8Array(size);return {data,view:new DataView(data.buffer)};}
function concat(chunks) {const all=new Uint8Array(chunks.reduce((sum,item)=>sum+item.length,0));let offset=0;for(const item of chunks){all.set(item,offset);offset+=item.length;}return all;}

// Uncompressed ZIP is supported by Excel and keeps browser export dependency-free.
export function createExcelExport(state, now = new Date()) {
  const files = workbookParts(state, now), local = [], central = [];
  let offset = 0;
  for (const [name,value] of Object.entries(files)) {
    const filename = encoder.encode(name), data = encoder.encode(value), crc = crc32(data);
    const file = header(30); file.view.setUint32(0,0x04034b50,true); file.view.setUint16(4,20,true); file.view.setUint16(6,0x0800,true);
    file.view.setUint16(12,33,true); file.view.setUint32(14,crc,true); file.view.setUint32(18,data.length,true); file.view.setUint32(22,data.length,true);file.view.setUint16(26,filename.length,true);
    local.push(file.data,filename,data);
    const entry = header(46);entry.view.setUint32(0,0x02014b50,true);entry.view.setUint16(4,20,true);entry.view.setUint16(6,20,true);entry.view.setUint16(8,0x0800,true);entry.view.setUint16(14,33,true);
    entry.view.setUint32(16,crc,true);entry.view.setUint32(20,data.length,true);entry.view.setUint32(24,data.length,true);entry.view.setUint16(28,filename.length,true);entry.view.setUint32(42,offset,true);
    central.push(entry.data,filename);offset+=file.data.length+filename.length+data.length;
  }
  const directory=concat(central), end=header(22), count=Object.keys(files).length;
  end.view.setUint32(0,0x06054b50,true);end.view.setUint16(8,count,true);end.view.setUint16(10,count,true);end.view.setUint32(12,directory.length,true);end.view.setUint32(16,offset,true);
  return concat([...local,directory,end.data]);
}
