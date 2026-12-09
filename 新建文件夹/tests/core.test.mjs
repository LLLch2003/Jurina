import test from 'node:test';
import assert from 'node:assert/strict';
import {productFromUrl, parseCount, parseRating, validateObservation, compare} from '../extension/core.mjs';

test('canonical URL rejects other sites and accepts product paths', () => {
  assert.equal(productFromUrl('https://www.amazon.com/title/dp/B000000001/ref=abc?th=1').asin, 'B000000001');
  assert.equal(productFromUrl('https://www.amazon.com/gp/product/B000000001').url, 'https://www.amazon.com/dp/B000000001?th=1');
  for (const value of ['https://www.amazon.com.evil.test/dp/B000000001', 'http://www.amazon.com/dp/B000000001', 'https://www.amazon.com/s?k=ratings']) {
    assert.throws(() => productFromUrl(value));
  }
});
test('parses exact page counts and rejects approximations', () => {
  assert.equal(parseCount('1,234 ratings'), 1234);
  assert.equal(parseCount(' 20 global ratings '), 20);
  assert.equal(parseCount('1 234 ratings'), 1234);
  assert.equal(parseCount('0 ratings'), 0);
  assert.equal(parseCount('27 个评分'), 27);
  assert.equal(parseCount('(8)'), 8);
  assert.equal(parseCount('(1,234)'), 1234);
  assert.equal(parseCount('8 Reviews'), 8);
  for (const text of ['', '1K ratings', '500+ ratings', 'Customers say 100 ratings', '4.5 out of 5 stars']) assert.equal(parseCount(text), null);
});
test('parses rating strings safely', () => {
  assert.equal(parseRating('4.5 out of 5 stars'), 4.5);
  assert.equal(parseRating('4,8 von 5 Sternen'), 4.8);
  assert.equal(parseRating('4.6 颗星'), 4.6);
  for (const text of ['', '6 out of 5 stars', '0 out of 5 stars']) assert.equal(parseRating(text), null);
});
test('validates ASIN and missing data before changing baseline', () => {
  const raw = {asin: 'B000000001', selectedAsin: 'B000000001', title: 'Product', ratingText: '4.5 out of 5 stars', countText: '20 ratings', url: 'https://www.amazon.com/dp/B000000001'};
  assert.equal(validateObservation(raw, raw.asin).count, 20);
  assert.throws(() => validateObservation({...raw, selectedAsin: 'B000000000'}, raw.asin));
  assert.equal(validateObservation({...raw, countText: ''}, raw.asin).countState,'missing');
  assert.throws(() => validateObservation({...raw, blocked: true}, raw.asin));
  const quoteOnly=validateObservation({...raw,ratingText:'',countText:'',offer:{status:'available',priceText:'$55.55',seller:'Woot'}},raw.asin);
  assert.equal(quoteOnly.rating,null);assert.equal(quoteOnly.count,null);
  assert.equal(quoteOnly.offer.price,55.55);assert.ok(quoteOnly.scoreWarning);
});
test('both increase and decrease notify, baseline and identical samples do not', () => {
  const sample = {rating: 4.5, count: 100};
  assert.deepEqual(compare(null, sample), []);
  assert.deepEqual(compare(sample, {...sample}), []);
  assert.equal(compare(sample, {rating: 4.4, count: 101}).length, 2);
  assert.equal(compare(sample, {rating: 4.6, count: 99}).length, 2);
});
