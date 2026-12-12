import {goal,workDay} from './programmes.js';
import {identifier,integer,requireThat,text} from '../review/rules.js';

const lifecycle=new Set(['report','correct','void']);
const reviewKinds=new Set(['challenge','adjudicate']);

function evidenceId(value) {
  return identifier(value,'凭证');
}

function decorate(base,reviews) {
  if(!reviews.length||base.kind==='void') return base;
  let challenge=null;
  for(const event of reviews) if(event.kind==='challenge') challenge=event;
  if(!challenge) return base;
  const reported=base.amount;
  const later=reviews.filter(event=>event.kind==='adjudicate'&&event.sequence>challenge.sequence);
  const confirmed=Math.min(reported,challenge.confirmed+later.reduce((sum,event)=>sum+event.confirmed,0));
  const contributions=[];
  if(challenge.confirmed>0) contributions.push({amount:challenge.confirmed,day:base.day,basis:'original'});
  for(const ruling of later) {
    if(ruling.confirmed<=0) continue;
    contributions.push({
      amount:ruling.confirmed,
      day:ruling.outcome==='original'?base.day:ruling.day,
      basis:ruling.outcome,
    });
  }
  return {...base,sequence:reviews.at(-1)?.sequence??base.sequence,baseSequence:base.sequence,
    reported,confirmed,disputed:Math.max(0,reported-confirmed),
    reviews:reviews.filter(event=>event.sequence>=challenge.sequence),contributions};
}

export function latest(events,limit=Infinity) {
  const available=new Map();
  const reviewLog=new Map();
  for (const event of events) {
    if (event.sequence>limit) break;
    if (lifecycle.has(event.kind)) {
      available.set(event.proof,event);
      reviewLog.set(event.proof,[]);
    } else if (reviewKinds.has(event.kind)&&available.has(event.proof)) {
      reviewLog.get(event.proof).push(event);
    }
  }
  return [...available.values()].map(base=>decorate(base,reviewLog.get(base.proof)??[]));
}

function openPrior(plan,history,proof) {
  const prior=latest(history).find(row=>row.proof===proof);
  requireThat(prior,'missing','找不到该凭证',404);
  requireThat(prior.kind!=='void','voided','该凭证已作废，不能继续办理',409);
  return prior;
}

function reportedOf(row) {
  return row.reported??row.amount??0;
}
function confirmedOf(row) {
  return row.confirmed??row.amount??0;
}
function disputedOf(row) {
  return row.disputed??0;
}

export function challengeEntry(plan,history,input,today) {
  const proof=evidenceId(input.proof);
  const prior=openPrior(plan,history,proof);
  requireThat(input.role==='audit','wrong_role','只有核证组才能登记复尺异议',422);
  requireThat(input.expected===prior.sequence,'stale_proof','该凭证已经更新',409,{sequence:prior.sequence});
  requireThat(disputedOf(prior)===0,'under_review','该凭证已有未结清的复尺异议',409,{disputed:disputedOf(prior)});
  const target=goal(plan,prior.goal);
  const reported=reportedOf(prior);
  const value=input.confirmed??input.uncontested??input.confirmedAmount??input.amount;
  const confirmed=integer(value,0,Number.MAX_SAFE_INTEGER,'无争议确认量');
  requireThat(confirmed<=reported,'disputed_balance','无争议确认量超过申报量',409,{available:reported});
  const note=text(input.note,'异议说明');
  const day=input.day===undefined?today:workDay(plan,input.day,today);
  return {kind:'challenge',proof,goal:target.id,role:'audit',reported,confirmed,
    disputed:reported-confirmed,day,note,previous:prior.sequence};
}

function outcomeOf(input) {
  const value=input.outcome??input.basis??input.result??input.ruling;
  if(['original','occurrence','retroactive','original-date','原期','原发生日'].includes(value)) return 'original';
  if(['rework','rectified','later','remediation','返工','整改'].includes(value)) return 'rework';
  requireThat(false,'outcome','请选择原发生日追认或返工达标',422);
}

export function adjudicationEntry(plan,history,input,today) {
  const proof=evidenceId(input.proof);
  const prior=openPrior(plan,history,proof);
  requireThat(input.role==='audit','wrong_role','只有核证组才能作出复查裁定',422);
  requireThat(input.expected===prior.sequence,'stale_proof','该凭证已经更新',409,{sequence:prior.sequence});
  const remaining=disputedOf(prior);
  requireThat(remaining>0,'no_dispute','该凭证没有待核的争议量',409,{available:0});
  const target=goal(plan,prior.goal);
  const value=input.confirmed??input.amount??input.points??input.quantity;
  const confirmed=integer(value,0,Number.MAX_SAFE_INTEGER,'裁定确认量');
  requireThat(confirmed<=remaining,'disputed_balance','裁定确认量超过剩余争议量',409,{available:remaining});
  const outcome=outcomeOf(input);
  const day=outcome==='original'?prior.day:workDay(plan,input.day,today);
  if(outcome==='rework') requireThat(day>=prior.day,'day','返工达标日期早于原发生日期',422);
  const note=text(input.note,'裁定说明');
  return {kind:'adjudicate',proof,goal:target.id,role:'audit',confirmed,outcome,day,note,
    previous:prior.sequence};
}

export function draftEntry(plan,history,kind,input,today) {
  const proof=evidenceId(input.proof);
  const prior=latest(history).find(row=>row.proof===proof);
  if(kind==='report') requireThat(!prior,'exists','该凭证编号已使用');
  else {
    requireThat(prior && prior.kind!=='void','missing','没有可更正的现行凭证',404);
    requireThat(input.expected===prior.sequence,'stale_proof','该凭证已经更新',409,{sequence:prior.sequence});
    requireThat(disputedOf(prior)===0,'under_review','复尺异议结清前不能更正或作废',409,
      {disputed:disputedOf(prior)});
  }
  if(kind==='void') {
    const plain={...prior};
    for(const key of ['reviews','contributions','reported','confirmed','disputed','baseSequence']) delete plain[key];
    return {...plain,kind,previous:prior.sequence,note:text(input.note,'作废说明')};
  }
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
    if(entry.kind==='void') continue;
    const contributions=entry.contributions??[{amount:entry.amount,day:entry.day}];
    const disputed=disputedOf(entry);
    const touches=contributions.some(cell=>cell.day>=window.from&&cell.day<window.through)
      || (disputed>0&&entry.day>=window.from&&entry.day<window.through);
    if(!touches) continue;
    const collection=items.get(entry.goal)??[];
    collection.push(entry);
    items.set(entry.goal,collection);
  }
  return items;
}

export {reportedOf,confirmedOf,disputedOf};
