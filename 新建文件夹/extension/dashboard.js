import {DEFAULT_URL} from './core.mjs';
import {createExcelExport, exportFilename, XLSX_MIME} from './excel-export.mjs';
import {knownOffer,offerPrice,offerSeller,offerStatus,sellerTransition} from './offer.mjs';
import {countDisplay} from './count-state.mjs';
const $ = id => document.getElementById(id);
let snapshot;
const stamp = iso => iso ? new Date(iso).toLocaleString('zh-CN', {hour12: false}) : '尚未采集';
function message(text) { $('message').textContent = text; $('message').hidden = !text; }
function render(state) {
  if (!state) return;
  snapshot = state;
  if (document.activeElement !== $('url')) $('url').value = state.url || DEFAULT_URL;
  if (document.activeElement !== $('interval')) $('interval').value = String(state.interval || 1);
  $('asin').textContent = state.asin;
  $('status').textContent = state.status;
  $('status').className = 'badge' + (state.status === '监控中' ? ' good' : state.lastError || state.offerWarning || state.scoreWarning ? ' warn' : '');
  $('start').textContent = state.enabled ? '保存并检查' : '启动监控';
  $('pause').disabled = !state.enabled;
  $('rating').textContent = Number.isFinite(state.baseline?.rating) ? state.baseline.rating.toFixed(1) : '—';
  const currentCount=state.countObservation || state.baseline;
  $('count').textContent = countDisplay(currentCount);
  $('title').textContent = state.baseline?.title || '启动后读取真实商品信息';
  $('countRaw').textContent = currentCount?.countText || '页面显示的 ratings 数；缺失状态不按0处理';
  $('collected').textContent = stamp(state.baseline?.collectedAt);
  $('attempt').textContent = `最近尝试：${stamp(state.lastAttempt)}`;
  const offer=state.baseline?.offer;
  $('price').textContent=offerPrice(offer);
  $('seller').textContent=offerSeller(offer);
  $('sellerId').textContent=offer?.sellerId ? `卖家ID：${offer.sellerId}` : '与发货方 Ships from 分开识别';
  $('offerStatus').textContent=offerStatus(offer);
  const reference=state.offerReference || (knownOffer(offer) ? offer : null);
  $('offerUpdated').textContent=reference ? `最近有效报价：${stamp(reference.collectedAt)}` : '尚无有效报价';
  $('eventCount').textContent = `${state.events.length}条`;
  $('empty').hidden = state.events.length > 0;
  $('historyTable').hidden = state.events.length === 0;
  $('events').replaceChildren(...state.events.map(event => {
    const row = document.createElement('tr');
    const rating=value=>Number.isFinite(value) ? value.toFixed(1) : '未读取';
    const values = [stamp(event.time), `${rating(event.before.rating)} → ${rating(event.after.rating)}`,
      `${countDisplay(event.before)} → ${countDisplay(event.after)}`,
      `${offerPrice(event.before.offer)} → ${offerPrice(event.after.offer)}`,
      sellerTransition(event.before.offer,event.after.offer),
      `${offerStatus(event.before.offer)} → ${offerStatus(event.after.offer)}`,
      event.notification === 'sent' ? '已发出' : '等待重试'];
    for (const value of values) { const cell = document.createElement('td'); cell.textContent = value; row.append(cell); }
    if (event.notification !== 'sent') row.lastChild.className = 'pending';
    return row;
  }));
  const errors = [state.lastError && `采集错误：${state.lastError}`,
    state.scoreWarning && `评分采集：${state.scoreWarning}`,
    state.offerWarning && `报价采集：${state.offerWarning}`,
    state.notificationError && `通知错误：${state.notificationError}`].filter(Boolean).join('\n');
  $('errors').textContent = errors;
  $('errors').hidden = !errors;
}
async function command(type, extra = {}) {
  const buttons = [...document.querySelectorAll('button')];
  buttons.forEach(button => button.disabled = true);
  message('');
  try {
    const result = await chrome.runtime.sendMessage({type, ...extra});
    if (!result?.ok) throw new Error(result?.error || '未取得响应');
    const {monitor} = await chrome.storage.local.get('monitor');
    render(monitor);
    if (type === 'testNotification') message('测试通知已提交。请确认Windows桌面或通知中心是否显示。');
  } catch (error) { message(error.message); }
  finally { buttons.forEach(button => button.disabled = false); $('pause').disabled = !snapshot?.enabled; }
}
$('start').addEventListener('click', () => command('start', {url: $('url').value, interval: $('interval').value}));
$('pause').addEventListener('click', () => command('pause'));
$('check').addEventListener('click', () => command('check'));
$('keepPage').addEventListener('click', () => command('check', {keepPage: true}));
$('openTab').addEventListener('click', () => command('openTab'));
$('test').addEventListener('click', () => command('testNotification'));
$('export').addEventListener('click', async () => {
  $('export').disabled = true;
  try {
    const {monitor} = await chrome.storage.local.get('monitor');
    const current = monitor || snapshot;
    const now = new Date();
    const bytes = createExcelExport(current, now);
    const url = URL.createObjectURL(new Blob([bytes], {type: XLSX_MIME}));
    const link = document.createElement('a');
    link.href = url; link.download = exportFilename(current, now); document.body.append(link); link.click(); link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
    message(`Excel导出已提交，包含${current.events?.length || 0}条变化记录和当前监控概况。请查看浏览器下载列表。`);
  } catch (error) { message(`Excel导出失败：${error.message}`); }
  finally { $('export').disabled = false; }
});
if (globalThis.chrome?.storage) {
  $('version').textContent = `v${chrome.runtime.getManifest().version}`;
  const {monitor} = await chrome.storage.local.get('monitor'); render(monitor);
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes.monitor) render(changes.monitor.newValue);
  });
} else {
  $('version').textContent = '面板预览';
  message('这是扩展面板预览。请先在Chrome中加载extension文件夹，再从扩展图标打开此面板。尚未启动监控。');
}
