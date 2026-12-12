import {test} from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {counter} from '../counter/desk.js';
import {app} from '../counter/http.js';
import {bundle} from '../lab/build.js';
import {budget} from '../lab/budget.js';

const good={proof:'a-proof',goal:'ramp',role:'works',amount:3,day:'2026-09-27',note:'校对',revision:0};

async function run(t,assets='dist/split') {
  const model=counter(':memory:',()=>new Date('2026-10-13T00:00:00Z'));
  const server=app(model,assets);
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  t.after(async()=>{
    await new Promise(resolve=>server.close(resolve));
    model.close();
  });
  const origin='http://127.0.0.1:'+server.address().port;
  async function get(path) {
    const response=await fetch(origin+'/api/'+path);
    return {status:response.status,data:await response.json()};
  }
  async function post(action,key,value,kind='application/json') {
    const response=await fetch(origin+'/api/programme/harbour/actions/'+action,{
      method:'POST',
      headers:{'content-type':kind,'x-operation':key},
      body:typeof value==='string'?value:JSON.stringify(value),
    });
    return {status:response.status,data:await response.json()};
  }
  return {model,get,post,origin};
}

test('two simultaneous claims of revision zero can only leave one event',async t=>{
  const {model,get,post}=await run(t);
  const results=await Promise.all([
    post('report','competing-a',good),
    post('report','competing-b',{...good,proof:'other-proof',amount:2}),
  ]);
  assert.deepEqual(results.map(row=>row.status).sort(),[201,409]);
  assert.equal(results.find(row=>row.status===409).data.code,'stale');
  const winner=results.find(row=>row.status===201).data;
  const rows=(await get('programme/harbour/evidence')).data;
  assert.equal(rows.length,1);
  assert.equal(rows[0].proof,winner.proof);
  assert.equal(rows[0].sequence,1);
  assert.equal(model.summary('harbour').revision,1);
  assert.equal(model.preview('harbour','q3').goals[0].completed,rows[0].amount);
});

test('API separates summary, detailed histories, portfolios and text export',async t=>{
  const {get,post,origin}=await run(t);
  assert.equal((await get('programmes')).data.length,3);
  const summary=(await get('programme/harbour')).data;
  assert.equal(summary.revision,0);
  assert.equal(summary.goals.length,3);
  assert.equal(Object.hasOwn(summary,'accounts'),false);
  assert.equal((await post('report','api-report',good)).status,201);
  assert.equal((await post('issue','api-cert',{revision:1,period:'q3'})).status,201);
  assert.equal((await get('programme/harbour/report/q3')).data.goals[0].completed,3);
  assert.equal((await get('programme/harbour/proof/a-proof')).data[0].role,'works');
  assert.equal((await get('portfolio/q3')).data.counts.released,1);
  assert.equal((await get('portfolio/compare')).data.absent.length,1);
  const result=await fetch(origin+'/api/programme/harbour/report/q3.txt');
  assert.equal(result.status,200);
  assert.ok(result.headers.get('content-disposition').includes('report-harbour-q3.txt'));
  assert.ok((await result.text()).includes('3 / 4 处'));
});

test('invalid HTTP requests do not modify current revision',async t=>{
  const {model,get,post}=await run(t);
  for(const [path,status,code] of [
    ['programme/no-such-desk',404,'route'],
    ['programme/harbour/report/q4',404,'no_report'],
    ['programme/harbour/report',404,'route'],
    ['programme/harbour/proof/known',404,'missing'],
    ['portfolio/q5',404,'route'],
    ['programme/harbour/preview/q5',404,'period'],
  ]) {
    const result=await get(path);
    assert.equal(result.status,status,path);
    assert.equal(result.data.code,code,path);
  }
  assert.equal((await post('report','bad-bod','[1,2]')).data.code,'json');
  assert.equal((await post('report','bad-typ',good,'text/plain')).status,415);
  assert.equal((await post('report','too-long','x'.repeat(9000))).status,413);
  assert.equal((await post('report','x',good)).status,400);
  assert.equal((await post('report','bad-json','{')).status,400);
  assert.equal(model.summary('harbour').revision,0);
  assert.equal(model.evidence('harbour').length,0);
});

