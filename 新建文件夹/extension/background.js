import {DEFAULT_URL, productFromUrl, compare, validateObservation} from './core.mjs';
import {extractProduct} from './product-reader.mjs';
import {knownOffer, compareOffers, offerPrice, offerSeller} from './offer.mjs';
import {compareCount,countDisplay,countState} from './count-state.mjs';

const ALARM = 'amazon-rating-poll';
let running = false;
let queue = Promise.resolve();
const serial = fn => {
  const result = queue.then(fn);
  queue = result.catch(() => {});
  return result;
};

async function readState() {
  const {monitor} = await chrome.storage.local.get('monitor');
  return monitor || {
    asin: '', url: DEFAULT_URL, interval: 1, enabled: false, tabId: null,
    baseline: null, events: [], errors: 0, status: '等待启动', notificationError: '', lastAttempt: null
  };
}

async function save(state) { await chrome.storage.local.set({monitor: state}); }

async function schedule(state) {
  if (state.enabled) await chrome.alarms.create(ALARM, {periodInMinutes: state.interval});
  else await chrome.alarms.clear(ALARM);
}

async function notify(id, title, message) {
  const permission = await chrome.notifications.getPermissionLevel();
  if (permission !== 'granted') throw new Error('Chrome桌面通知被禁用，请检查Chrome与Windows通知设置');
  return chrome.notifications.create(id, {
    type: 'basic', iconUrl: 'icon.png', title, message, priority: 2, requireInteraction: true
  });
}

async function deliverPending(state) {
  for (const event of state.events.filter(e => e.notification === 'pending').reverse()) {
    try {
      // 固定ID：通知成功而保存中断时，重试会替换同一条通知。
      await notify(event.id, `${state.asin} 商品变化`, event.changes.join('\n'));
      event.notification = 'sent';
      state.notificationError = '';
      await save(state);
    } catch (error) {
      state.notificationError = error.message;
      await save(state);
      break;
    }
  }
}

async function acquisitionTab(state) {
  if (state.tabId !== null) {
    try {
      const tab = await chrome.tabs.get(state.tabId);
      if (tab.url && new URL(tab.url).hostname === 'www.amazon.com') return tab;
    } catch {}
  }
  // 专用采集页，后台打开，不重载用户的其他商品页面。
  const tab = await chrome.tabs.create({url: state.url, active: false});
  state.tabId = tab.id;
  await save(state);
  return tab;
}

async function waitForPage(tabId, previousDocumentTime) {
  const deadline = Date.now() + 24000;
  while (Date.now() < deadline) {
    await chrome.tabs.get(tabId);
    // 商品正文可能已经可读，广告或图片仍在加载；无需等所有资源结束。
    try {
      const results = await chrome.scripting.executeScript({target: {tabId}, func: extractProduct});
      const raw = results[0]?.result;
      const newDocument = !previousDocumentTime || raw?.documentTime !== previousDocumentTime;
      const fieldsReady=raw?.readyState==='complete' || (raw?.ratingText && raw?.countText) || raw?.offer?.status==='unavailable'
        || (raw?.offer?.status==='available' && raw.offer.priceText && raw.offer.seller);
      if (newDocument && (raw?.blocked || (raw?.readyState !== 'loading' && raw?.title && fieldsReady))) return;
    } catch {}
    await new Promise(resolve => setTimeout(resolve, 500));
  }
  throw new Error('商品页面加载超时；保留上次有效数据');
}

