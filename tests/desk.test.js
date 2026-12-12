import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {counter} from '../counter/desk.js';
import {date,identifier,integer,text as label} from '../review/rules.js';
import {directory,programme,period,inPeriod} from '../evidence/programmes.js';

const fixed=()=>new Date('2027-01-03T00:00:00Z');
const harbour='harbour';
const evidence={proof:'ramp-one',goal:'ramp',role:'works',amount:3,day:'2026-09-28',note:'现场复核'};
const credit={order:'ramp-main',goal:'ramp',cents:28000,day:'2026-09-26',note:'施工'};
const disbursement={order:'ramp-main',cents:12000,day:'2026-09-27',note:'办理'};
function use(t,path=':memory:',clock=fixed) {
  const model=counter(path,clock);
  t.after(()=>model.close());
  return model;
}
function reject(code,fn) {
  assert.throws(fn,error=>{
    assert.equal(error.code,code);
    return true;
  });
}
function operate(model,id=harbour) {
  let count=0;
  return (kind,input,key='test-'+id+'-'+(++count))=>
    model.issue(id,kind,key,{revision:model.summary(id).revision,...input});
}
function balance(model,id=harbour,fund='public') {
  const selected=model.finance(id).accounts.find(row=>row.fund===fund);
  assert.ok(selected.free>=0);
  assert.ok(selected.held>=0);
  assert.ok(selected.paid>=0);
  assert.equal(selected.limit,selected.free+selected.held+selected.paid);
  return selected;
}

test('directory contains only selection facts and stable identifiers',()=>{
  const list=directory();
  assert.equal(list.length,3);
  assert.deepEqual(list.map(row=>row.id),['harbour','market','library']);
  for(const item of list) {
    assert.deepEqual(Object.keys(item),['id','name','area']);
    assert.equal(item.name,programme(item.id).name);
    assert.equal(item.area,programme(item.id).area);
  }
  reject('programme',()=>programme('missing'));
});

test('valid days cover exact quarter edges using calendar dates',()=>{
  assert.equal(date('2028-02-29'),'2028-02-29');
  for(const value of ['2026-02-29','2026-13-01','2026-12-33','2026-7-01','2026-12-12T00:00Z',4]) {
    reject('date',()=>date(value));
  }
  const q3=period('q3');
  assert.equal(inPeriod(q3,'2026-07-01'),true);
  assert.equal(inPeriod(q3,'2026-09-30'),true);
  assert.equal(inPeriod(q3,'2026-10-01'),false);
  assert.equal(inPeriod(period('q4'),'2026-10-01'),true);
  reject('period',()=>period('q5'));
});

test('typed input rejects surprising implicit coercions',()=>{
  assert.equal(identifier('ramp-one','证明'),'ramp-one');
  assert.equal(integer(4,1,4,'数量'),4);
  assert.equal(label('  核对完成  ','说明'),'核对完成');
  for(const value of ['', 'ramp One', '通道', '9foot', 'x'.repeat(45),null]) {
    reject('id',()=>identifier(value,'编号'));
  }
  for(const value of [NaN,0,4.1,'2',Number.MAX_VALUE]) {
    reject('number',()=>integer(value,1,4,'数量'));
  }
  for(const value of [null,42,'\n    ','a\nb','a'.repeat(101)]) {
    reject('text',()=>label(value,'说明'));
  }
});

test('no project starts with phantom reports, evidence or booked funding',t=>{
  const model=use(t);
  for(const {id} of model.directory()) {
    const head=model.summary(id);
    assert.equal(head.revision,0);
    assert.deepEqual(head.issued,[]);
    assert.deepEqual(model.evidence(id),[]);
    assert.deepEqual(model.queue(id),{pending:[],disbursed:[],closed:[]});
    assert.equal(model.preview(id,'q3').coverage,0);
    assert.equal(model.preview(id,'q4').revision,0);
    for(const {fund} of model.finance(id).accounts) {
      const account=balance(model,id,fund);
      assert.equal(account.free,account.limit);
    }
  }
});

