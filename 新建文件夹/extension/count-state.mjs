export const COUNT_LABELS={valid:'正常',missing:'评分数未显示',unavailable:'评分数无法取得',no_reviews:'No customer reviews（暂无买家评论）'};
export function countState(observation) {
  return observation?.countState || (Number.isFinite(observation?.count)?'valid':null);
}
export function countDisplay(observation) {
  const status=countState(observation);
  return status==='valid' ? observation.count.toLocaleString('en-US') : COUNT_LABELS[status] || '未采集';
}
export function classifyCount(count,text,emptyText='') {
  if(Number.isFinite(count)) return 'valid';
  const value=String(text || emptyText || '').trim();
  if(/^(?:no customer reviews|no reviews yet|暂无(?:买家)?评论|尚无(?:买家)?评论|目前没有客户评论)[.!。]?$/i.test(value)) return 'no_reviews';
  return value ? 'unavailable' : 'missing';
}
export function compareCount(previous,current) {
  const before=countState(previous),after=countState(current);
  if(!after) return [];
  if(!before) return after==='valid'?[]:[`评分数状态：未采集 → ${countDisplay(current)}`];
  if(before!==after || (after==='valid' && previous.count!==current.count)) {
    return [`评分数：${countDisplay(previous)} → ${countDisplay(current)}`];
  }
  return [];
}
export function countExport(observation) {
  return countState(observation)==='valid'?observation.count:countState(observation)?countDisplay(observation):null;
}
