import test from 'node:test';
import assert from 'node:assert/strict';
import {classifyCount,compareCount,countExport,countDisplay} from '../extension/count-state.mjs';
test('count states distinguish zero, missing, NA and No customer reviews',()=>{
  assert.equal(classifyCount(0,'0 ratings'),'valid');
  assert.equal(classifyCount(null,''),'missing');
  for(const text of ['NA','N/A','无法取得','garbled data']) assert.equal(classifyCount(null,text),'unavailable');
  assert.equal(classifyCount(null,'No customer reviews'),'no_reviews');
  assert.equal(classifyCount(null,'','No customer reviews'),'no_reviews');
  assert.equal(classifyCount(20,'20 ratings','No customer reviews'),'valid');
});
test('state transitions and recovery notify once; missing values never become zero',()=>{
  const valid={count:20};
  for(const countState of ['missing','unavailable','no_reviews']) {
    const abnormal={count:null,countState};
    assert.equal(compareCount(valid,abnormal).length,1);
    assert.deepEqual(compareCount(abnormal,{...abnormal}),[]);
    assert.equal(compareCount(abnormal,valid).length,1);
    assert.equal(typeof countExport(abnormal),'string');
    assert.ok(!countDisplay(abnormal).includes('20'));
    assert.equal(compareCount(null,abnormal).length,1);
  }
  assert.deepEqual(compareCount(null,valid),[]);
  assert.deepEqual(compareCount(valid,{count:20,countState:'valid'}),[]);
  assert.equal(countExport({count:0}),0);
  assert.equal(compareCount({count:20},{count:0}).length,1);
});