async function poll({keepPage = false} = {}) {
  if (running) return;
  running = true;
  const state = await readState();
  if (!state.enabled) { running = false; return; }
  try {
    await deliverPending(state);
    state.lastAttempt = new Date().toISOString();
    state.status = '正在检查';
    await save(state);
    const tab = await acquisitionTab(state);
    let previousDocumentTime;
    if (!keepPage && tab.status === 'complete') {
      try {
        const before = await chrome.scripting.executeScript({target: {tabId: tab.id}, func: extractProduct});
        previousDocumentTime = before[0]?.result?.documentTime;
      } catch {}
      // URL固定为指定ASIN，避免上次手动选变体导致采集错误商品。
      if (tab.url !== state.url) await chrome.tabs.update(tab.id, {url: state.url});
      else await chrome.tabs.reload(tab.id, {bypassCache: true});
    }
    await waitForPage(tab.id, previousDocumentTime);
    let observation;
    for (let attempt = 0; attempt < 3; attempt++) {
      let raw;
      try {
        const results = await chrome.scripting.executeScript({target: {tabId: tab.id}, func: extractProduct});
        raw = results[0]?.result;
        observation = validateObservation(raw, state.asin);
        if ((!knownOffer(observation.offer) || observation.countState!=='valid') && attempt<2) {
          await new Promise(resolve=>setTimeout(resolve,700));continue;
        }
        break;
      } catch (error) {
        if (attempt === 2 || raw?.blocked) throw error;
        await new Promise(resolve => setTimeout(resolve, 700));
      }
    }
    const priorOffer=state.offerReference || (knownOffer(state.baseline?.offer) ? state.baseline.offer : null);
    const priorScores=state.scoreReference || state.baseline;
    const priorCount=state.countObservation || state.baseline;
    const changes = [...compare({...priorScores,count:null}, {...observation,count:null}),...compareCount(priorCount,observation),...compareOffers(priorOffer,observation.offer)];
    const first = !state.baseline;
    if (changes.length) {
      state.events.unshift({id: `change-${Date.now()}`, time: observation.collectedAt,
        before: {...state.baseline,rating:priorScores?.rating ?? null,count:priorCount?.count ?? null,countState:countState(priorCount),countText:priorCount?.countText || '',offer:knownOffer(observation.offer) ? priorOffer : state.baseline?.offer}, after: observation, changes, notification: 'pending'});
      state.events = state.events.slice(0, 500);
    }
    state.baseline = observation;
    state.countObservation={count:observation.count,countState:observation.countState,countText:observation.countText,collectedAt:observation.collectedAt};
    state.scoreReference={rating:Number.isFinite(observation.rating) ? observation.rating : priorScores?.rating ?? null,
      count:Number.isFinite(observation.count) ? observation.count : priorScores?.count ?? null};
    state.scoreWarning=observation.scoreWarning;
    state.scoreErrors=state.scoreWarning ? (state.scoreErrors || 0)+1 : 0;
    if(knownOffer(observation.offer)) state.offerReference=observation.offer;
    state.offerWarning=knownOffer(observation.offer) ? '' : observation.offer.note;
    state.offerErrors=state.offerWarning ? (state.offerErrors || 0)+1 : 0;
    state.errors = 0;
    state.status = state.offerWarning && state.scoreWarning ? '部分数据待核' : state.offerWarning ? '报价数据待核' : state.scoreWarning ? '评分数据待核' : '监控中';
    state.lastError = '';
    await save(state);
    await chrome.action.setBadgeText({text: ''});
    await deliverPending(state);
    if (first && changes.length===0) {
      try {
        await notify('baseline-ready', '商品监控已启动', `${state.asin}\n${observation.rating ?? '未读到评分'}分 · ${observation.count ?? '未读到'}个评分\n${offerPrice(observation.offer)} · ${offerSeller(observation.offer)}\n每${state.interval}分钟检查`);
        state.notificationError = '';
      } catch (error) { state.notificationError = error.message; }
      await save(state);
    }
    if(state.offerErrors===3) {
      try {await notify('offer-collection-error','报价监控需要处理',`${state.asin}\n连续3次未完整读取购物车价格或售卖方，请打开采集页检查。`);}
      catch(error) {state.notificationError=error.message;await save(state);}
    }
    if(state.scoreErrors===3 && observation.countState==='valid') {
      try {await notify('score-collection-error','评分监控需要处理',`${state.asin}\n连续3次未完整读取评分或评分数；已读取的购物车报价继续监控。`);}
      catch(error) {state.notificationError=error.message;await save(state);}
    }
  } catch (error) {
    state.errors += 1;
    state.status = '采集异常';
    state.lastError = error.message;
    const failed={...state.baseline,asin:state.asin,count:null,countState:'unavailable',countText:error.message,collectedAt:new Date().toISOString()};
    const before=state.countObservation || state.baseline;
    const countChanges=compareCount(before,failed);
    if(countChanges.length) {
      state.events.unshift({id:`count-error-${Date.now()}`,time:failed.collectedAt,
        before:{...state.baseline,count:before?.count ?? null,countState:countState(before),countText:before?.countText || ''},
        after:failed,changes:countChanges,notification:'pending'});
      state.events=state.events.slice(0,500);
    }
    state.countObservation={count:null,countState:'unavailable',countText:error.message,collectedAt:failed.collectedAt};
    await save(state);
    await deliverPending(state);
    await chrome.action.setBadgeText({text: '!'});
    await chrome.action.setBadgeBackgroundColor({color: '#d97706'});
  } finally { running = false; }
}

