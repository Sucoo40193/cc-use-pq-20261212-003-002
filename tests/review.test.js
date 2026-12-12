import {test} from 'node:test';
import assert from 'node:assert/strict';
import {counter} from '../counter/desk.js';

const fixed=()=>new Date('2027-01-03T00:00:00Z');
const harbour='harbour';
const declaration={proof:'ramp-a',goal:'ramp',role:'works',amount:4,day:'2026-09-20',note:'四处坡道完工'};
const credit={order:'ramp-fund',goal:'ramp',cents:40000,day:'2026-09-21',note:'坡道施工'};
const firstPay={order:'ramp-fund',cents:28000,day:'2026-09-27',note:'首笔进度款'};

function use(t,clock=fixed) {
  const model=counter(':memory:',clock);
  t.after(()=>model.close());
  return model;
}
function reject(code,fn,status) {
  assert.throws(fn,error=>{
    assert.equal(error.code,code);
    if(status!==undefined) assert.equal(error.status,status);
    return true;
  });
}
function operate(model,id=harbour) {
  let count=0;
  return (kind,input,key='rv-'+id+'-'+(++count))=>
    model.issue(id,kind,key,{revision:model.summary(id).revision,...input});
}
function activeSequence(model) {
  return model.evidence(harbour).find(row=>row.proof===declaration.proof).sequence;
}
function auditChallenge(model,submit,confirmed=2) {
  return submit('challenge',{proof:declaration.proof,role:'audit',confirmed,
    expected:activeSequence(model),day:'2026-10-04',note:'复尺两处积水'});
}
function auditRuling(model,submit,{confirmed,outcome,day,note}) {
  return submit('adjudicate',{proof:declaration.proof,role:'audit',confirmed,outcome,
    expected:activeSequence(model),day:day??'2026-10-18',note});
}

test('audit challenge keeps declared, uncontested and disputed amounts in proof history',t=>{
  const model=use(t);
  const submit=operate(model);
  submit('report',declaration);
  auditChallenge(model,submit);
  const current=model.evidence(harbour)[0];
  assert.equal(current.reported,4);
  assert.equal(current.confirmed,2);
  assert.equal(current.disputed,2);
  assert.equal(current.kind,'report');
  const trail=model.proof(harbour,declaration.proof);
  assert.deepEqual(trail.map(row=>row.kind),['report','challenge']);
  assert.equal(trail[1].reported,4);
  assert.equal(trail[1].confirmed,2);
  assert.equal(trail[1].disputed,2);
  assert.equal(trail[1].role,'audit');
  const preview=model.preview(harbour,'q3');
  assert.equal(preview.goals[0].completed,2);
  assert.equal(preview.goals[0].reported,4);
  assert.equal(preview.goals[0].disputed,2);
  assert.equal(preview.coverage,0);
  assert.deepEqual(preview.attention.map(row=>row.reason),['review_dispute']);
});

test('challenge input rejects non-audit roles, over-declaration, repetition and stale revisions',t=>{
  const model=use(t);
  const submit=operate(model);
  submit('report',declaration);
  const proof=activeSequence(model);
  reject('wrong_role',()=>submit('challenge',{proof:declaration.proof,role:'works',confirmed:2,expected:proof,note:'越权'}));
  reject('number',()=>submit('challenge',{proof:declaration.proof,role:'audit',confirmed:-1,expected:proof,note:'负数'}));
  reject('disputed_balance',()=>submit('challenge',{proof:declaration.proof,role:'audit',confirmed:5,expected:proof,note:'超申报'}));
  reject('stale_proof',()=>submit('challenge',{proof:declaration.proof,role:'audit',confirmed:2,expected:proof-1,note:'旧版'}));
  auditChallenge(model,submit);
  reject('under_review',()=>submit('challenge',{proof:declaration.proof,role:'audit',confirmed:3,expected:activeSequence(model),note:'再次'}));
  assert.equal(model.summary(harbour).revision,2);
});