test('proof recorded late is still counted by occurrence in current projection',t=>{
  const model=use(t);
  const submit=operate(model);
  const receipt=submit('report',evidence);
  assert.equal(receipt.proof,'ramp-one');
  assert.equal(receipt.revision,1);
  const record=model.evidence(harbour)[0];
  assert.equal(record.day,'2026-09-28');
  assert.equal(record.recorded,'2027-01-03');
  assert.deepEqual(model.preview(harbour,'q3').goals[0].proof,['ramp-one']);
  assert.equal(model.preview(harbour,'q3').goals[0].completed,3);
  assert.equal(model.preview(harbour,'q4').goals[0].completed,0);
  assert.equal(model.summary('market').revision,0);
});

test('evidence respects source eligibility and project start date',t=>{
  const model=use(t);
  const submit=operate(model);
  const cases=[
    ['wrong_role',{role:'audit'}],
    ['goal',{goal:'fixtures'}],
    ['day',{day:'2026-06-30'}],
    ['day',{day:'2027-01-04'}],
    ['number',{amount:9}],
    ['number',{amount:0}],
    ['text',{note:''}],
  ];
  for(const [code,update] of cases) {
    reject(code,()=>submit('report',{...evidence,...update}));
    assert.deepEqual(model.evidence(harbour),[]);
    assert.equal(model.summary(harbour).revision,0);
  }
});

test('correction changes contribution window without counting two versions',t=>{
  const model=use(t);
  const submit=operate(model);
  submit('report',evidence);
  reject('exists',()=>submit('report',evidence));
  reject('stale_proof',()=>submit('correct',{...evidence,expected:0}));
  submit('correct',{...evidence,expected:1,amount:2,day:'2026-10-01',note:'发生日期修复'});
  const current=model.evidence(harbour);
  assert.equal(current.length,1);
  assert.equal(current[0].previous,1);
  assert.equal(current[0].day,'2026-10-01');
  assert.equal(current[0].amount,2);
  assert.equal(model.preview(harbour,'q3').goals[0].completed,0);
  assert.equal(model.preview(harbour,'q4').goals[0].completed,2);
  assert.deepEqual(model.proof(harbour,evidence.proof).map(row=>row.sequence),[1,2]);
});

test('void is a separate terminal operation and archives earlier values',t=>{
  const model=use(t);
  const submit=operate(model);
  submit('report',evidence);
  submit('void',{proof:evidence.proof,expected:1,note:'凭证重复'});
  const current=model.evidence(harbour);
  assert.equal(current[0].kind,'void');
  assert.equal(current[0].previous,1);
  assert.equal(current[0].amount,3);
  assert.equal(model.preview(harbour,'q3').goals[0].completed,0);
  assert.deepEqual(model.proof(harbour,evidence.proof).map(row=>row.kind),['report','void']);
  reject('missing',()=>submit('correct',{...evidence,expected:2}));
  reject('exists',()=>submit('report',evidence));
  reject('missing',()=>model.proof(harbour,'none'));
  assert.equal(model.summary(harbour).revision,2);
});

test('budgets are purpose-specific and reject borrowing without a contract',t=>{
  const model=use(t);
  const submit=operate(model);
  submit('commit',{...credit,cents:180000});
  const before=model.finance(harbour);
  reject('balance',()=>submit('commit',{...credit,order:'second-ramp',cents:1}));
  assert.deepEqual(model.finance(harbour),before);
  submit('commit',{...credit,order:'desk-quote',goal:'desk',cents:60000});
  assert.equal(balance(model).held,180000);
  assert.equal(balance(model,harbour,'partner').held,60000);
  assert.equal(balance(model).free,0);
  assert.equal(balance(model,harbour,'partner').free,0);
  assert.equal(balance(model,'market').free,130000);
});

