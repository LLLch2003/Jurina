import {validateOffer} from './offer.mjs';
import {classifyCount} from './count-state.mjs';
export const DEFAULT_URL = '';

export function productFromUrl(value) {
  const url = new URL(value);
  if (url.protocol !== 'https:' || url.hostname !== 'www.amazon.com' || url.username || url.password) {
    throw new Error('请输入 https://www.amazon.com 的商品链接');
  }
  const asin = url.pathname.match(/\/(?:dp|gp\/product)\/([A-Z0-9]{10})(?:\/|$)/i)?.[1]?.toUpperCase();
  if (!asin) throw new Error('链接中没有有效的10位ASIN');
  return {asin, url: `https://www.amazon.com/dp/${asin}?th=1`};
}

export function parseRating(value) {
  const match = String(value || '').match(/(?:^|\s)([0-5](?:[.,]\d+)?)\s*(?:out of 5|von 5|sur 5|de 5|\/\s*5|颗星|星|5つ星)/i)
    || String(value || '').match(/^\s*([0-5](?:[.,]\d+)?)\s*$/);
  const rating = match ? Number(match[1].replace(',', '.')) : NaN;
  return Number.isFinite(rating) && rating > 0 && rating <= 5 ? rating : null;
}

export function parseCount(value) {
  // 只接受精确整数。1K、500+等缩略标签不能当成精确评分数。
  const text = String(value || '').replace(/[\u00a0\u202f]/g, ' ');
  if (/[\d]\s*[kKmM+]/.test(text)) return null;
  const match = text.match(/^\s*\(\s*([\d][\d, .]*)\s*\)\s*$/)
    || text.match(/^\s*([\d][\d, .]*)\s*(?:global\s+)?(?:ratings?|(?:customer )?reviews?|个评分|条评分|条评论|个评价|則評分|則評論)\s*$/i);
  if (!match) return null;
  const count = Number(match[1].replace(/[, .]/g, ''));
  return Number.isSafeInteger(count) && count >= 0 ? count : null;
}

export function compare(previous, current) {
  if (!previous) return [];
  const changes = [];
  if (Number.isFinite(previous.rating) && Number.isFinite(current.rating) && previous.rating !== current.rating) changes.push(`评分：${previous.rating} → ${current.rating}`);
  if (Number.isFinite(previous.count) && Number.isFinite(current.count) && previous.count !== current.count) changes.push(`评分数：${previous.count.toLocaleString('en-US')} → ${current.count.toLocaleString('en-US')}`);
  return changes;
}

export function validateObservation(raw, expectedAsin) {
  if (raw.blocked) throw new Error('页面要求验证或登录，请打开采集页处理后重试');
  if (raw.asin !== expectedAsin || (raw.selectedAsin && raw.selectedAsin !== expectedAsin)) {
    throw new Error('商品身份不一致，本次不更新评分基准');
  }
  if (!raw.title) throw new Error('商品正文未加载完成');
  const rating = parseRating(raw.ratingText);
  const count = parseCount(raw.countText);
  const collectedAt=new Date().toISOString();
  const offer=validateOffer(raw.offer,collectedAt);
  const countStatus=classifyCount(count,raw.countText,raw.noReviewsText);
  return {asin: expectedAsin, title: raw.title, rating, count, ratingText: raw.ratingText,
    countText: raw.countText || raw.noReviewsText || '',countState:countStatus, countAriaLabel: raw.countAriaLabel || '',
    collectedAt, url: raw.url,offer,scoreWarning:rating===null || count===null ? '评分或评分数未完整读取，购物车报价继续独立监控' : ''};
}
