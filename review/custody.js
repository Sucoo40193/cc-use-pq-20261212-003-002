import {latest,reportedOf,confirmedOf,disputedOf} from '../evidence/journal.js';

export function netPaid(events,goalId,cutoff=Infinity) {
  let sum=0;
  for(const event of events) {
    if(event.sequence>cutoff||event.goal!==goalId) continue;
    if(event.kind==='pay') sum+=event.cents;
    if(event.kind==='return') sum-=event.cents;
  }
  return sum;
}

export function committed(events,goalId,cutoff=Infinity) {
  let sum=0;
  for(const event of events) {
    if(event.sequence>cutoff||event.goal!==goalId) continue;
    if(event.kind==='commit') sum+=event.cents;
    if(event.kind==='release') sum-=event.cents;
  }
  return sum;
}

// 每项成果的申报量、无争议确认量和争议待核量取当前有效凭证的口径；
// 争议未结清时，项目承诺上限按无争议确认量相对目标量的比例折算，整分向下取整。
export function progress(plan,events,cutoff=Infinity) {
  const active=latest(events,cutoff);
  return plan.goals.map(item=>{
    let reported=0;
    let confirmed=0;
    let disputed=0;
    for(const event of active) {
      if(event.goal!==item.id||event.kind==='void') continue;
      reported+=reportedOf(event);
      confirmed+=confirmedOf(event);
      disputed+=disputedOf(event);
    }
    const promise=committed(events,item.id,cutoff);
    const cap=disputed>0
      ? Math.min(promise,Math.floor(promise*Math.min(confirmed,item.target)/item.target))
      : null;
    const paid=netPaid(events,item.id,cutoff);
    const overpaid=disputed>0?Math.max(0,paid-cap):0;
    const payable=cap===null?Math.max(0,promise-paid):Math.max(0,cap-paid);
    return {goal:item.id,title:item.title,unit:item.unit,target:item.target,
      reported,confirmed,disputed,promise,paid,cap,overpaid,payable};
  });
}

export function forGoal(plan,events,goalId,cutoff) {
  return progress(plan,events,cutoff).find(row=>row.goal===goalId);
}