test('partial payment moves money from held into paid without increasing free',t=>{
  const model=use(t);
  const submit=operate(model);
  submit('commit',credit);
  submit('pay',disbursement);
  const account=balance(model);
  assert.equal(account.held,16000);
  assert.equal(account.paid,12000);
  assert.equal(account.free,152000);
  const before=model.finance(harbour);
  reject('order_balance',()=>submit('pay',{...disbursement,cents:16001}));
  reject('order_date',()=>submit('pay',{...disbursement,day:'2026-09-25'}));
  reject('missing_order',()=>submit('pay',{...disbursement,order:'no-such-order'}));
  assert.deepEqual(model.finance(harbour),before);
});

test('release and return affect different remaining balances',t=>{
  const model=use(t);
  const submit=operate(model);
  submit('commit',credit);
  submit('pay',disbursement);
  submit('release',{...disbursement,cents:4000});
  submit('return',{...disbursement,cents:1000});
  const account=balance(model);
  assert.equal(account.held,12000);
  assert.equal(account.paid,11000);
  assert.equal(account.released,4000);
  assert.equal(account.returned,1000);
  assert.equal(account.free,157000);
  const statement=model.statement(harbour,credit.order);
  assert.equal(statement.status,'pending');
  assert.equal(statement.committed,28000);
  assert.equal(statement.disbursed,12000);
  assert.deepEqual(statement.entries.map(row=>[row.held,row.paid]),
    [[28000,0],[16000,12000],[12000,12000],[12000,11000]]);
  assert.match(model.statementText(harbour,credit.order),/净支付（分）11000/);
});

test('queue distinguishes released orders from completed disbursements',t=>{
  const model=use(t);
  const submit=operate(model);
  submit('commit',credit);
  submit('commit',{...credit,order:'desk-fund',goal:'desk',cents:3000});
  submit('pay',{...disbursement,cents:28000});
  assert.deepEqual(model.queue(harbour).pending.map(row=>row.order),['desk-fund']);
  assert.deepEqual(model.queue(harbour).disbursed.map(row=>row.order),['ramp-main']);
  submit('release',{...disbursement,order:'desk-fund',cents:3000});
  const queue=model.queue(harbour);
  assert.equal(queue.pending.length,0);
  assert.deepEqual(queue.closed.map(row=>row.order),['desk-fund']);
  assert.equal(queue.disbursed[0].goal,programme(harbour).goals[0].title);
  assert.equal(model.statement(harbour,'desk-fund').status,'closed');
  reject('missing_order',()=>model.statement(harbour,'missing'));
});

test('before close neither a preview nor presence of evidence grants signing',t=>{
  const model=use(t,':memory:',()=>new Date('2026-09-30T00:00:00Z'));
  const submit=operate(model);
  submit('report',evidence);
  assert.equal(model.preview(harbour,'q3').goals[0].completed,3);
  reject('active_period',()=>submit('issue',{period:'q3'}));
  assert.deepEqual(model.summary(harbour).issued,[]);
  assert.equal(model.summary(harbour).revision,1);
  reject('no_report',()=>model.report(harbour,'q3'));
  reject('no_report',()=>model.print(harbour,'q3'));
  reject('no_report',()=>model.difference(harbour,'q3'));
});

test('empty closed period cannot be signed',t=>{
  const model=use(t);
  const submit=operate(model);
  submit('commit',credit);
  submit('pay',disbursement);
  reject('no_evidence',()=>submit('issue',{period:'q3'}));
  assert.deepEqual(model.preview(harbour,'q3').attention.map(row=>row.reason),['payment_without_proof']);
  assert.deepEqual(model.summary(harbour).issued,[]);
  assert.equal(model.summary(harbour).revision,2);
  submit('report',evidence);
  assert.deepEqual(model.preview(harbour,'q3').attention,[]);
  submit('issue',{period:'q3'});
  assert.deepEqual(model.summary(harbour).issued,['q3']);
});

