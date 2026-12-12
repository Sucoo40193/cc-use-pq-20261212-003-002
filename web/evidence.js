import {bar,button,card,field,form,h,input,list,p,select} from './dom.js';

const units={original:'原发生日已达标',rework:'返工后达标'};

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

  function review(current) {
    const disputed=current.disputed??0;
    const challenge=form(fields=>task.submit('challenge',{
      proof:current.proof,role:'audit',expected:current.sequence,
      confirmed:Number(fields.confirmed),day:fields.day,note:fields.note,
    }),'登记复尺异议','data-challenge',
    field('无争议确认量',input('confirmed',{type:'number',min:0,max:current.reported??current.amount,value:Math.max(0,(current.reported??current.amount)-1)})),
    field('复尺日期',input('day',{type:'date',value:'2026-10-03'})),
    field('异议说明',input('note',{maxlength:100})));
    const ruling=form(fields=>task.submit('adjudicate',{
      proof:current.proof,role:'audit',expected:current.sequence,
      confirmed:Number(fields.confirmed),outcome:fields.outcome,day:fields.day,note:fields.note,
    }),'登记复查裁定','data-adjudicate',
    field('本次确认量',input('confirmed',{type:'number',min:0,max:disputed,value:disputed})),
    field('裁定方式',select('outcome',[{id:'original',title:units.original},{id:'rework',title:units.rework}])),
    field('达标日期',input('day',{type:'date',value:'2026-10-18'})),
    field('裁定说明',input('note',{maxlength:100})));
    return {challenge,ruling};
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
      if(!signal.aborted) history(details,row,timeline,edit,task.submit,review);
    } catch(error) {
      if(!signal.aborted) details.textContent=error.message;
    }
  }

  const entries=rows.map(row=>{
    const title=head.goals.find(item=>item.id===row.goal).title;
    const state=row.kind==='void'?'已作废':(row.disputed??0)>0
      ?'无争议 '+(row.confirmed??0)+' · 争议待核 '+row.disputed
      :(row.reported??row.amount)+' 项';
    return [h(3,title),p(row.proof+' · '+row.day+' · '+state),
      bar(button('查看凭证历史',()=>trace(row),{'data-proof':row.proof,class:'quiet'}))];
  });
  host.replaceChildren(h(3,'成果凭证',{'data-evidence':true}),
    entries.length?list(entries):p('尚无凭证。'),card(h(3,'登记现场查验'),edit()),details);
}
