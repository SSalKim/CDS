/* 모델예측성능진단 페이지 계산 규칙(순수 함수). 브라우저(window.VerifyCore)와 node 테스트(module.exports)에서 함께 쓴다.
   자료: R2 verify/summary.json (생산 저장소 public_charts/verify/job.py write_summary).
   합계 칸 [n, Σe, Σe², Σ|e|] (벡터 바람은 e=|ΔV|), 강수 분할표 [적중, 오경보, 놓침, 정상 무강수]. */
(function(global){
'use strict';

// Fixed order (user 12-19, same as the weekly guidance page): KIM, UKUM, ECMWF, AIFS, GFS, AIGFS, CMC, ICON.
const MODEL_ORDER=['kim','ukmo','ecmwf','aifs','gfs','aigfs','cmc','icon'];
/* 손님 모델(12-22 사용자: WeatherNext 3). 일부 날짜와 지상 요소만 있어 다른 모델의 표본을 줄이지 않게 따로 합산된다.
   켜면 지상 점수는 이 모델도 있는 사례만으로 모든 모델을 비교하고(withGuest), 끄면 예전과 같다. */
const GUEST='weathernext';
const GUEST_DEFAULT_DAYS=7; // 이만큼 순위일이 모이면 처음부터 켠다
const MODEL_INFO={
ecmwf:{name:'ECMWF',color:'#e11d2e'},
aifs:{name:'AIFS',color:'#f472b6'},
gfs:{name:'GFS',color:'#16a34a'},
aigfs:{name:'AIGFS',color:'#84cc16'},
cmc:{name:'CMC',color:'#0891b2'},
ukmo:{name:'UKUM',color:'#2563eb'},
icon:{name:'ICON',color:'#9333ea'},
kim:{name:'KIM_GDAPS',color:'#f97316'},
weathernext:{name:'WeatherNext 3',color:'#92400e'}
};
// 생산 쪽 scores.VARIABLES와 같은 내용(요약 파일에 없을 때 쓴다).
const VARIABLES={
t2m:{name:'2 m 기온',unit:'°C',group:'surface'},
t2m_raw:{name:'2 m 기온(보정 전)',unit:'°C',group:'surface'},
td2m:{name:'2 m 이슬점',unit:'°C',group:'surface'},
mslp:{name:'해면기압',unit:'hPa',group:'surface'},
ws10:{name:'10 m 풍속',unit:'m/s',group:'surface'},
wind10:{name:'10 m 바람 벡터 오차',unit:'m/s',group:'surface',vector:true},
precip6:{name:'6시간 강수',unit:'mm',group:'surface',precip:6},
precip24:{name:'24시간 강수',unit:'mm',group:'surface',precip:24},
t850:{name:'850 hPa 기온',unit:'°C',group:'upper'},
z500:{name:'500 hPa 고도',unit:'gpm',group:'upper'},
dd700:{name:'700 hPa 습수(T−Td)',unit:'°C',group:'upper'},
wind850:{name:'850 hPa 바람 벡터 오차',unit:'m/s',group:'upper',vector:true},
ws250:{name:'250 hPa 풍속',unit:'m/s',group:'upper'}
};
const STAT_NAMES={bias:'BIAS',rmse:'RMSE',mae:'MAE',ets:'ETS',pod:'POD',far:'FAR',fbi:'FBI'};
// 순위 기준 지표. 기온은 보정 끄기(raw)에서 t2m_raw로 바뀐다.
const METRICS=[
{id:'t2m_mae',v:'t2m',stat:'mae'},
{id:'t2m_rmse',v:'t2m',stat:'rmse'},
{id:'td2m_rmse',v:'td2m',stat:'rmse'},
{id:'mslp_rmse',v:'mslp',stat:'rmse'},
{id:'ws10_rmse',v:'ws10',stat:'rmse'},
{id:'wind10_rmse',v:'wind10',stat:'rmse'},
{id:'precip6_ets1',v:'precip6',stat:'ets',threshold:1},
{id:'precip24_ets1',v:'precip24',stat:'ets',threshold:1},
{id:'t850_rmse',v:'t850',stat:'rmse'},
{id:'z500_rmse',v:'z500',stat:'rmse'},
{id:'dd700_rmse',v:'dd700',stat:'rmse'},
{id:'wind850_rmse',v:'wind850',stat:'rmse'},
{id:'ws250_rmse',v:'ws250',stat:'rmse'}
];

function orderModels(list){
const place=model=>model===GUEST?90:MODEL_ORDER.indexOf(model)+1||99;
return [...list].sort((a,b)=>place(a)-place(b));
}

function variableOf(name,corrected){
return name==='t2m' && !corrected?'t2m_raw':name;
}

function addCells(target,cell){
if(!cell) return target;
const out=target?target.slice():new Array(cell.length).fill(0);
cell.forEach((value,k)=>{out[k]=(out[k]||0)+value;});
return out;
}

function stat(cell,name){
if(!cell || !(cell[0]>0)) return null;
const n=cell[0];
if(name==='bias') return cell[1]/n;
if(name==='rmse') return Math.sqrt(Math.max(cell[2],0)/n);
if(name==='mae') return cell[3]/n;
return null;
}

function categorical(table,name){
if(!table) return null;
const [a,b,c,d]=table;
const n=a+b+c+d;
if(!(n>0)) return null;
if(name==='pod') return a+c>0?a/(a+c):null;
if(name==='far') return a+b>0?b/(a+b):null;
if(name==='fbi') return a+c>0?(a+b)/(a+c):null;
if(name==='ets'){
const random=(a+b)*(a+c)/n;
const denominator=a+b+c-random;
return denominator>0?(a-random)/denominator:null;
}
return null;
}

function higherIsBetter(metric){
return metric.stat==='ets' || metric.stat==='pod';
}

function tableKey(v,threshold){
return `${v}_${Number(threshold)}`;
}

// 하루(초기일) 기록에서 지표 값 {모델: 값}
function dayValues(day,metric,corrected){
const v=variableOf(metric.v,corrected);
const out={};
if(metric.stat==='ets'){
const tables=(day.contingency||{})[tableKey(v,metric.threshold)]||{};
Object.entries(tables).forEach(([model,table])=>{
const value=categorical(table,'ets');
if(value!==null) out[model]=value;
});
}
else{
Object.entries((day.sums||{})[v]||{}).forEach(([model,cell])=>{
const value=stat(cell,metric.stat);
if(value!==null) out[model]=value;
});
}
return out;
}

function isRanked(day,metric,corrected){
return (day.ranked||[]).includes(variableOf(metric.v,corrected));
}

// 같은 값은 같은 순위(1,1,3...)
function rankValues(values,higher){
const entries=Object.entries(values).sort((x,y)=>higher?y[1]-x[1]:x[1]-y[1]);
const ranks={};
entries.forEach(([model,value],k)=>{
const prev=k?entries[k-1]:null;
ranks[model]=prev && Math.abs(prev[1]-value)<1e-12?ranks[prev[0]]:k+1;
});
return ranks;
}

function rankHistory(days,metric,corrected){
const higher=higherIsBetter(metric);
return days.filter(day=>isRanked(day,metric,corrected)).map(day=>{
const values=dayValues(day,metric,corrected);
return {date:day.date,values,ranks:rankValues(values,higher)};
});
}

function winCounts(history){
const wins={};
history.forEach(item=>Object.entries(item.ranks).forEach(([model,rank])=>{
if(rank===1) wins[model]=(wins[model]||0)+1;
}));
return wins;
}

// 가장 최근 날부터 이어진 1위 연속 일수
function currentStreak(history){
if(!history.length) return null;
const last=history[history.length-1];
const leaders=Object.keys(last.ranks).filter(model=>last.ranks[model]===1);
if(leaders.length!==1) return null;
const model=leaders[0];
let count=0;
for(let k=history.length-1;k>=0 && history[k].ranks[model]===1;k--) count++;
return {model,days:count};
}

// 기간 누적: 각 변수에서 순위가 매겨진(모든 모델 공통 표본) 날만 합친다.
function periodTable(days,variables,corrected){
const out={};
variables.forEach(name=>{
const v=variableOf(name,corrected);
const sums={},tables={};
days.forEach(day=>{
if(!(day.ranked||[]).includes(v)) return;
Object.entries((day.sums||{})[v]||{}).forEach(([model,cell])=>{sums[model]=addCells(sums[model],cell);});
Object.entries(day.contingency||{}).forEach(([key,byModel])=>{
if(!key.startsWith(v+'_')) return;
Object.entries(byModel).forEach(([model,table])=>{
tables[key]=tables[key]||{};
tables[key][model]=addCells(tables[key][model],table);
});
});
});
out[name]={variable:v,sums,tables};
});
return out;
}

function leadCurve(leadSums,v,statName,threshold){
// leadSums: summary.leads.sums 또는 .contingency
const out={};
const source=statName==='ets'||statName==='pod'||statName==='far'||statName==='fbi'
?(leadSums.contingency||{})[tableKey(v,threshold)]
:(leadSums.sums||{})[v];
Object.entries(source||{}).forEach(([model,leads])=>{
out[model]=Object.keys(leads).map(Number).sort((a,b)=>a-b).map(lead=>{
const cell=leads[String(lead)];
const value=(statName in {ets:1,pod:1,far:1,fbi:1})?categorical(cell,statName):stat(cell,statName);
return {lead,value,n:cell[0]};
}).filter(point=>point.value!==null);
});
return out;
}

/* 첫 순위가 나올 날(KST): 모든 모델이 들어온 첫 초기일의 00 UTC 사이클이 rankDays일 뒤까지 검증되는 날.
   이미 순위가 있거나(name을 주면 그 변수의 순위) 그런 날이 없으면 null. */
function firstRankDate(days,rankDays,name){
if((days||[]).some(day=>name?(day.ranked||[]).includes(name):(day.ranked||[]).length)) return null;
const first=[...(days||[])].sort((a,b)=>a.date<b.date?-1:1).find(day=>!(day.missing||[]).length);
if(!first) return null;
return new Date(Date.UTC(+first.date.slice(0,4),+first.date.slice(4,6)-1,+first.date.slice(6,8)+rankDays)).toISOString().slice(0,10).replace(/-/g,'');
}

function isUpper(name){
return (VARIABLES[name]||{}).group==='upper';
}

const pick=(values,keep)=>Object.fromEntries(Object.entries(values||{}).filter(([key])=>keep(key)));

/* 손님을 켠 요약: 손님도 있는 사례만 합친 값이고, 손님이 없는 날은 순위가 없다. 고층은 12-23 자료부터 받으므로(지난 자료는 요금이 들어
   받지 않음) 순위와 누적 점수는 요소마다 손님까지 순위가 나온 날이 생기기 전에는 손님 없는 원래 값을 쓴다. 리드 곡선은 손님 점수가
   하나라도 있으면 바로 손님이 있는 사례로 그린다(12-24 사용자). */
function withGuest(summary,guest){
const own=(summary.guests||{})[guest];
if(!own) return summary;
const leads=summary.leads||{},ownLeads=own.leads||{};
const shared=name=>!isUpper(name) || guestRankedDays(summary,guest,name)>0;
const mixed=(base,found,keep=shared)=>({...pick(base,name=>!keep(name)),...pick(found,keep)});
const inLeads=name=>!isUpper(name) || guest in ((ownLeads.sums||{})[name]||{});
return {...summary,models:[...(summary.models||MODEL_ORDER),guest],
days:(summary.days||[]).map(day=>{
const found=(day.guests||{})[guest];
return {...day,missing:found?day.missing:[...(day.missing||[]),guest],
ranked:[...(day.ranked||[]).filter(name=>!shared(name)),...((found||{}).ranked||[]).filter(shared)],
sums:mixed(day.sums,(found||{}).sums),contingency:(found||{}).contingency||{}};
}),
leads:{...leads,sums:mixed(leads.sums,ownLeads.sums,inLeads),contingency:ownLeads.contingency||{}}};
}

function guestRankedDays(summary,guest,name){
return (summary.days||[]).filter(day=>(((day.guests||{})[guest]||{}).ranked||[]).includes(name||'t2m')).length;
}

/* 고층 리드 곡선이 손님 때문에 짧은 기간만 담고 있으면 손님의 첫 초기일, 아니면 null (순위일이 생기면 null) */
function guestUpperStart(summary,guest,name){
if(!isUpper(name) || guestRankedDays(summary,guest,name)>0) return null;
return (summary.days||[]).filter(day=>guest in ((((day.guests||{})[guest]||{}).sums||{})[name]||{})).map(day=>day.date).sort()[0]||null;
}

/* 리드 곡선에서 다른 모델보다 먼저 끝나는 모델과 그 마지막 리드 [{model,lead}] (이른 순) */
function earlyEnds(maxLeads){
const entries=Object.entries(maxLeads||{});
const last=Math.max(0,...entries.map(([,lead])=>lead));
return entries.filter(([,lead])=>lead<last).map(([model,lead])=>({model,lead})).sort((a,b)=>a.lead-b.lead);
}

function filterDays(days,count,endDate){
const sorted=[...(days||[])].sort((a,b)=>a.date<b.date?-1:1);
if(!sorted.length) return [];
const last=endDate||sorted[sorted.length-1].date;
const end=Date.UTC(+last.slice(0,4),+last.slice(4,6)-1,+last.slice(6,8));
const start=end-(count-1)*86400000;
return sorted.filter(day=>{
const t=Date.UTC(+day.date.slice(0,4),+day.date.slice(4,6)-1,+day.date.slice(6,8));
return t>=start && t<=end;
});
}

/* ---- 샘플 자료 ---- */
function seeded(seed){
let s=seed>>>0;
return ()=>{s=(s*1664525+1013904223)>>>0;return s/4294967296;};
}

// Each model's last lead (public_charts/verify upper.py MAX_LEAD, capped at 240 h).
const SAMPLE_MAX_LEAD={ecmwf:240,aifs:240,gfs:240,aigfs:240,kim:240,cmc:240,icon:180,ukmo:168};
function buildSample(nowMs){
const random=seeded(20261218);
const models=MODEL_ORDER.slice();
const upperModels=models.slice();
const skill={ecmwf:0.8,aifs:0.85,gfs:1.0,aigfs:0.95,cmc:1.05,ukmo:0.9,icon:1.0,kim:0.97};
const base={t2m:1.6,t2m_raw:2.1,td2m:2.0,mslp:1.4,ws10:1.6,wind10:2.4,precip6:1.2,precip24:3.0,t850:1.1,z500:14,dd700:5,wind850:3.2,ws250:4.5};
const bias={t2m:-0.3,t2m_raw:-0.8,td2m:0.4,mslp:0.1,ws10:0.6,precip6:0.1,precip24:0.3,t850:0.1,z500:2,dd700:-0.6,ws250:-0.8};
const upper=new Set(['t850','z500','dd700','wind850','ws250']);
const cell=(rmse,b,n)=>{
const mae=rmse*0.8;
return [n,b*n,(rmse*rmse)*n,mae*n];
};
const today=new Date(nowMs);
const days=[];
for(let back=95;back>=6;back--){
const d=new Date(Date.UTC(today.getUTCFullYear(),today.getUTCMonth(),today.getUTCDate()-back));
const date=d.toISOString().slice(0,10).replace(/-/g,'');
const day={date,sums:{},contingency:{},ranked:[],models,final:back>12,missing:[]};
Object.keys(base).forEach(v=>{
const list=upper.has(v)?upperModels:models;
day.sums[v]={};
list.forEach(model=>{
const noise=1+0.25*(random()-0.5);
const n=upper.has(v)?160:v==='precip24'?380:1900;
day.sums[v][model]=cell(base[v]*skill[model]*noise,(bias[v]||0)*(0.5+random()),n);
});
day.ranked.push(v);
if(v==='precip6'||v==='precip24'){
[0.1,1,5,10].forEach(threshold=>{
const key=tableKey(v,threshold);
day.contingency[key]={};
models.forEach(model=>{
const events=Math.round((v==='precip6'?120:60)/threshold**0.6*(0.5+random()));
const hits=Math.round(events*(0.75-0.3*(skill[model]-0.8))*(0.8+0.3*random()));
const falseAlarms=Math.round(events*(0.35+0.2*random()));
day.contingency[key][model]=[hits,falseAlarms,events-hits,(v==='precip6'?1900:380)-events-falseAlarms];
});
});
}
});
days.push(day);
}
const leads={sums:{},contingency:{}};
Object.keys(base).forEach(v=>{
const list=upper.has(v)?upperModels:models;
const step=upper.has(v)?12:v==='precip24'?24:6;
leads.sums[v]={};
list.forEach(model=>{
leads.sums[v][model]={};
for(let lead=step;lead<=SAMPLE_MAX_LEAD[model];lead+=step){
const growth=0.55+0.45*Math.pow(lead/24,0.9)*0.35;
leads.sums[v][model][String(lead)]=cell(base[v]*skill[model]*growth,(bias[v]||0),upper.has(v)?320:3800);
}
});
});
['precip6','precip24'].forEach(v=>[0.1,1,5,10].forEach(threshold=>{
const key=tableKey(v,threshold);
leads.contingency[key]={};
models.forEach(model=>{
leads.contingency[key][model]={};
for(let lead=v==='precip6'?6:24;lead<=SAMPLE_MAX_LEAD[model];lead+=v==='precip6'?6:24){
const events=Math.round(900/threshold**0.6);
const quality=Math.max(0.15,0.8-lead/400-(skill[model]-0.8)*0.4);
const hits=Math.round(events*quality);
leads.contingency[key][model][String(lead)]=[hits,Math.round(events*(1-quality)*0.8),events-hits,20000];
}
});
}));
// 손님은 최근 20일치만 있고, 고층은 그중 최근 10일치만 있다. 값은 첫 모델의 점수를 조금 바꾼 것이다.
const guestCell=(values,factor)=>{const [n,b,r,m]=values;return [n,b*factor,r*factor*factor,m*factor];};
const addGuest=(byKey,keep,table)=>Object.fromEntries(Object.entries(pick(byKey,keep)).map(([key,byModel])=>[key,{...byModel,
[GUEST]:table?byModel.aifs:guestCell(byModel.aifs,0.9+0.2*random())}]));
days.slice(-20).forEach((day,k)=>{
const keep=v=>k>=10 || !isUpper(v);
day.guests={[GUEST]:{sums:addGuest(day.sums,keep),contingency:addGuest(day.contingency,keep,true),ranked:day.ranked.filter(keep)}};
});
const guestLeads={sums:{},contingency:{}};
Object.keys(leads.sums).forEach(v=>{
guestLeads.sums[v]={...leads.sums[v],[GUEST]:Object.fromEntries(Object.entries(leads.sums[v].aifs).map(([lead,values])=>[lead,guestCell(values,0.95)]))};
});
Object.keys(leads.contingency).forEach(key=>{guestLeads.contingency[key]={...leads.contingency[key],[GUEST]:leads.contingency[key].aifs};});
return {format:1,sample:true,guests:{[GUEST]:{from:days[days.length-20].date,leads:guestLeads}},updated_at:new Date(nowMs).toISOString(),models,upper_models:upperModels,
variables:null,thresholds:[0.1,1,5,10],rules:{lapse_rate_k_per_m:0.0065,max_dz_m:600,day_leads:[6,168],cycles:['00','12'],common_sample:true,max_leads:SAMPLE_MAX_LEAD},
days,leads:{days:30,...leads}};
}

const api={GUEST,GUEST_DEFAULT_DAYS,isUpper,withGuest,guestRankedDays,guestUpperStart,MODEL_ORDER,MODEL_INFO,METRICS,VARIABLES,STAT_NAMES,orderModels,variableOf,addCells,stat,categorical,higherIsBetter,
tableKey,dayValues,isRanked,rankValues,rankHistory,winCounts,currentStreak,periodTable,leadCurve,firstRankDate,earlyEnds,filterDays,buildSample};

if(typeof module!=='undefined' && module.exports) module.exports=api;
else global.VerifyCore=api;
})(typeof window!=='undefined'?window:globalThis);
