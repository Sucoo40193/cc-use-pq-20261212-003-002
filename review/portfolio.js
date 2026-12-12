import {fundNames,period,programmes} from '../evidence/programmes.js';
import {requireThat} from './rules.js';

export function summary(periodId,readReport) {
  const window=period(periodId);
  const missing=[];
  const released=[];
  const funds=Object.keys(fundNames).map(id=>({
    id,name:fundNames[id],paid:0,held:0,limit:0,net:0,
  }));
  for(const plan of programmes) {
    const record=readReport(plan.id,window.id);
    if(!record) {
      missing.push({id:plan.id,name:plan.name,area:plan.area});
      continue;
    }
    const entries=record.accounts;
    for(const account of entries) {
      const target=funds.find(row=>row.id===account.fund);
      target.limit+=account.limit;
      target.paid+=account.paid;
      target.held+=account.held;
      target.net+=account.periodPaid;
    }
    released.push({
      id:plan.id,name:plan.name,area:plan.area,
      issued:record.issued,covered:record.coverage,
      totalGoals:record.goals.length,revision:record.revision,
    });
  }
  return {
    window,
    released,
    missing,
    counts:{released:released.length,missing:missing.length,all:programmes.length},
    accounts:funds,
  };
}

export function comparePeriods(current,prior) {
  requireThat(current.window.id!==prior.window.id,'same_period','请选择不同期间',422);
  const common=new Set(prior.released.map(row=>row.id));
  const shared=current.released.filter(row=>common.has(row.id));
  const newReports=current.released.filter(row=>!common.has(row.id));
  const present=new Set(current.released.map(row=>row.id));
  const absent=prior.released.filter(row=>!present.has(row.id));
  return {
    left:prior.window.title,
    right:current.window.title,
    shared:shared.map(row=>{
      const baseline=prior.released.find(old=>old.id===row.id);
      return {id:row.id,name:row.name,prior:baseline.covered,current:row.covered,difference:row.covered-baseline.covered};
    }),
    newReports:newReports.map(row=>row.name),
    absent:absent.map(row=>row.name),
  };
}