test('signed report remains unchanged while late changes update review by the same period',t=>{
  const model=use(t);
  const submit=operate(model);
  submit('report',evidence);
  submit('commit',credit);
  submit('pay',disbursement);
  const issue=submit('issue',{period:'q3'});
  assert.equal(issue.revision,4);
  assert.equal(issue.period,'q3');
  const prior=model.report(harbour,'q3');
  assert.equal(prior.revision,3);
  const printed=model.print(harbour,'q3');
  assert.ok(printed.includes('3 / 4 处'));
  submit('correct',{...evidence,expected:1,amount:2,note:'去除重复'});
  submit('return',{...disbursement,cents:3000});
  const diff=model.difference(harbour,'q3');
  assert.equal(diff.currentRevision,6);
  assert.equal(diff.goals[0].change,-1);
  assert.equal(diff.goals[0].paidChange,-3000);
  assert.equal(diff.accounts[0].original,12000);
  assert.equal(diff.accounts[0].current,9000);
  assert.deepEqual(model.report(harbour,'q3'),prior);
  assert.equal(model.print(harbour,'q3'),printed);
  reject('already_issued',()=>submit('issue',{period:'q3'}));
});

test('quarter cash measures net flow and separates prior commitments',t=>{
  const model=use(t);
  const submit=operate(model);
  submit('commit',credit);
  submit('pay',{...disbursement,day:'2026-09-30'});
  submit('pay',{...disbursement,cents:16000,day:'2026-10-01'});
  submit('return',{...disbursement,cents:2000,day:'2026-12-31'});
  const q3=model.preview(harbour,'q3').accounts[0];
  const q4=model.preview(harbour,'q4').accounts[0];
  assert.equal(q3.periodPaid,12000);
  assert.equal(q3.paid,12000);
  assert.equal(q3.held,16000);
  assert.equal(q4.periodPaid,14000);
  assert.equal(q4.paid,26000);
  assert.equal(q4.periodHeld,-16000);
  assert.equal(q4.held,0);
  assert.equal(balance(model).free,154000);
});

test('portfolio counts signed scope only and computes truthful common coverage',t=>{
  const model=use(t);
  const harbourIssue=operate(model);
  const marketIssue=operate(model,'market');
  harbourIssue('report',{...evidence,amount:4});
  harbourIssue('issue',{period:'q3'});
  marketIssue('report',{proof:'street',goal:'fixtures',role:'works',day:'2026-10-01',amount:8,note:'验收'});
  marketIssue('issue',{period:'q4'});
  assert.deepEqual(model.published('q3').counts,{released:1,missing:2,all:3});
  assert.equal(model.published('q3').accounts[0].limit,180000);
  assert.deepEqual(model.comparePublished().newReports,[programme('market').name]);
  assert.deepEqual(model.comparePublished().absent,[programme(harbour).name]);
  harbourIssue('report',{...evidence,proof:'fall',day:'2026-10-01',amount:2});
  harbourIssue('issue',{period:'q4'});
  const diff=model.comparePublished();
  assert.equal(diff.shared.length,1);
  assert.equal(diff.shared[0].prior,1);
  assert.equal(diff.shared[0].current,0);
  assert.equal(diff.shared[0].difference,-1);
});

test('operation receipt binds target, action and current input but survives later updates',t=>{
  const model=use(t);
  const first={...credit,revision:0};
  const original=model.issue(harbour,'commit','same-key',first);
  const repeat=model.issue(harbour,'commit','same-key',
    {note:first.note,revision:0,day:first.day,cents:first.cents,goal:first.goal,order:first.order});
  assert.deepEqual(repeat,{...original,reused:true});
  const submit=operate(model);
  submit('pay',disbursement);
  reject('different_request',()=>model.issue(harbour,'pay','same-key',first));
  reject('different_request',()=>model.issue('market','commit','same-key',first));
  reject('stale',()=>model.issue(harbour,'commit','new-receipt',first));
  assert.deepEqual(model.issue(harbour,'commit','same-key',first),{...original,reused:true});
  assert.equal(model.summary(harbour).revision,2);
  assert.equal(balance(model).paid,12000);
});

