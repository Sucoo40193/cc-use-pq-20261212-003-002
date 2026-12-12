import {resolve} from 'node:path';
import {counter} from './desk.js';
import {app} from './http.js';

const variant=process.env.REVIEW_BUILD??'split';
if(!['split','single'].includes(variant)) throw new Error('请指定 split 或 single 构建');
const model=counter(process.env.REVIEW_DB??'programme.sqlite');
const server=app(model,resolve('dist',variant));
server.listen(Number(process.env.PORT??8080),'127.0.0.1',()=>{
  console.log('项目成效核对台 http://127.0.0.1:'+server.address().port);
});
for(const signal of ['SIGINT','SIGTERM']) process.once(signal,()=>server.close(()=>model.close()));
