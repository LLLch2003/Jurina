import test from 'node:test';
import assert from 'node:assert/strict';
import {parseUsdPrice,validateOffer,compareOffers} from '../extension/offer.mjs';
const offer=(price='$55.55',seller='Woot',id='SELLER001')=>validateOffer({status:'available',priceText:price,seller,sellerUrl:`https://www.amazon.com/sp?seller=${id}`},'2026-10-16T01:00:00Z');
test('price parser accepts exact USD and rejects ranges, other currencies and missing values',()=>{
  assert.equal(parseUsdPrice('$55.55'),55.55);
  assert.equal(parseUsdPrice('US$1,234.50'),1234.5);
  assert.equal(parseUsdPrice('USD 55.55'),55.55);
  assert.equal(parseUsdPrice('$0.00'),0);
  for(const text of ['','CA$55.55','€55.55','$55.55 - $69.99','55.55','List Price: $69.99']) assert.equal(parseUsdPrice(text),null);
  assert.equal(parseUsdPrice('$55.55','CAD - Canadian Dollar'),null);
});
test('price and seller changes notify independently, same seller identity does not',()=>{
  assert.equal(compareOffers(offer(),offer('$49.99')).length,1);
  assert.equal(compareOffers(offer(),offer('$55.55','Other Shop','OTHER001')).length,1);
  assert.equal(compareOffers(offer(),offer('$49.99','Other Shop','OTHER001')).length,2);
  assert.deepEqual(compareOffers(offer(),offer('$55.55','WOOT Inc.')),[]);
  assert.ok(compareOffers(offer(),offer('$55.55','Woot','DIFFERENT001'))[0].includes('DIFFERENT001'));
  assert.deepEqual(compareOffers(null,offer()),[]);
});
test('no buybox is distinct from missing data; upgrade and partial reads never generate false changes',()=>{
  const unavailable=validateOffer({status:'unavailable'},'now');
  const missing=validateOffer({status:'available',priceText:'',seller:'Woot'},'now');
  assert.equal(unavailable.status,'unavailable');assert.equal(unavailable.price,null);
  assert.equal(missing.status,'unknown');assert.equal(missing.price,null);
  assert.deepEqual(compareOffers(offer(),missing),[]);
  assert.equal(compareOffers(offer(),unavailable).length,1);
  assert.equal(compareOffers(unavailable,offer()).length,1);
  assert.deepEqual(compareOffers(undefined,offer()),[]);
});
