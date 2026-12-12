import {obligations} from './ledger.js';
import {fundNames,goal} from '../evidence/programmes.js';
import {identifier,requireThat} from '../review/rules.js';

export function statement(plan,events,number) {
  const id=identifier(number,'资金单');
  const state=obligations(events).get(id);
  requireThat(state,'missing_order','找不到该资金单',404);
  let held=0;
  let paid=0;
  const entries=[];
  for(const event of events) {
    if(event.order!==id) continue;
    const {kind,cents}=event;
    switch(kind) {
      case 'commit':
        held+=cents;
        break;
      case 'pay':
        held-=cents;
        paid+=cents;
        break;
      case 'release':
        held-=cents;
        break;
      case 'return':
        paid-=cents;
        break;
    }
    entries.push({
      kind,cents,held,paid,
      day:event.day,
      recorded:event.recorded,
      sequence:event.sequence,
      note:event.note,
    });
  }
  return {
    ...state,
    goalName:goal(plan,state.goal).title,
    fundName:fundNames[state.fund],
    entries,
    committed:entries[0].cents,
    disbursed:entries.filter(row=>row.kind==='pay').reduce((sum,row)=>sum+row.cents,0),
    status:held?'pending':paid?'disbursed':'closed',
  };
}

export function statementText(data) {
  const items=[
    '资金单 '+data.order,
    '成果项 '+data.goalName,
    '资金来源 '+data.fundName,
    '原承诺（分）'+data.committed,
    '待支付（分）'+data.held,
    '净支付（分）'+data.paid,
    '',
  ];
  for(const entry of data.entries) {
    items.push([entry.day,entry.kind,entry.cents,entry.held,entry.paid,entry.note].join('\t'));
  }
  return items.join('\n')+'\n';
}

export function fundingQueue(plan,events) {
  const items={pending:[],disbursed:[],closed:[]};
  for(const entry of obligations(events).values()) {
    const category=entry.held?'pending':entry.paid?'disbursed':'closed';
    items[category].push({
      order:entry.order,goal:goal(plan,entry.goal).title,
      name:fundNames[entry.fund],held:entry.held,paid:entry.paid,lastDay:entry.lastDay,
    });
  }
  for(const category of Object.keys(items)) {
    items[category].sort((left,right)=>left.lastDay.localeCompare(right.lastDay)||left.order.localeCompare(right.order));
  }
  return items;
}
