const normalize = value => String(value || '').normalize('NFKC').replace(/\s+/g,' ').trim();
export function parseUsdPrice(value, hint='') {
  const currency=String(hint).match(/\b[A-Z]{3}\b/)?.[0];
  if (currency && currency !== 'USD') return null;
  const match=normalize(value).match(/^(?:US\$|USD\s*\$?|\$)\s*((?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d{1,2})?)\s*(?:USD)?$/i);
  if (!match) return null;
  const amount=Number(match[1].replace(/,/g,''));
  return Number.isFinite(amount) && amount>=0 ? Math.round(amount*100)/100 : null;
}
export function validateOffer(raw, collectedAt) {
  const base={status:'unknown',price:null,currency:'USD',priceText:normalize(raw?.priceText),seller:normalize(raw?.seller),sellerId:'',sellerUrl:'',
    source:normalize(raw?.source),collectedAt,note:normalize(raw?.note)};
  if (raw?.status === 'unavailable') return {...base,status:'unavailable',seller:'',note:base.note || '暂无可购买的购物车报价'};
  const price=parseUsdPrice(raw?.priceText,raw?.currencyHint);
  try {
    const url=new URL(raw?.sellerUrl);
    if(url.protocol==='https:' && url.hostname==='www.amazon.com' && !url.username && !url.password) {
      base.sellerUrl=url.href;
      const id=url.searchParams.get('seller') || url.searchParams.get('me');
      if (/^[A-Z0-9]{5,30}$/i.test(id || '')) base.sellerId=id.toUpperCase();
    }
  } catch {}
  if (raw?.status==='available' && price!==null && base.seller && base.seller.length<=200
      && !/^(?:sold by|ships from|销售方|发货方|未读取|unknown)$/i.test(base.seller)) {
    return {...base,status:'available',price,note:''};
  }
  return {...base,note:base.note || '购物车价格或售卖方未完整读取，保留上次有效报价基准'};
}
export const knownOffer=offer=>['available','unavailable'].includes(offer?.status);
export function compareOffers(previous,current) {
  if(!knownOffer(previous) || !knownOffer(current)) return [];
  if(previous.status!==current.status) return [`购物车报价：${previous.status==='available'?'可购买':'暂无报价'} → ${current.status==='available'?'可购买':'暂无报价'}`];
  if(current.status!=='available') return [];
  const changes=[];
  if(previous.price!==current.price) changes.push(`价格（USD）：$${previous.price.toFixed(2)} → $${current.price.toFixed(2)}`);
  const sellerChanged=previous.sellerId && current.sellerId ? previous.sellerId!==current.sellerId
    : normalize(previous.seller).toLowerCase()!==normalize(current.seller).toLowerCase();
  if(sellerChanged) changes.push(`购物车售卖方：${sellerTransition(previous,current)}`);
  return changes;
}
export function offerPrice(offer) {return offer?.status==='available' ? `$${offer.price.toFixed(2)}` : offer?.status==='unavailable' ? '暂无报价' : offer ? '未完整读取' : '未采集';}
export function offerSeller(offer) {return offer?.status==='available' ? offer.seller : offer?.status==='unavailable' ? '暂无购物车售卖方' : offer ? '未完整读取' : '未采集';}
export const offerStatus=offer=>offer?.status==='available'?'可购买':offer?.status==='unavailable'?'暂无报价':offer?'待核对':'未采集';
export function sellerTransition(previous,current) {
  const sameName=previous?.seller && normalize(previous.seller).toLowerCase()===normalize(current?.seller).toLowerCase();
  const showIds=sameName && previous.sellerId && current.sellerId && previous.sellerId!==current.sellerId;
  return `${offerSeller(previous)}${showIds?'（'+previous.sellerId+'）':''} → ${offerSeller(current)}${showIds?'（'+current.sellerId+'）':''}`;
}
