import {bar,button,card,field,form,h,input,list,money,p,select} from './dom.js';

export async function render(host,head,task) {
  const data=await task.query('finance');
  if(task.signal.aborted) return;
  const accountNames={public:'公共专项',partner:'协作配套'};
  const custody=new Map(data.custody.map(row=>[row.goal,row]));
  const adjust=card();
  const commit=form(values=>task.submit('commit',{...values,cents:Number(values.cents)}),
    '登记资金承诺','data-commit',
    field('资金单编号',input('order',{pattern:'[a-z][a-z0-9-]*'})),
    field('用途成果项',select('goal',head.goals)),
    field('金额（分）',input('cents',{type:'number',min:1,max:99999999})),
    field('发生日期',input('day',{type:'date',value:'2026-09-19'})),
    field('说明',input('note',{maxlength:100})));
  const limits=data.custody.filter(row=>row.cap!==null||row.overpaid).map(row=>[h(4,row.title),
    p('无争议确认 '+row.confirmed+' / 目标 '+row.target+' · 申报 '+row.reported),
    p('确认上限 '+money(row.cap??row.promise)+' · 已付 '+money(row.paid)+' · 可付 '+money(row.payable),
      {'data-custody':row.goal}),
    ...(row.overpaid?[p('超付待核 '+money(row.overpaid),{class:'error'})]:[])]);
  const accounts=data.accounts.map(row=>[h(4,accountNames[row.fund]),
    p('批准 '+money(row.limit)+' · 可用 '+money(row.free)),
    p('待付 '+money(row.held)+' · 实付 '+money(row.paid),{class:'muted'}),
    ...(row.overpaid?[p('含超付待核 '+money(row.overpaid),{class:'error'})]:[])]);
  function edit(order,kind) {
    statement?.abort();
    const labels={pay:'登记支付',release:'解除承诺',return:'登记退回'};
    const limit=custody.get(order.goal);
    let max=kind==='return'?order.paid:order.held;
    if(kind==='pay'&&limit?.disputed>0) max=Math.min(max,limit.payable);
    adjust.replaceChildren(h(4,labels[kind]+' · '+order.order),
      form(values=>task.submit(kind,{...values,order:order.order,cents:Number(values.cents)}),
        labels[kind],'data-money-submit',
        field('金额（分）',input('cents',{type:'number',min:1,max,value:max})),
        field('发生日期',input('day',{type:'date',value:order.lastDay})),
        field('说明',input('note',{maxlength:100}))));
  }
  let statement;
  async function openStatement(order) {
    statement?.abort();
    statement=new AbortController();
    const signal=AbortSignal.any([task.signal,statement.signal]);
    adjust.textContent='正在读取资金往来…';
    try {
      const [info,module]=await Promise.all([
        task.query('statement/'+order,signal),import('./statement.js'),
      ]);
      if(!signal.aborted) module.showStatement(adjust,info,head.id);
    } catch(error) {
      if(!signal.aborted) adjust.textContent=error.message;
    }
  }
  const orders=data.orders.map(row=>{
    const limit=custody.get(row.goal);
    const blocked=Boolean(limit&&limit.disputed>0&&limit.payable<=0);
    return [h(4,row.order),p(accountNames[row.fund]+' · '+row.goal),
    p('待付 '+money(row.held)+' · 已付 '+money(row.paid)),
    ...(blocked?[p('复尺争议未结清，暂缓新增支付；可退回超付或等待裁定。',{class:'error'})]:[]),
    bar(button('支付',()=>edit(row,'pay'),{'data-pay':row.order,disabled:!row.held||blocked}),
      button('解除',()=>edit(row,'release'),{disabled:!row.held,class:'quiet'}),
      button('登记退回',()=>edit(row,'return'),{disabled:!row.paid,class:'quiet'}),
      button('查看资金往来',()=>openStatement(row.order),{'data-statement-open':row.order,class:'quiet'}))];
  });
  host.replaceChildren(h(3,'资金台账',{'data-finance':true}),list(accounts),
    ...(limits.length?[card(h(3,'复尺确认进度'),list(limits))]:[]),
    card(h(3,'新承诺'),commit),h(3,'已登记资金单'),
    orders.length?list(orders):p('尚未登记资金单。'),adjust);
}