test('open dispute blocks builder corrections and voids without erasing the declaration',t=>{
  const model=use(t);
  const submit=operate(model);
  submit('report',declaration);
  auditChallenge(model,submit);
  const expected=activeSequence(model);
  reject('under_review',()=>submit('correct',{...declaration,expected,amount:2,note:'抹掉异议'}));
  reject('under_review',()=>submit('void',{proof:declaration.proof,expected,note:'抹掉异议'}));
  const current=model.evidence(harbour)[0];
  assert.equal(current.kind,'report');
  assert.equal(current.reported,4);
  assert.equal(current.disputed,2);
  assert.equal(model.summary(harbour).revision,2);
});

test('uncontested confirmation caps cumulative net payment at its share of the promise',t=>{
  const model=use(t);
  const submit=operate(model);
  submit('report',declaration);
  submit('commit',credit);
  submit('pay',firstPay);
  auditChallenge(model,submit);
  const account=model.finance(harbour).accounts[0];
  assert.equal(account.paid,28000);
  assert.equal(account.overpaid,8000);
  const custody=model.finance(harbour).custody.find(row=>row.goal==='ramp');
  assert.equal(custody.cap,20000);
  assert.equal(custody.paid,28000);
  assert.equal(custody.overpaid,8000);
  reject('funds_held',()=>submit('pay',{order:'ramp-fund',cents:1,day:'2026-10-05',note:'新增支付'}),409);
  const preview=model.preview(harbour,'q3');
  assert.ok(preview.attention.some(row=>row.reason==='overpaid_hold'&&row.text.includes('80')));
  assert.equal(preview.accounts[0].overpaid,8000);
  assert.equal(model.statement(harbour,'ramp-fund').paid,28000);
  assert.match(model.statementText(harbour,'ramp-fund'),/净支付（分）28000/);
});

test('below the cap a new payment may only consume the remaining confirmed headroom',t=>{
  const model=use(t);
  const submit=operate(model);
  submit('report',declaration);
  submit('commit',credit);
  submit('pay',{...firstPay,cents:12000});
  auditChallenge(model,submit);
  reject('funds_held',()=>submit('pay',{order:'ramp-fund',cents:8001,day:'2026-10-05',note:'超出无争议上限'}),409);
  submit('pay',{order:'ramp-fund',cents:8000,day:'2026-10-05',note:'确认部分'});
  const custody=model.finance(harbour).custody.find(row=>row.goal==='ramp');
  assert.equal(custody.paid,20000);
  assert.equal(custody.overpaid,0);
  reject('funds_held',()=>submit('pay',{order:'ramp-fund',cents:1,day:'2026-10-06',note:'再付'}),409);
  const returned=submit('return',{order:'ramp-fund',cents:5000,day:'2026-10-06',note:'主动退回'});
  assert.equal(returned.order,'ramp-fund');
  assert.equal(model.finance(harbour).custody.find(row=>row.goal==='ramp').paid,15000);
  submit('pay',{order:'ramp-fund',cents:5000,day:'2026-10-07',note:'额度内重付'});
  assert.equal(model.finance(harbour).accounts[0].paid,20000);
});

test('issuing a closed period with a dispute counts only uncontested work and discloses the rest',t=>{
  const model=use(t);
  const submit=operate(model);
  submit('report',declaration);
  submit('commit',credit);
  submit('pay',firstPay);
  auditChallenge(model,submit);
  submit('issue',{period:'q3'});
  const report=model.report(harbour,'q3');
  assert.equal(report.goals[0].completed,2);
  assert.equal(report.goals[0].reported,4);
  assert.equal(report.goals[0].disputed,2);
  assert.equal(report.coverage,0);
  const printed=model.print(harbour,'q3');
  assert.ok(printed.includes('2 / 4 处（无争议）'));
  assert.ok(printed.includes('争议待核 · 步道入口坡道 · 申报 4 处 · 无争议 2 处 · 待核 2 处'));
  assert.ok(printed.includes('累计实付 280'));
});

