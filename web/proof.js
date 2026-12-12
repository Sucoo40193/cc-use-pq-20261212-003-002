import {card,field,form,h,input,list,p} from './dom.js';

const phrases={report:'初次登记',correct:'更正',void:'作废'};

export function history(host,row,events,edit,submit) {
  const trail=events.map(event=>[
    h(4,phrases[event.kind]+' · 工作版 '+event.sequence),
    p(event.day+' · '+event.amount+' 件'),
    p(event.note,{class:'muted'}),
  ]);
  const removal=form(fields=>submit('void',{...fields,proof:row.proof,expected:row.sequence}),
    '作废当前凭证','data-void',field('作废理由',input('note',{maxlength:100})));
  host.replaceChildren(h(3,row.proof+' 的查验历史',{'data-timeline':row.proof}),
    list(trail),...(row.kind==='void'?[]:[card(h(4,'更正现行凭证'),edit(row)),removal]));
}
