import {readFile, writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

function cells(buckets, phase, category) {
  return buckets[phase]?.[category] ?? {wire:0,count:0,failed:0};
}

function format(n) {
  return Number.isFinite(n) ? Math.round(n).toLocaleString('zh-CN') : '未采集';
}

function compare(single, split) {
  const first = cells(single.buckets,'entry','script');
  const second = cells(split.buckets,'entry','script');
  const metrics = [
    ['首页脚本传输字节', first.wire, second.wire],
    ['首页 API 请求数', cells(single.buckets,'entry','api').count, cells(split.buckets,'entry','api').count],
    ['首次内容绘制 ms',single.initial.display.paint['first-contentful-paint'],split.initial.display.paint['first-contentful-paint']],
    ['全流程脚本执行 ms',single.runtime.ScriptDuration*1000,split.runtime.ScriptDuration*1000],
    ['全流程任务执行 ms',single.runtime.TaskDuration*1000,split.runtime.TaskDuration*1000],
    ['结束时 JS 堆字节',single.runtime.JSHeapUsedSize,split.runtime.JSHeapUsedSize],
  ];
  return metrics.map(([title,before,after]) => {
    const delta=Number.isFinite(before)&&Number.isFinite(after)?format(after-before):'—';
    return '| '+[title,format(before),format(after),delta].join(' | ')+' |';
  });
}

function segment(variant) {
  const lines = [];
  for (const [stage,categories] of Object.entries(variant.buckets)) {
    for (const [name,value] of Object.entries(categories)) {
      lines.push('| '+[stage,name,value.count,format(value.wire),value.failed].join(' | ')+' |');
    }
  }
  return lines;
}

function trafficTable(report) {
  const lines = ['| 阶段 | 请求 | 方法 | 状态 | 相对起点 ms | 耗时 ms | 传输字节 |',
    '| --- | --- | --- | --- | ---: | ---: | ---: |'];
  for (const item of report.waterfall) {
    const outcome=item.error?'请求中断':item.status??'未知';
    lines.push('| '+[
      item.phase,item.path,item.method,outcome,
      item.atMs,item.durationMs,format(item.wire),
    ].join(' | ')+' |');
  }
  return lines;
}

export function markdown(report) {
  const {standard,single,split,chromium} = report;
  const lines = [
    '# 项目成效核对台移动端实测报告',
    '',
    'Chromium '+chromium+'，视口 '+standard.viewport.width+'×'+standard.viewport.height+
      '，CPU 降速 '+standard.cpu+' 倍，网络延迟 '+standard.latency+' ms。',
    '',
    '| 测量项 | 整包 | 拆包 | 拆包减整包 |',
    '| --- | ---: | ---: | ---: |',
    ...compare(single,split),
    '',
    '布局偏移累计最大会话窗：整包 '+single.layout.toFixed(4)+'，拆包 '+split.layout.toFixed(4)+'。',
    '单次时序受机器调度影响；字节和阶段请求更适合比较稳定的构建边界。',
    '',
  ];
  for (const [name,variant] of [['整包',single],['拆包',split]]) {
    lines.push('## '+name+'各阶段','','| 阶段 | 类别 | 次数 | 字节 | 失败 |',
      '| --- | --- | ---: | ---: | ---: |',...segment(variant),'',
      '### 请求时间线','',...trafficTable(variant),'');
  }
  const delta=split.outcome.delta.goals[0];
  const frozen=split.outcome.frozen;
  lines.push('## 核对结果','',
    '复尺异议冻结：申报 '+split.outcome.issued.goals[0].reported+' '+split.outcome.issued.goals[0].unit+
      '，无争议 '+split.outcome.issued.goals[0].completed+' '+split.outcome.issued.goals[0].unit+
      '，争议待核 '+split.outcome.issued.goals[0].disputed+' '+split.outcome.issued.goals[0].unit+'。',
    '超限付款拦截：争议期间累计净实付 '+format(frozen.account.paid)+' 分，无争议确认对应的承诺上限 '+
      format(frozen.custody.cap)+' 分，超付待核 '+format(frozen.account.overpaid)+
      ' 分；既有流水与凭据保持不变，新增支付被拦下，裁定提高确认量后上限同步放开。',
    '弱网重试：支付回执丢包后重放同一操作，未重复扣款，资金单净支付 '+format(split.outcome.ledger.paid)+' 分。',
    '跨期分批裁定：三季度正式报告签发工作版 '+split.outcome.issued.revision+'，签发后追认 '+delta.change+' '+
      delta.unit+'，返工达标部分计入四季度当期进展。',
    '片区汇总：三季度已签发项目仍只按正式完成数报送；跨期裁定后资金单剩余待付 '+
      format(split.outcome.final.held)+' 分，净实付 '+format(split.outcome.final.paid)+' 分。','');
  return lines.join('\n');
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const directory = resolve(process.argv[2] ?? process.env.REVIEW_REPORT ?? 'dist/report');
  const report = JSON.parse(await readFile(resolve(directory,'traffic.json'),'utf8'));
  await writeFile(resolve(directory,'comparison.md'),markdown(report));
}
