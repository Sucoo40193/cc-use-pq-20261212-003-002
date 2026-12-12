import {goal,workDay} from './programmes.js';
import {identifier,integer,requireThat,text} from '../review/rules.js';

function evidenceId(value) {
  return identifier(value,'凭证');
}

export function latest(events,limit=Infinity) {
  const available=new Map();
  for (const event of events) {
    if (event.sequence>limit) break;
    if (event.kind==='report'||event.kind==='correct'||event.kind==='void') {
      available.set(event.proof,event);
    }
  }
  return [...available.values()];
}

export function draftEntry(plan,history,kind,input,today) {
  const proof=evidenceId(input.proof);
  const prior=latest(history).find(row=>row.proof===proof);
  if(kind==='report') requireThat(!prior,'exists','该凭证编号已使用');
  else {
    requireThat(prior && prior.kind!=='void','missing','没有可更正的现行凭证',404);
    requireThat(input.expected===prior.sequence,'stale_proof','该凭证已经更新',409,{sequence:prior.sequence});
  }
  if(kind==='void') return {...prior,kind,previous:prior.sequence,note:text(input.note,'作废说明')};
  const target=goal(plan,input.goal);
  requireThat(input.role===target.assignee,'wrong_role','只有该成果的核对组才能提交',422);
  const day=workDay(plan,input.day,today);
  const amount=integer(input.amount,1,target.target*2,'成果数量');
  const note=text(input.note,'查验说明');
  return {kind,proof,goal:target.id,role:target.assignee,day,amount,note,previous:prior?.sequence??null};
}

export function proofHistory(history,proof) {
  const id=evidenceId(proof);
  const matches=history.filter(event=>event.proof===id);
  requireThat(matches.length,'missing','找不到该凭证',404);
  return matches;
}

export function byGoal(events,window,cutoff) {
  const active=latest(events,cutoff);
  const items=new Map();
  for(const entry of active) {
    if(entry.kind==='void'||entry.day<window.from||entry.day>=window.through) continue;
    const collection=items.get(entry.goal)??[];
    collection.push(entry);
    items.set(entry.goal,collection);
  }
  return items;
}
