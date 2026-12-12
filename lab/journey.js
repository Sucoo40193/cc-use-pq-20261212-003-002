import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

export async function walk(page,lab,model,origin) {
  const get=selector=>page.locator(selector);
  const click=selector=>get(selector).click();
  const see=selector=>get(selector).waitFor({state:'visible'});
  const session='harbour';
  async function revision(value) {
    await see('[data-project="harbour"][data-revision="'+value+'"]');
    assert.equal(model.summary(session).revision,value);
  }
  async function submit(marker,inputs) {
    const form=page.locator('form').filter({has:get(marker)});
    for(const [name,value] of Object.entries(inputs)) {
      const control=form.locator('[name="'+name+'"]');
      if(await control.evaluate(node=>node.tagName==='SELECT')) await control.selectOption(value);
      else await control.fill(value);
    }
    await click(marker);
  }
  async function openProof() {
    await click('[data-view="evidence"]');
    await see('[data-evidence]');
    await click('[data-proof="ramp-a"]');
    await see('[data-timeline="ramp-a"]');
  }
  const custody=()=>model.finance(session).custody.find(row=>row.goal==='ramp');
  const paid=()=>model.finance(session).accounts[0].paid;

  await page.goto(origin);
  await see('[data-open="harbour"]');
  await page.waitForLoadState('networkidle');
  const initial=await lab.metrics();

  lab.boundary('evidence');
  await click('[data-open="harbour"]');
  await see('[data-evidence]');
  await submit('[data-report]',{proof:'ramp-a',amount:'4',note:'四处坡道完工申报'});
  await revision(1);

  lab.boundary('finance');
  await click('[data-view="finance"]');
  await see('[data-finance]');
  await submit('[data-commit]',{order:'ramp-fund',cents:'40000',note:'通道施工费用'});
  await revision(2);
  await click('[data-pay="ramp-fund"]');
  const endpoint=origin+'/api/programme/harbour/actions/pay';
  let requests=0;
  await page.route(endpoint,async route=>{
    if(requests++) return route.continue();
    const response=await route.fetch();
    assert.equal(response.status(),201);
    await route.abort('failed');
  });
  await submit('[data-money-submit]',{cents:'28000',note:'初期已支付'});
  await page.getByText('暂未收到操作回执。').waitFor();
  assert.equal(paid(),28000);
  await page.getByRole('button',{name:'重试同一操作'}).click();
  await page.getByText('原回执已取回。').waitFor();
  await revision(3);
  await page.unroute(endpoint);
  assert.equal(paid(),28000);

  lab.boundary('statement');
  await click('[data-statement-open="ramp-fund"]');
  await see('[data-statement="ramp-fund"]');
  const ledger=model.statement(session,'ramp-fund');
  assert.deepEqual(ledger.entries.map(row=>[row.kind,row.held,row.paid]),
    [['commit',40000,0],['pay',12000,28000]]);
  const [fundDownload]=await Promise.all([
    page.waitForEvent('download'),page.getByRole('link',{name:'下载往来凭据'}).click(),
  ]);
  const fundingSlip=await readFile(await fundDownload.path(),'utf8');
  assert.ok(fundingSlip.includes('待支付（分）12000'));

  lab.boundary('proof');
  await openProof();
  await page.getByLabel('无争议确认量').fill('2');
  await submit('[data-challenge]',{confirmed:'2',day:'2026-10-03',note:'复尺两处雨天积水'});
  await revision(4);
  const challenged=model.evidence(session)[0];
  assert.deepEqual([challenged.reported,challenged.confirmed,challenged.disputed],[4,2,2]);
  await openProof();
  assert.equal(await get('[data-correct]').count(),0);
  assert.match(await get('#work').textContent(),/争议待核 2/);
  assert.match(await get('#work').textContent(),/申报 4 · 无争议 2/);

  lab.boundary('freeze');
  await click('[data-view="finance"]');
  await see('[data-custody="ramp"]');
  assert.equal(await get('[data-pay="ramp-fund"]').isDisabled(),true);
  assert.equal(await get('[data-custody="ramp"]').textContent().then(text=>text.includes('20,000')),false);
  assert.equal(await get('[data-custody="ramp"]').textContent().then(text=>/¥200\.00/.test(text)),true);
  assert.match(await get('#work').textContent(),/超付待核/);
  assert.equal(custody().cap,20000);
  assert.equal(custody().overpaid,8000);
  const frozen={account:model.finance(session).accounts[0],custody:custody()};
  assert.throws(()=>model.issue(session,'pay','blocked-payment',{revision:4,order:'ramp-fund',
    cents:1,day:'2026-10-05',note:'争议中新增支付'}),error=>error.code==='funds_held');
  assert.equal(paid(),28000);

  lab.boundary('preview');
  await click('[data-view="periods"]');
  await click('[data-period="q3"]');
  await see('[data-preview="q3"]');
  assert.equal(model.preview(session,'q3').goals[0].completed,2);
  assert.equal(model.preview(session,'q3').goals[0].disputed,2);
  assert.match(await get('[data-disputed="ramp"]').textContent(),/争议待核 2/);
  await click('[data-issue="q3"]');
  await revision(5);

  lab.boundary('report');
  await click('[data-issued="q3"]');
  await see('[data-report="q3"]');
  const [download]=await Promise.all([
    page.waitForEvent('download'),page.getByRole('link',{name:'下载正式记录'}).click(),
  ]);
  const slip=await readFile(await download.path(),'utf8');
  const recorded=model.report(session,'q3');
  assert.ok(slip.includes('2 / 4 处（无争议）'));
  assert.ok(slip.includes('争议待核 · 步道入口坡道 · 申报 4 处 · 无争议 2 处 · 待核 2 处'));
  assert.equal(recorded.revision,4);
  assert.equal(recorded.goals[0].paid,28000);

  lab.boundary('adjudicate');
  await openProof();
  await submit('[data-adjudicate]',{confirmed:'1',outcome:'original',day:'2026-10-09',note:'一号点原发生日达标'});
  await revision(6);
  assert.equal(custody().cap,30000);
  assert.equal(custody().disputed,1);

  lab.boundary('difference');
  await click('[data-view="periods"]');
  await click('[data-delta="q3"]');
  await see('[data-difference="q3"]');
  assert.match(await get('[data-change="ramp"]').textContent(),/\+1/);
  assert.equal(model.difference(session,'q3').goals[0].change,1);
  assert.equal(model.print(session,'q3'),slip);
  assert.deepEqual(model.report(session,'q3'),recorded);

  lab.boundary('unfreeze');
  await click('[data-view="finance"]');
  await see('[data-custody="ramp"]');
  assert.equal(await get('[data-pay="ramp-fund"]').isDisabled(),false);
  await click('[data-pay="ramp-fund"]');
  await submit('[data-money-submit]',{cents:'2000',note:'追认后放款'});
  await revision(7);
  assert.equal(paid(),30000);

  await click('[data-view="evidence"]');
  await see('[data-evidence]');
  await click('[data-proof="ramp-a"]');
  await see('[data-timeline="ramp-a"]');
  await submit('[data-adjudicate]',{confirmed:'1',outcome:'rework',day:'2026-10-18',note:'二号点返工达标'});
  await revision(8);
  assert.equal(custody().disputed,0);
  assert.equal(custody().cap,null);
  const q4=model.preview(session,'q4');
  assert.equal(q4.goals[0].completed,1);
  assert.equal(q4.goals[0].reworked,1);
  assert.equal(model.preview(session,'q3').goals[0].completed,3);

  await click('[data-view="finance"]');
  await see('[data-pay="ramp-fund"]');
  await click('[data-pay="ramp-fund"]');
  await submit('[data-money-submit]',{cents:'10000',note:'争议结清后结余'});
  await revision(9);
  assert.equal(paid(),40000);
  assert.equal(model.finance(session).accounts[0].overpaid,0);
  const settled=model.statement(session,'ramp-fund');
  assert.deepEqual(settled.entries.map(row=>[row.kind,row.paid]),
    [['commit',0],['pay',28000],['pay',30000],['pay',40000]]);
  assert.equal(settled.status,'disbursed');
  assert.equal(settled.held,0);

  lab.boundary('portfolio');
  await click('#portfolio');
  await see('[data-portfolio]');
  await click('[data-portfolio-choice="q3"]');
  await see('[data-portfolio-period="q3"]');
  assert.deepEqual(model.published('q3').counts,{released:1,missing:2,all:3});
  await click('[data-portfolio-choice="compare"]');
  await see('[data-portfolio-compare]');
  assert.deepEqual(model.comparePublished().absent,[recorded.name]);
  await page.waitForLoadState('networkidle');
  return {initial,end:await lab.metrics(),requests:lab.rows(),
    result:{issued:recorded,delta:model.difference(session,'q3'),finance:model.finance(session),
      ledger,fundingSlip,slip,final:settled,frozen}};
}
