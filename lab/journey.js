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
      await form.locator('[name="'+name+'"]').fill(value);
    }
    await click(marker);
  }
  await page.goto(origin);
  await see('[data-open="harbour"]');
  await page.waitForLoadState('networkidle');
  const initial=await lab.metrics();

  lab.boundary('evidence');
  await click('[data-open="harbour"]');
  await see('[data-evidence]');
  await submit('[data-report]',{proof:'ramp-a',amount:'3',note:'入口第一轮查验'});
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
  assert.equal(model.finance(session).accounts[0].paid,28000);
  await page.getByRole('button',{name:'重试同一操作'}).click();
  await page.getByText('原回执已取回。').waitFor();
  await revision(3);
  await page.unroute(endpoint);
  assert.equal(model.finance(session).accounts[0].paid,28000);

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

  lab.boundary('preview');
  await click('[data-view="periods"]');
  await click('[data-period="q3"]');
  await see('[data-preview="q3"]');
  assert.equal(model.preview(session,'q3').goals[0].completed,3);
  await click('[data-issue="q3"]');
  await revision(4);

  lab.boundary('report');
  await click('[data-issued="q3"]');
  await see('[data-report="q3"]');
  const [download]=await Promise.all([
    page.waitForEvent('download'),page.getByRole('link',{name:'下载正式记录'}).click(),
  ]);
  const slip=await readFile(await download.path(),'utf8');
  const recorded=model.report(session,'q3');
  assert.ok(slip.includes('3 / 4 处'));
  assert.equal(recorded.revision,3);
  assert.equal(recorded.goals[0].paid,28000);

  lab.boundary('proof');
  await click('[data-view="evidence"]');
  await click('[data-proof="ramp-a"]');
  await see('[data-timeline="ramp-a"]');
  await submit('[data-correct]',{amount:'2',note:'复核时排除重复通道'});
  await revision(5);
  assert.deepEqual(model.report(session,'q3'),recorded);
  assert.equal(model.proof(session,'ramp-a').length,2);

  lab.boundary('difference');
  await click('[data-view="periods"]');
  await click('[data-delta="q3"]');
  await see('[data-difference="q3"]');
  assert.match(await get('[data-change="ramp"]').textContent(),/-1/);
  assert.equal(model.difference(session,'q3').goals[0].change,-1);
  assert.equal(model.print(session,'q3'),slip);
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
    result:{issued:recorded,delta:model.difference(session,'q3'),finance:model.finance(session),ledger,fundingSlip,slip}};
}
