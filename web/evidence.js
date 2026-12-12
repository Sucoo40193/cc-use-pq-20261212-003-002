import {bar,button,card,field,form,h,input,list,p,select} from './dom.js';

export async function render(host,head,task) {
  const rows=await task.query('evidence');
  if(task.signal.aborted) return;
  const details=card();
  let active;
  function edit(current) {
    const type=current?'correct':'report';
    const proof=input('proof',{value:current?.proof,readonly:Boolean(current),pattern:'[a-z][a-z0-9-]*',maxlength:44});
    const goal=select('goal',head.goals);
    if(current) goal.value=current.goal;
    return form(fields=>{
      const owner=head.goals.find(item=>item.id===fields.goal);
      return task.submit(type,{...fields,amount:Number(fields.amount),role:owner.assignee,expected:current?.sequence});
    },current?'保存更正':'登记凭证',current?'data-correct':'data-report',
    field('凭证编号',proof),field('成果项',goal),field('实际完成数量',input('amount',{type:'number',min:1,value:current?.amount??1})),
    field('发生日期',input('day',{type:'date',value:current?.day??'2026-09-20'})),
    field('现场核对说明',input('note',{maxlength:100,value:current?.note})));
  }

  async function trace(row) {
    active?.abort();
    const scope=new AbortController();
    active=scope;
    const signal=AbortSignal.any([task.signal,scope.signal]);
    details.textContent='正在读取凭证变动…';
    try {
      const [timeline,{history}] = await Promise.all([
        task.query('proof/'+row.proof,signal),
        import('./proof.js'),
      ]);
      if(!signal.aborted) history(details,row,timeline,edit,task.submit);
    } catch(error) {
      if(!signal.aborted) details.textContent=error.message;
    }
  }

  const entries=rows.map(row=>{
    const title=head.goals.find(item=>item.id===row.goal).title;
    return [h(3,title),p(row.proof+' · '+row.day+' · '+(row.kind==='void'?'已作废':row.amount+' 项')),
      bar(button('查看凭证历史',()=>trace(row),{'data-proof':row.proof,class:'quiet'}))];
  });
  host.replaceChildren(h(3,'成果凭证',{'data-evidence':true}),
    entries.length?list(entries):p('尚无凭证。'),card(h(3,'登记现场查验'),edit()),details);
}
