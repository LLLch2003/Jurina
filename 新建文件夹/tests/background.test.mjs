import test from 'node:test';
import assert from 'node:assert/strict';

test('background establishes baseline, detects real changes, retries notifications and preserves baseline on errors', async () => {
  const listeners = {};
  const event = name => ({addListener: fn => listeners[name] = fn});
  let monitor, sample, permission = 'granted', alarm;
  let reads = 0;
  const notifications = [];
  const normal = {asin: 'B000000001', selectedAsin: 'B000000001', title: 'Test product', ratingText: '4.5 out of 5 stars', countText: '100 ratings', url: 'https://www.amazon.com/dp/B000000001?th=1',
    readyState:'complete',offer:{status:'available',priceText:'$55.55',seller:'Shop One',sellerUrl:'https://www.amazon.com/sp?seller=SELLER001'}};
  sample = {...normal};
  globalThis.chrome = {
    storage: {local: {get: async () => ({monitor: structuredClone(monitor)}), set: async value => { monitor = structuredClone(value.monitor); }}},
    alarms: {get: async () => alarm, create: async (name, value) => {alarm = value;}, clear: async () => {alarm = null;}, onAlarm: event('alarm')},
    notifications: {getPermissionLevel: async () => permission, create: async (id, value) => {notifications.push({id, ...value}); return id;}, clear: async () => {}, onClicked: event('click')},
    action: {onClicked: event('action'), setBadgeText: async () => {}, setBadgeBackgroundColor: async () => {}},
    tabs: {create: async () => ({id: 42, status: 'complete', url: normal.url}), get: async () => ({id: 42, status: 'complete', url: normal.url}), update: async () => ({}), reload: async () => {}},
    windows: {update: async () => {}},
    scripting: {executeScript: async () => {reads++; return [{result: structuredClone(sample)}];}},
    runtime: {id: 'test-extension', onInstalled: event('installed'), onStartup: event('startup'), onMessage: event('message'), openOptionsPage: async () => {}}
  };
  await import('../extension/background.js');
  const send = (type, extra = {}) => new Promise(resolve => listeners.message({type, ...extra}, {id: 'test-extension'}, resolve));
  await listeners.installed();
  assert.equal(monitor.url,'');
  assert.equal(monitor.asin,'');
  assert.equal(monitor.enabled,false);
  assert.equal(alarm,null);
  assert.equal((await send('start', {url: normal.url, interval: 1})).ok, true);
  assert.equal(monitor.baseline.count, 100);
  assert.equal(monitor.events.length, 0);
  assert.equal(notifications[0].id, 'baseline-ready');
  delete monitor.baseline.offer;delete monitor.offerReference;
  const noticesBeforeUpgrade=notifications.length;
  await send('check');
  assert.equal(monitor.events.length,0);
  assert.equal(notifications.length,noticesBeforeUpgrade);
  assert.equal(monitor.offerReference.price,55.55);
  sample = {...normal, ratingText: '4.4 out of 5 stars', countText: '101 ratings'};
  await send('check');
  assert.equal(monitor.events.length, 1);
  assert.equal(monitor.events[0].changes.length, 2);
  assert.equal(monitor.events[0].notification, 'sent');
  const alertCount = notifications.length;
  await send('check');
  assert.equal(notifications.length, alertCount);
  sample={...sample,offer:{...normal.offer,priceText:'$49.99',seller:'Shop Two',sellerUrl:'https://www.amazon.com/sp?seller=SELLER002'}};
  await send('check');
  assert.equal(monitor.events[0].changes.length,2);
  assert.ok(monitor.events[0].changes[0].includes('55.55'));
  assert.ok(monitor.events[0].changes[1].includes('Shop Two'));
  const offerEvents=monitor.events.length;
  const previousOffer=structuredClone(monitor.offerReference);
  sample={...sample,offer:{status:'unknown',priceText:'',seller:''}};
  await send('check');
  assert.equal(monitor.events.length,offerEvents);
  assert.deepEqual(monitor.offerReference,previousOffer);
  assert.equal(monitor.status,'报价数据待核');
  sample={...sample,offer:{...normal.offer,priceText:'$45.00',seller:'Shop Two',sellerUrl:'https://www.amazon.com/sp?seller=SELLER002'}};
  await send('check');
  assert.equal(monitor.events[0].changes.length,1);
  assert.ok(monitor.events[0].changes[0].includes('49.99'));
  const ratedSample=structuredClone(sample);
  sample={...sample,ratingText:'',countText:'',offer:{...sample.offer,priceText:'$44.00'}};
  await send('check');
  assert.equal(monitor.status,'评分数据待核');assert.equal(monitor.events[0].changes.length,2);
  assert.equal(monitor.baseline.offer.price,44);assert.equal(monitor.baseline.rating,null);
  const partialEventCount=monitor.events.length;
  await send('check');assert.equal(monitor.events.length,partialEventCount);
  sample={...ratedSample,offer:{...sample.offer}};
  await send('check');assert.equal(monitor.events.length,partialEventCount+1);
  permission = 'denied';
  sample = {...sample, countText: '99 ratings'};
  await send('check');
  assert.equal(monitor.events[0].notification, 'pending');
  assert.ok(monitor.notificationError);
  permission = 'granted';
  await send('check');
  assert.equal(monitor.events[0].notification, 'sent');
  assert.equal(monitor.notificationError, '');
  sample = {...sample, blocked: true};
  for (let i = 0; i < 3; i++) await send('check');
  assert.equal(monitor.baseline.count, 99);
  assert.equal(monitor.status, '采集异常');
  assert.equal(monitor.countObservation.countState,'unavailable');
  assert.equal(monitor.events.filter(event=>event.id.startsWith('count-error-')).length,1);
  assert.equal(monitor.events[0].notification,'sent');
  sample = {...normal, countText: '99 ratings'};
  await send('check');
  assert.equal(monitor.errors, 0);
  assert.equal(monitor.events[0].before.countState,'unavailable');
  assert.equal(monitor.events[0].after.count,99);
  const missingStart=monitor.events.length;
  for(const [countText,noReviewsText,expected] of [['','', 'missing'],['NA','','unavailable'],['','No customer reviews','no_reviews'],['(0)','','valid']]) {
    sample={...normal,countText,noReviewsText};
    await send('check');assert.equal(monitor.countObservation.countState,expected);
    assert.equal(monitor.events[0].after.countState,expected);
    const eventCount=monitor.events.length, noticeCount=notifications.length;
    await send('check');assert.equal(monitor.events.length,eventCount);assert.equal(notifications.length,noticeCount);
  }
  assert.equal(monitor.events.length,missingStart+4);
  assert.equal(monitor.scoreReference.count,0);
  const savedStatus=monitor.countObservation;
  const eventsBeforeWorkerRestart=monitor.events.length;
  await import('../extension/background.js?worker-restart-test');
  await send('check');assert.deepEqual(monitor.countObservation.countState,savedStatus.countState);
  assert.equal(monitor.events.length,eventsBeforeWorkerRestart);
  sample={...normal,countText:'',ratingText:'',offer:{status:'unknown'}};
  await send('check');assert.equal(monitor.countObservation.countState,'missing');
  assert.equal(monitor.scoreReference.count,0);
  assert.equal(monitor.events[0].after.count,null);
  await send('pause');
  const previousReads = reads;
  assert.equal((await send('check')).ok, false);
  assert.equal(reads, previousReads);
  assert.equal(alarm, null);
  assert.equal((await send('start', {url: normal.url, interval: 0})).ok, false);
  await send('start', {url: normal.url, interval: 2});
  assert.equal(alarm.periodInMinutes, 2);
  delete globalThis.chrome;
});
