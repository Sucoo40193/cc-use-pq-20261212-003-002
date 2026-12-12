import {Fault,query,send} from './api.js';
import {bar,button,card,h,p} from './dom.js';

const lobby=document.getElementById('programmes');
const desk=document.getElementById('work');
const status=document.getElementById('status');
let controller;
let pending;
let saving=false;

const modes={
  evidence:{title:'成果凭证',module:()=>import('./evidence.js')},
  finance:{title:'资金台账',module:()=>import('./finance.js')},
  periods:{title:'期间核对',module:()=>import('./periods.js')},
};

function inform(message,error=false) {
  status.textContent=message;
  status.classList.toggle('error',error);
}

async function open(id,mode='evidence') {
  controller?.abort();
  controller=new AbortController();
  const {signal}=controller;
  desk.hidden=false;
  desk.textContent='正在读取项目…';
  try {
    const head=await query('programme/'+id,{signal});
    if(signal.aborted) return;
    const view=card();
    desk.replaceChildren(h(2,head.name,{'data-project':id,'data-revision':head.revision}),
      p('当前工作版 '+head.revision),bar(...Object.entries(modes).map(([name,destination])=>
        button(destination.title,()=>open(id,name),{'data-view':name,class:'quiet','aria-pressed':name===mode}))),
      view);
    const module=await modes[mode].module();
    if(signal.aborted) return;
    const base='programme/'+id;
    await module.render(view,head,{
      signal,query:(part,scope=signal)=>query(base+'/'+part,{signal:scope}),
      submit:(action,input)=>{
        if(pending||saving||signal.aborted) return;
        pending={url:base+'/actions/'+action,mode,id,input:{...input,revision:head.revision},
          signal,key:crypto.randomUUID()};
        return settle();
      },
    });
  } catch(error) {
    if(!signal.aborted) desk.textContent=error.message;
  }
}

async function settle() {
  if(saving||!pending) return;
  const current=pending;
  saving=true;
  inform('正在办理…');
  try {
    const result=await send(current.url,current.key,current.input);
    pending=null;
    inform(result.reused?'原回执已取回。':'已保存。');
    if(!current.signal.aborted) await open(current.id,current.mode);
  } catch(error) {
    if(error instanceof Fault&&error.status<500) {
      pending=null;
      inform(error.message,true);
      if(error.code==='stale') status.append(' ',button('读取当前版本',()=>open(current.id,current.mode)));
    } else {
      inform('暂未收到操作回执。',true);
      status.append(' ',button('重试同一操作',settle));
    }
  } finally {
    saving=false;
  }
}

document.getElementById('portfolio').addEventListener('click',async ()=>{
  controller?.abort();
  controller=new AbortController();
  const {signal}=controller;
  desk.hidden=false;
  desk.textContent='正在打开报送进度…';
  try {
    const module=await import('./portfolio.js');
    if(!signal.aborted) module.showPortfolio(desk,signal);
  } catch(error) {
    if(!signal.aborted) desk.textContent=error.message;
  }
});

query('programmes').then(rows=>{
  lobby.replaceChildren(...rows.map(row=>card(h(3,row.name),p(row.area),
    bar(button('打开项目',()=>open(row.id),{'data-open':row.id})))));
}).catch(error=>inform(error.message,true));
