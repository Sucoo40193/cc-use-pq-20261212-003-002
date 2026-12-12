export class Refusal extends Error {
  constructor(code,message,status=409,details={}) {
    super(message);
    Object.assign(this,{code,status,details});
  }
}

export function requireThat(condition,code,message,status,details) {
  if (!condition) throw new Refusal(code,message,status,details);
}

export function integer(value,min,max,label) {
  requireThat(Number.isSafeInteger(value)&&value>=min&&value<=max,'number',label+'超出允许范围',422);
  return value;
}

export function date(value) {
  requireThat(typeof value==='string'&&/^20\d{2}-\d\d-\d\d$/.test(value),'date','请填写有效日期',422);
  const stamp=Date.parse(value+'T00:00:00Z');
  requireThat(Number.isFinite(stamp)&&new Date(stamp).toISOString().slice(0,10)===value,
    'date','请填写有效日期',422);
  return value;
}

export function identifier(value,label) {
  requireThat(typeof value==='string'&&/^[a-z][a-z0-9-]{0,43}$/.test(value),
    'id',label+'编号格式不正确',422);
  return value;
}

export function text(value,label,maximum=100) {
  const trimmed=typeof value==='string' ? value.trim() : '';
  requireThat(trimmed&&trimmed.length<=maximum&&!/[\u0000-\u001f]/.test(trimmed),
    'text',label+'缺失或格式不正确',422);
  return trimmed;
}
