import {h,list,money,p} from './dom.js';

function sign(value) {
  return value>0?'+'+value:String(value);
}

export function renderDifference(host,data) {
  const rows=data.goals.map(row=>[h(4,row.title),
    p('签发 '+row.published+' / 现行 '+row.current+' '+row.unit),
    p('变化 '+sign(row.change)+' '+row.unit,{'data-change':row.id}),
    p('申报 '+(row.publishedReported??row.published)+' → '+row.currentReported+' '+row.unit+
      ' · 争议待核 '+(row.publishedDisputed??0)+' → '+row.currentDisputed+' '+row.unit,
      {'data-review':row.id}),
    p('签发净支付 '+money(row.publishedPaid)+' / 现行 '+money(row.currentPaid))]);
  const accounts=data.accounts.map(row=>[h(4,row.name),
    p('当期净支付 '+money(row.original)+' → '+money(row.current)),
    p('现行待付 '+money(row.retained)+' · 可用 '+money(row.available)),
    ...(row.overpaid?[p('超付待核 '+money(row.overpaid),{class:'error'})]:[])]);
  host.replaceChildren(h(3,'签发后差异',{'data-difference':data.window}),
    p('签发工作版 '+data.initialRevision+' · 现行工作版 '+data.currentRevision),
    h(4,'成果数量'),list(rows),h(4,'资金净额'),list(accounts));
}