test('review actions accept audit challenges and adjudications over the same receipt contract',async t=>{
  const {model,get,post}=await run(t);
  const report={revision:0,proof:'ramp-a',goal:'ramp',role:'works',amount:4,day:'2026-09-20',note:'四处'};
  assert.equal((await post('report','audit-report',report)).status,201);
  const challenge={revision:1,proof:'ramp-a',role:'audit',confirmed:2,expected:1,day:'2026-10-03',note:'两处积水'};
  assert.equal((await post('challenge','audit-challenge',challenge)).status,201);
  const repeat=await post('challenge','audit-challenge',challenge);
  assert.equal(repeat.status,200);
  assert.equal(repeat.data.reused,true);
  const evidence=(await get('programme/harbour/evidence')).data[0];
  assert.equal(evidence.reported,4);
  assert.equal(evidence.confirmed,2);
  assert.equal(evidence.disputed,2);
  const preview=(await get('programme/harbour/preview/q3')).data;
  assert.equal(preview.goals[0].completed,2);
  assert.equal(preview.goals[0].disputed,2);
  const repeated=await post('challenge','audit-repeat',{...challenge,revision:2,expected:2});
  assert.equal(repeated.status,409);
  assert.equal(repeated.data.code,'under_review');
  const stale=await post('challenge','audit-stale',{...challenge,revision:2,expected:1});
  assert.equal(stale.status,409);
  assert.equal(stale.data.code,'stale_proof');
  assert.equal((await post('report','audit-other',{...report,revision:2,proof:'ramp-b'})).status,201);
  const over=await post('challenge','audit-over-b',
    {revision:3,proof:'ramp-b',role:'audit',confirmed:9,expected:3,note:'超出申报'});
  assert.equal(over.status,409);
  assert.equal(over.data.code,'disputed_balance');
  assert.equal(model.summary('harbour').revision,3);
  const ruling={revision:3,proof:'ramp-a',role:'audit',confirmed:2,outcome:'original',expected:2,note:'原期达标'};
  assert.equal((await post('adjudicate','audit-ruling',ruling)).status,201);
  assert.equal(model.evidence('harbour').find(row=>row.proof==='ramp-a').disputed,0);
  assert.equal(model.summary('harbour').revision,4);
});

test('late responses reuse receipt rather than reapplying a payment',async t=>{
  const {get,post}=await run(t);
  const commit={revision:0,order:'fund',goal:'ramp',cents:2400,day:'2026-09-02',note:'费用'};
  const pay={revision:1,order:'fund',cents:1300,day:'2026-09-03',note:'支付'};
  assert.equal((await post('commit','api-fund',commit)).status,201);
  const first=await post('pay','api-transaction',pay);
  assert.equal(first.status,201);
  const repeat=await post('pay','api-transaction',pay);
  assert.equal(repeat.status,200);
  assert.deepEqual(repeat.data,{...first.data,reused:true});
  const account=(await get('programme/harbour/finance')).data.accounts[0];
  assert.equal(account.paid,1300);
  assert.equal(account.held,1100);
  const trail=(await get('programme/harbour/statement/fund')).data;
  assert.equal(trail.entries.length,2);
  assert.equal(trail.disbursed,1300);
});

test('build emits deterministic content hashes and only discovers deferred features at call sites',async t=>{
  const folder=await mkdtemp(join(tmpdir(),'review-assets-'));
  t.after(()=>rm(folder,{recursive:true,force:true}));
  const manifest=await bundle(folder);
  const report=budget(manifest);
  assert.equal(manifest.single.length,1);
  assert.ok(manifest.split.length>=8);
  assert.ok(report.split.bytes<report.single.bytes*.7);
  assert.deepEqual(report.split.urls,['main.js']);
  assert.ok(report.delayed.every(row=>row.url.startsWith('chunks/')));
  const first=manifest.split.find(row=>row.url==='main.js');
  assert.ok(first.dynamicImports.length>=4);
  assert.equal(first.sources.includes('web/finance.js'),false);
  assert.equal(first.sources.includes('web/portfolio.js'),false);
  const second=await bundle(folder);
  assert.deepEqual(second,manifest);
  const saved=JSON.parse(await readFile(join(folder,'manifest.json'),'utf8'));
  assert.deepEqual(saved,manifest);
  const {origin}=await run(t,join(folder,'split'));
  const html=await fetch(origin);
  assert.match(await html.text(),/项目成效核对台/);
  const feature=manifest.split.find(row=>row.sources.includes('web/portfolio.js'));
  const chunk=await fetch(origin+'/'+feature.url);
  assert.match(chunk.headers.get('cache-control'),/immutable/);
  assert.equal(Number(chunk.headers.get('content-length')),feature.bytes);
});
