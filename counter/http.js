import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {join,extname} from 'node:path';
import {Refusal,requireThat} from '../review/rules.js';

const formats={'.html':'text/html','.css':'text/css','.js':'text/javascript'};
function send(response,status,format,content,extra={}) {
  response.writeHead(status,{
    'content-type':format+'; charset=utf-8',
    'cache-control':'no-store',
    ...extra,
  });
  response.end(content);
}
const json=(response,status,value)=>send(response,status,'application/json',JSON.stringify(value));

async function receive(request) {
  requireThat(request.headers['content-type']?.split(';')[0]==='application/json','media','请以 JSON 提交',415);
  const parts=[];
  let size=0;
  for await(const bytes of request) {
    size+=bytes.length;
    if(size<=8192) parts.push(bytes);
  }
  requireThat(size<=8192,'limit','提交内容过长',413);
  let value;
  try {value=JSON.parse(Buffer.concat(parts));}
  catch {throw new Refusal('json','无法解析提交内容',400);}
  requireThat(value&&typeof value==='object'&&!Array.isArray(value),'json','请提交单个对象',400);
  return value;
}

function read(model,path) {
  if(path==='/api/programmes') return model.directory();
  if(path==='/api/portfolio/compare') return model.comparePublished();
  const portfolio=path.match(/^\/api\/portfolio\/(q[34])$/);
  if(portfolio) return model.published(portfolio[1]);
  const route=path.match(/^\/api\/programme\/([a-z]+)(?:\/(evidence|finance|preview|report|difference|proof|statement|queue)(?:\/([a-z0-9-]+))?)?$/);
  requireThat(route,'route','未找到这个查询入口',404);
  const [,id,kind,segment]=route;
  if(!kind) return model.summary(id);
  const needsDetail=['preview','report','difference','proof','statement'].includes(kind);
  requireThat(Boolean(segment)===needsDetail,'route','查询路径不完整',404);
  return needsDetail?model[kind](id,segment):model[kind](id);
}

async function asset(path,folder,response) {
  const name=path==='/'?'index.html':path.slice(1);
  requireThat(/^(?:chunks\/)?[\w-]+\.(?:html|css|js)$/.test(name),'asset','没有找到资源',404);
  let value;
  try {value=await readFile(join(folder,name));}
  catch (error) {
    if (error.code==='ENOENT') throw new Refusal('asset','没有找到资源',404);
    throw error;
  }
  send(response,200,formats[extname(name)],value,{
    'content-length':value.length,
    'cache-control':name.startsWith('chunks/')?'public,max-age=31536000,immutable':'no-cache',
  });
}

export function app(model,folder) {
  return createServer(async (request,response)=>{
    response.setHeader('X-Content-Type-Options','nosniff');
    response.setHeader('Content-Security-Policy',"default-src 'self'; base-uri 'none'; frame-ancestors 'none'");
    try {
      const {pathname:path}=new URL(request.url,'http://localhost');
      if(request.method==='POST') {
        const route=path.match(/^\/api\/programme\/([a-z]+)\/actions\/(report|correct|void|challenge|adjudicate|commit|pay|release|return|issue)$/);
        requireThat(route,'route','未找到这个办理入口',404);
        const data=model.issue(route[1],route[2],request.headers['x-operation'],await receive(request));
        return json(response,data.reused?200:201,data);
      }
      requireThat(request.method==='GET','method','此入口仅供查询',405);
      const slip=path.match(/^\/api\/programme\/([a-z]+)\/report\/(q[34])\.txt$/);
      if(slip) return send(response,200,'text/plain',model.print(slip[1],slip[2]),{
        'content-disposition':'attachment; filename="report-'+slip[1]+'-'+slip[2]+'.txt"',
      });
      const statement=path.match(/^\/api\/programme\/([a-z]+)\/statement\/([a-z0-9-]+)\.txt$/);
      if(statement) return send(response,200,'text/plain',model.statementText(statement[1],statement[2]),{
        'content-disposition':'attachment; filename="fund-'+statement[2]+'.txt"',
      });
      if(path.startsWith('/api/')) return json(response,200,read(model,path));
      await asset(path,folder,response);
    } catch(error) {
      if(error instanceof Refusal) return json(response,error.status,{code:error.code,message:error.message,details:error.details});
      console.error(error);
      json(response,500,{code:'internal',message:'核对台暂不可用'});
    }
  });
}
