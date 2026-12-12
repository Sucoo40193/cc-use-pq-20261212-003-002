import {byGoal,reportedOf,confirmedOf,disputedOf} from '../evidence/journal.js';
import {fundNames,period} from '../evidence/programmes.js';
import {balances,inWindow} from '../appropriation/ledger.js';
import {requireThat} from './rules.js';
import {progress} from './custody.js';

function contributionsOf(entry,from,through) {
  const cells=entry.contributions??[{amount:entry.amount,day:entry.day,basis:'original'}];
  return cells.filter(cell=>cell.day>=from&&cell.day<through);
}

export function projection(plan,events,window,revision) {
  const scoped=events.filter(row=>row.sequence<=revision);
  const groups=byGoal(scoped,window,revision);
  const spending=inWindow(scoped,window.from,window.through);
  const custody=new Map(progress(plan,scoped,revision).map(row=>[row.goal,row]));
  const goals=plan.goals.map(item=>{
    const proof=groups.get(item.id)??[];
    let completed=0;
    let reported=0;
    let disputed=0;
    let reworked=0;
    for(const entry of proof) {
      const cells=contributionsOf(entry,window.from,window.through);
      completed+=cells.reduce((sum,cell)=>sum+cell.amount,0);
      reworked+=cells.filter(cell=>cell.basis==='rework').reduce((sum,cell)=>sum+cell.amount,0);
      if(entry.day>=window.from&&entry.day<window.through) {
        reported+=reportedOf(entry);
        disputed+=disputedOf(entry);
      }
    }
    const related=spending.filter(row=>row.goal===item.id);
    const paid=related.reduce((sum,row)=>sum+(row.kind==='pay'?row.cents:row.kind==='return'?-row.cents:0),0);
    const review=custody.get(item.id);
    return {id:item.id,title:item.title,unit:item.unit,target:item.target,completed,reported,disputed,
      reworked,paid,proof:proof.map(row=>row.proof),
      confirmed:review.confirmed,reviewDisputed:review.disputed,
      promise:review.promise,cap:review.cap,overpaid:review.overpaid,
      payable:review.cap===null?Math.max(0,review.promise-review.paid):Math.max(0,review.cap-review.paid)};
  });
  const attention=[];
  for(const row of goals) {
    if(!row.proof.length && row.paid>0) {
      attention.push({
        goal:row.id,title:row.title,reason:'payment_without_proof',
        text:'本期有净支付，尚未登记成果凭证',
      });
    }
    if(row.completed>row.target) {
      attention.push({
        goal:row.id,title:row.title,reason:'above_target',
        text:'核对确认值超过原目标，请复查覆盖范围',
      });
    }
    if(row.disputed>0) {
      attention.push({
        goal:row.id,title:row.title,reason:'review_dispute',
        text:'复尺异议待核 '+row.disputed+' '+row.unit+'，本期只计入无争议部分',
      });
    }
    if(row.overpaid>0) {
      attention.push({
        goal:row.id,title:row.title,reason:'overpaid_hold',
        text:'超付待核 '+String(row.overpaid/100)+' 元，争议结清或确认量提高前暂缓新增支付',
      });
    }
  }
  const starting=balances(plan,scoped,window.from);
  const ending=balances(plan,scoped,window.through);
  const accounts=ending.map((row,index)=>({...row,name:fundNames[row.fund],
    periodPaid:row.paid-starting[index].paid,periodHeld:row.held-starting[index].held,
    overpaid:goals.filter(item=>plan.goals.find(goal=>goal.id===item.id).fund===row.fund)
      .reduce((sum,item)=>sum+item.overpaid,0),
  }));
  return {programme:plan.id,name:plan.name,window,revision,goals,accounts,attention,
    coverage:goals.filter(row=>row.completed>=row.target).length};
}

export function publishReport(plan,events,reportId,revision,today) {
  const window=period(reportId);
  requireThat(today>=window.through,'active_period','本期结束后才能签发',409);
  const report=projection(plan,events,window,revision);
  requireThat(report.goals.some(row=>row.proof.length),'no_evidence','本期没有经登记的成果凭证');
  return {...report,id:reportId,issued:today};
}

export function differences(before,after) {
  requireThat(before.programme===after.programme&&before.window.id===after.window.id,
    'different_period','仅能比较同项目同期间的版本',422);
  const goals=after.goals.map(row=>{
    const old=before.goals.find(item=>item.id===row.id);
    return {id:row.id,title:row.title,unit:row.unit,
      published:old.completed,current:row.completed,change:row.completed-old.completed,
      publishedReported:old.reported??old.completed,currentReported:row.reported,
      publishedDisputed:old.disputed??0,currentDisputed:row.disputed,
      confirmed:row.confirmed,cap:row.cap,overpaid:row.overpaid,
      publishedPaid:old.paid,currentPaid:row.paid,paidChange:row.paid-old.paid};
  });
  const accounts=after.accounts.map(row=>{
    const old=before.accounts.find(item=>item.fund===row.fund);
    return {fund:row.fund,name:row.name,original:old.periodPaid,current:row.periodPaid,
      retained:row.held,available:row.free,overpaid:row.overpaid};
  });
  return {window:after.window.id,programme:before.programme,issued:before.issued,
    initialRevision:before.revision,currentRevision:after.revision,goals,accounts};
}

export function printable(report) {
  const heading=[report.name+' · '+report.window.title,
    '数据截止版次 '+report.revision,'签发 '+report.issued,'',
    '正式完成数只计入无争议确认量；复尺异议待核量单独披露。',''];
  const lines=report.goals.map(row=>[
    row.title,row.completed+' / '+row.target+' '+row.unit+(row.unit==='处'?'（无争议）':''),
    '申报 '+String(row.reported??row.completed)+' '+row.unit,
    '争议待核 '+String(row.disputed??0)+' '+row.unit,
    '期间净支付 '+String(row.paid/100)+' 元',
    '凭证 '+(row.proof.join('、')||'无'),
  ].join(' · '));
  const matters=report.goals.filter(row=>(row.disputed??0)>0).map(row=>
    '争议待核 · '+row.title+' · 申报 '+row.reported+' '+row.unit+' · 无争议 '+row.completed+
    ' '+row.unit+' · 待核 '+row.disputed+' '+row.unit);
  const money=report.accounts.map(row=>[row.name,'额度 '+row.limit/100,'待支付 '+row.held/100,
    '累计实付 '+row.paid/100,'剩余 '+row.free/100].join(' · '));
  return [...heading,...lines,...matters,'',...money,''].join('\n');
}
