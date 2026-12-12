import {bar,card,el,h,list,money,p} from './dom.js';

const phrases={commit:'资金承诺',pay:'支付',release:'解除承诺',return:'支付退回'};
const states={pending:'仍有待支付',disbursed:'已支付',closed:'结清'};

export function showStatement(host,data,id) {
  const timeline=data.entries.map(entry=>[
    h(4,phrases[entry.kind]+' · '+money(entry.cents)),
    p('款项日期 '+entry.day+' · 登记 '+entry.recorded),
    p('办理后待付 '+money(entry.held)+' · 实付 '+money(entry.paid)),
    p(entry.note,{class:'muted'}),
  ]);
  const file=el('a',{
    href:'/api/programme/'+id+'/statement/'+data.order+'.txt',
    download:true,
  },'下载往来凭据');
  const movement=data.entries.reduce((totals,entry)=>{
    if(entry.kind==='return') totals.returned+=entry.cents;
    if(entry.kind==='release') totals.released+=entry.cents;
    return totals;
  },{returned:0,released:0});
  host.replaceChildren(
    h(3,'资金单 '+data.order,{'data-statement':data.order}),
    p(data.goalName+' · '+data.fundName),
    card(h(4,states[data.status]),
      p('原承诺 '+money(data.committed)),
      p('支付总额 '+money(data.disbursed)),
      p('解除承诺 '+money(movement.released)+' · 支付退回 '+money(movement.returned)),
      p('已付净额 '+money(data.paid)+' · 待付 '+money(data.held))),
    list(timeline),bar(file),
  );
}
