import {requireThat,date} from '../review/rules.js';

export const programmes=[
  {
    id:'harbour',name:'港湾无障碍服务点',area:'滨水片区',
    intake:'2026-07-01',funds:{public:180000,partner:60000},
    goals:[
      {id:'ramp',title:'步道入口坡道',unit:'处',target:4,assignee:'works',fund:'public'},
      {id:'desk',title:'咨询服务台',unit:'台',target:2,assignee:'service',fund:'partner'},
      {id:'sessions',title:'引导服务演练',unit:'次',target:4,assignee:'service',fund:'public'},
    ],
  },
  {
    id:'market',name:'旧街节能照明示范',area:'市集片区',
    intake:'2026-08-01',funds:{public:130000,partner:38000},
    goals:[
      {id:'fixtures',title:'更换公共照明灯具',unit:'组',target:8,assignee:'works',fund:'public'},
      {id:'meter',title:'校准节能计量点',unit:'处',target:3,assignee:'audit',fund:'partner'},
    ],
  },
  {
    id:'library',name:'阅览室延时服务',area:'北部片区',
    intake:'2026-07-05',funds:{public:115000,partner:24000},
    goals:[
      {id:'hours',title:'延时开放班次',unit:'班',target:12,assignee:'service',fund:'public'},
      {id:'study',title:'增加可用阅览座位',unit:'席',target:20,assignee:'works',fund:'partner'},
      {id:'signage',title:'更新指引标识',unit:'处',target:5,assignee:'works',fund:'public'},
    ],
  },
];

export const fundNames={public:'公共专项',partner:'协作配套'};
export const roles={works:'建设组',service:'服务组',audit:'核证组'};

export const windows=[
  {id:'q3',title:'三季度',from:'2026-07-01',through:'2026-10-01'},
  {id:'q4',title:'四季度',from:'2026-10-01',through:'2027-01-01'},
];

export function programme(id) {
  const found=programmes.find(row=>row.id===id);
  requireThat(found,'programme','找不到该示范项目',404);
  return found;
}
export function goal(plan,id) {
  const item=plan.goals.find(row=>row.id===id);
  requireThat(item,'goal','找不到该成果项',404);
  return item;
}
export function period(id) {
  const found=windows.find(row=>row.id===id);
  requireThat(found,'period','找不到该核对期间',404);
  return found;
}
export function inPeriod(window,day) {
  return window.from<=day && day<window.through;
}
export function workDay(plan,input,clock) {
  const day=date(input);
  requireThat(plan.intake<=day&&day<=clock,'day','发生日期早于项目启用或晚于当前日期',422);
  return day;
}

export function directory() {
  return programmes.map(({id,name,area})=>({id,name,area}));
}