test('split adjudications let the signed period stand while crediting original and rework points apart',t=>{
  const model=use(t);
  const submit=operate(model);
  submit('report',declaration);
  submit('commit',credit);
  submit('pay',firstPay);
  auditChallenge(model,submit);
  submit('issue',{period:'q3'});
  const signed=model.report(harbour,'q3');
  const signedText=model.print(harbour,'q3');

  auditRuling(model,submit,{confirmed:1,outcome:'original',note:'一号点原日达标'});
  const custody=model.finance(harbour).custody.find(row=>row.goal==='ramp');
  assert.equal(custody.confirmed,3);
  assert.equal(custody.disputed,1);
  assert.equal(custody.cap,30000);
  submit('pay',{order:'ramp-fund',cents:2000,day:'2026-10-20',note:'追认后放款'});
  assert.equal(model.finance(harbour).accounts[0].paid,30000);
  assert.equal(model.finance(harbour).accounts[0].overpaid,0);

  auditRuling(model,submit,{confirmed:1,outcome:'rework',day:'2026-10-18',note:'二号点返工达标'});
  const freed=model.finance(harbour).custody.find(row=>row.goal==='ramp');
  assert.equal(freed.confirmed,4);
  assert.equal(freed.disputed,0);
  assert.equal(freed.cap,null);
  assert.equal(freed.payable,10000);
  submit('pay',{order:'ramp-fund',cents:10000,day:'2026-10-21',note:'结清'});
  assert.equal(model.finance(harbour).accounts[0].paid,40000);

  assert.deepEqual(model.report(harbour,'q3'),signed);
  assert.equal(model.print(harbour,'q3'),signedText);
  const diff=model.difference(harbour,'q3');
  assert.equal(diff.goals[0].published,2);
  assert.equal(diff.goals[0].current,3);
  assert.equal(diff.goals[0].change,1);
  assert.equal(diff.goals[0].currentReported,4);
  assert.equal(diff.goals[0].currentDisputed,0);
  const q4=model.preview(harbour,'q4');
  assert.equal(q4.goals[0].completed,1);
  assert.equal(q4.goals[0].reworked,1);
  assert.equal(model.preview(harbour,'q3').goals[0].completed,3);
  submit('issue',{period:'q4'});
  assert.equal(model.report(harbour,'q4').goals[0].completed,1);
});

test('adjudications reject voided proofs, negative amounts and more than the remaining dispute',t=>{
  const model=use(t);
  const submit=operate(model);
  submit('report',declaration);
  auditChallenge(model,submit);
  reject('number',()=>auditRuling(model,submit,{confirmed:-1,outcome:'original',note:'负数'}));
  reject('disputed_balance',()=>auditRuling(model,submit,{confirmed:3,outcome:'original',note:'超争议'}));
  reject('outcome',()=>auditRuling(model,submit,{confirmed:1,outcome:'maybe',note:'未知裁定'}));
  reject('wrong_role',()=>submit('adjudicate',{proof:declaration.proof,role:'works',confirmed:1,outcome:'original',
    expected:activeSequence(model),note:'越权裁定'}));
  reject('day',()=>auditRuling(model,submit,{confirmed:1,outcome:'rework',day:'2026-09-01',note:'早于原发生日'}));
  assert.equal(model.evidence(harbour)[0].disputed,2);
  submit('adjudicate',{proof:declaration.proof,role:'audit',confirmed:2,outcome:'original',
    expected:activeSequence(model),note:'两处均原期达标'});
  assert.equal(model.evidence(harbour)[0].disputed,0);
  submit('void',{proof:declaration.proof,expected:activeSequence(model),note:'结清后作废'});
  assert.equal(model.evidence(harbour)[0].kind,'void');
  assert.equal(model.preview(harbour,'q3').goals[0].completed,0);
});