test('on-disk state reopens with the same receipt, projected values and frozen report',async t=>{
  const parent=await mkdtemp(join(tmpdir(),'review-data-'));
  t.after(()=>rm(parent,{recursive:true,force:true}));
  const path=join(parent,'desk.sqlite');
  const first=counter(path,fixed);
  const submit=operate(first);
  submit('report',evidence);
  submit('commit',credit);
  const opened=first.issue(harbour,'issue','permanent-export',{revision:2,period:'q3'});
  const original=first.report(harbour,'q3');
  first.close();
  const next=use(t,path);
  assert.deepEqual(next.issue(harbour,'issue','permanent-export',{revision:2,period:'q3'}),{...opened,reused:true});
  assert.deepEqual(next.report(harbour,'q3'),original);
  assert.equal(next.summary(harbour).revision,3);
  assert.equal(balance(next).held,28000);
  assert.equal(next.proof(harbour,evidence.proof)[0].recorded,'2027-01-03');
  operate(next)('pay',disbursement,'reopened-pay');
  assert.equal(next.report(harbour,'q3').goals[0].paid,0);
  assert.equal(next.difference(harbour,'q3').goals[0].paidChange,12000);
});

test('backdated or above-target reports remain distinguishable from actual entitlement',t=>{
  const model=use(t);
  const submit=operate(model);
  submit('report',{...evidence,amount:6});
  submit('commit',{...credit,order:'other',goal:'desk',cents:12000});
  submit('pay',{...disbursement,order:'other',cents:12000});
  const preview=model.preview(harbour,'q3');
  assert.equal(preview.coverage,1);
  assert.deepEqual(preview.attention.map(row=>[row.goal,row.reason]),
    [['ramp','above_target'],['desk','payment_without_proof']]);
  submit('issue',{period:'q3'});
  submit('correct',{...evidence,expected:1,amount:4});
  const current=model.preview(harbour,'q3');
  assert.equal(current.coverage,1);
  assert.equal(current.goals[0].completed,4);
  assert.equal(current.attention.length,1);
  const original=model.report(harbour,'q3');
  assert.equal(original.attention.length,2);
  assert.equal(original.goals[0].completed,6);
});

test('completion surface reflects latest review state without breaking older reports',t=>{
  const model=use(t);
  const submit=operate(model);
  submit('report',{...evidence,amount:4});
  submit('commit',credit);
  submit('pay',{...disbursement,cents:12000});
  const challenge=submit('challenge',{proof:evidence.proof,role:'audit',confirmed:2,
    expected:model.proof(harbour,evidence.proof).at(-1).sequence,note:'两处积水'});
  assert.equal(challenge.proof,evidence.proof);
  const before=model.preview(harbour,'q3');
  assert.equal(before.goals[0].completed,2);
  assert.equal(before.goals[0].confirmed,2);
  assert.equal(before.goals[0].promise,28000);
  assert.equal(before.goals[0].cap,14000);
  assert.equal(before.goals[0].overpaid,0);
  submit('issue',{period:'q3'});
  const issued=model.report(harbour,'q3');
  submit('adjudicate',{proof:evidence.proof,role:'audit',confirmed:1,outcome:'original',
    expected:model.proof(harbour,evidence.proof).at(-1).sequence,note:'一号点追认'});
  const after=model.preview(harbour,'q3');
  assert.equal(after.goals[0].completed,3);
  assert.equal(after.goals[0].cap,21000);
  assert.equal(after.goals[0].overpaid,0);
  assert.deepEqual(model.report(harbour,'q3'),issued);
  assert.equal(model.report(harbour,'q3').goals[0].completed,2);
});

test('identical local evidence numbers are independent across projects',t=>{
  const model=use(t);
  const first=operate(model,harbour);
  const other=operate(model,'library');
  first('report',evidence);
  other('report',{proof:evidence.proof,goal:'hours',role:'service',
    day:'2026-09-29',amount:5,note:'班次表'});
  first('void',{proof:evidence.proof,expected:1,note:'重复查验'});
  assert.equal(model.preview(harbour,'q3').goals[0].completed,0);
  assert.equal(model.preview('library','q3').goals[0].completed,5);
  assert.equal(model.proof('library',evidence.proof).length,1);
  assert.equal(model.proof(harbour,evidence.proof).length,2);
  assert.equal(model.summary('library').revision,1);
  assert.deepEqual(model.evidence('market'),[]);
});
