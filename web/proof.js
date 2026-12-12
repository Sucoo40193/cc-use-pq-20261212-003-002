import {card,field,form,h,input,list,p,select} from './dom.js';

const phrases={report:'初次登记',correct:'更正',void:'作废',challenge:'复尺异议',adjudicate:'复查裁定'};
const outcomes={original:'原发生日追认',rework:'返工达标'};

function line(event) {
  if(event.kind==='challenge') return '申报 '+event.reported+' · 无争议 '+event.confirmed+' · 待核 '+event.disputed;
  if(event.kind==='adjudicate') return '确认 '+event.confirmed+' · '+(outcomes[event.outcome]??event.outcome);
  return event.amount+' 件';
}

export function history(host,row,events,edit,submit,review) {
  const trail=events.map(event=>[
    h(4,phrases[event.kind]+' · 工作版 '+event.sequence),
    p((event.day??'')+' · '+line(event)),
    p(event.note,{class:'muted'}),
  ]);
  const voided=row.kind==='void';
  const open=(row.disputed??0)>0;
  const facts=voided?p('该凭证已作废，仅保留历史。',{class:'muted'})
    :card(h(4,'当前口径'),
      p('原申报 '+(row.reported??row.amount)+' · 无争议确认 '+(row.confirmed??row.amount)+' · 争议待核 '+(row.disputed??0)),
      ...(open?[p('复尺异议未结清，原责任组不能更正或作废该凭证。',{class:'error'})]:[]));
  const acts=voided?[]
    :open?[card(h(4,'复查裁定'),review(row).ruling)]
    :[card(h(4,'核证组复尺'),review(row).challenge),
      card(h(4,'更正现行凭证'),edit(row)),card(h(4,'作废'),
        form(fields=>submit('void',{...fields,proof:row.proof,expected:row.sequence}),
          '作废当前凭证','data-void',field('作废理由',input('note',{maxlength:100}))))];
  host.replaceChildren(h(3,row.proof+' 的查验历史',{'data-timeline':row.proof}),
    list(trail),facts,...acts);
}