chrome.runtime.onInstalled.addListener(() => serial(async () => {
  const state = await readState(); await save(state); await schedule(state);
  await chrome.runtime.openOptionsPage();
}));
chrome.runtime.onStartup.addListener(() => serial(async () => {
  const state = await readState(); await schedule(state);
  if (state.enabled) await poll();
}));
chrome.action.onClicked.addListener(() => chrome.runtime.openOptionsPage());
chrome.alarms.onAlarm.addListener(alarm => {
  if (alarm.name === ALARM) serial(() => poll());
});
chrome.notifications.onClicked.addListener(id => serial(async () => {
  await chrome.notifications.clear(id); await chrome.runtime.openOptionsPage();
}));
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (sender.id !== chrome.runtime.id) return false;
  serial(async () => {
    const state = await readState();
    if (message.type === 'start') {
      const product = productFromUrl(message.url);
      const interval = Number(message.interval);
      if (![1, 2, 5, 10, 30, 60].includes(interval)) throw new Error('无效的检查间隔');
      if (state.asin !== product.asin) {
        state.baseline = null; state.events = []; state.tabId = null;
        state.offerReference=null;state.offerWarning='';state.offerErrors=0;
        state.scoreReference=null;state.scoreWarning='';state.scoreErrors=0;
        state.countObservation=null;
        state.errors = 0; state.notificationError = '';
      }
      Object.assign(state, product, {enabled: true, interval, status: '准备采集'});
      await save(state); await schedule(state); await poll();
    } else if (message.type === 'pause') {
      state.enabled = false; state.status = '已暂停'; await save(state); await schedule(state);
    } else if (message.type === 'check') {
      if (!state.enabled) throw new Error('请先启动监控');
      await poll({keepPage: !!message.keepPage});
    } else if (message.type === 'openTab') {
      const tab = await acquisitionTab(state);
      await chrome.tabs.update(tab.id, {active: true});
      await chrome.windows.update(tab.windowId, {focused: true});
    } else if (message.type === 'testNotification') {
      await notify('notification-test', '评分监控：测试通知', '收到这条消息，说明Chrome可以发出通知。请确认Windows也显示了横幅。');
    } else throw new Error('未知操作');
    return {ok: true};
  }).then(sendResponse, error => sendResponse({ok: false, error: error.message}));
  return true;
});

// 每次worker重新唤醒都核对闹钟，兼容重启后丢失闹钟的Chrome版本。
serial(async () => {
  const state = await readState();
  const alarm = await chrome.alarms.get(ALARM);
  if (state.enabled && !alarm) await schedule(state);
}).catch(console.error);
