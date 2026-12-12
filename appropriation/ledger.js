import {goal,workDay} from '../evidence/programmes.js';
import {identifier,integer,requireThat,text} from '../review/rules.js';
import {forGoal} from '../review/custody.js';

export function balances(plan,events,through='9999-12-31') {
  const entries=new Map(Object.entries(plan.funds).map(([fund,limit])=>[
    fund,{fund,limit,held:0,paid:0,released:0,returned:0,free:limit},
  ]));
  for (const event of events) {
    if(!event.fund||event.day>=through) continue;
    const account=entries.get(event.fund);
    if(event.kind==='commit') account.held+=event.cents;
    if(event.kind==='pay') {
      account.held-=event.cents;
      account.paid+=event.cents;
    }
    if(event.kind==='release') {
      account.held-=event.cents;
      account.released+=event.cents;
    }
    if(event.kind==='return') {
      account.paid-=event.cents;
      account.returned+=event.cents;
    }
    account.free=account.limit-account.held-account.paid;
  }
  return [...entries.values()];
}

export function obligations(events) {
  const entries=new Map();
  for(const row of events) {
    if (!row.order) continue;
    if(row.kind==='commit') entries.set(row.order,{
      order:row.order,goal:row.goal,day:row.day,fund:row.fund,held:row.cents,paid:0,lastDay:row.day,
    });
    else {
      const item=entries.get(row.order);
      if(row.kind==='pay') {
        item.held-=row.cents;
        item.paid+=row.cents;
      }
      if(row.kind==='release') item.held-=row.cents;
      if(row.kind==='return') item.paid-=row.cents;
      item.lastDay=row.day;
    }
  }
  return entries;
}

export function outgoing(plan,events,kind,input,today) {
  const order=identifier(input.order,'资金单');
  const existing=obligations(events).get(order);
  const day=workDay(plan,input.day,today);
  const cents=integer(input.cents,1,99999999,'金额');
  const note=text(input.note,'资金用途');
  if(kind==='commit') {
    requireThat(!existing,'duplicate_order','资金单已登记');
    const item=goal(plan,input.goal);
    const account=balances(plan,events).find(row=>row.fund===item.fund);
    requireThat(cents<=account.free,'balance','剩余资金额度不足',409,{available:account.free});
    return {kind,order,day,cents,note,goal:item.id,fund:item.fund};
  }
  requireThat(existing,'missing_order','找不到该资金单',404);
  requireThat(day>=existing.lastDay,'order_date','资金动作日期早于该单的上一步',422);
  if(kind==='pay') {
    // 复尺争议未结清时，累计净实付受无争议确认量对应的承诺上限约束；既有超付款项不回滚。
    const custody=forGoal(plan,events,existing.goal,events.length);
    if(custody.disputed>0) {
      const room=custody.cap-custody.paid;
      requireThat(cents<=room,'funds_held','复尺争议未结清，该成果项暂不能新增支付',409,
        {available:Math.max(0,room),cap:custody.cap,paid:custody.paid,overpaid:custody.overpaid});
    }
  }
  const maximum=kind==='return'?existing.paid:existing.held;
  requireThat(cents<=maximum,'order_balance','资金单剩余可办理金额不足',409,{available:maximum});
  return {kind,order,day,cents,note,goal:existing.goal,fund:existing.fund};
}

export function inWindow(events,from,through) {
  return events.filter(row=>row.fund&&row.day>=from&&row.day<through);
}
