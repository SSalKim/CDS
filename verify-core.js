/* 수치모델종합검증 페이지 계산 규칙(순수 함수). 브라우저(window.VerifyCore)와 node 테스트(module.exports)에서 함께 쓴다.
   자료: R2 verify/summary.json (생산 저장소 public_charts/verify/job.py write_summary).
   합계 칸 [n, Σe, Σe², Σ|e|] (바람은 제곱과 절댓값이 벡터 오차 |ΔV|, Σe는 풍속 오차), 강수 분할표 [적중, 오경보, 놓침, 정상 무강수]. */
(function(global){
'use strict';

// Fixed order (user 12-19, same as the weekly guidance page): KIM, UKUM, ECMWF, AIFS, GFS, AIGFS, CMC, ICON.
const MODEL_ORDER=['kim','ukmo','ecmwf','aifs','gfs','aigfs','cmc','icon'];
/* 손님 모델(12-22 사용자: WeatherNext 3). 일부 날짜와 지상 요소만 있어 다른 모델의 표본을 줄이지 않게 따로 합산된다.
   화면은 이 모델도 있는 사례만으로 모든 모델을 비교한다(withGuest). 12-26 사용자: 검증 페이지에서는 모두에게 보인다. */
const GUEST='weathernext';
const MODEL_INFO={
ecmwf:{name:'ECMWF',title:'ECMWF IFS',org:'ECMWF',color:'#e11d2e'},
aifs:{name:'AIFS',title:'ECMWF AIFS',org:'ECMWF',color:'#f472b6'},
gfs:{name:'GFS',title:'GFS',org:'NOAA NCEP',color:'#16a34a'},
aigfs:{name:'AIGFS',title:'AIGFS',org:'NOAA NCEP',color:'#84cc16'},
cmc:{name:'CMC',title:'GDPS (GEM)',org:'ECCC MSC',color:'#0891b2'},
ukmo:{name:'UKUM',title:'UM',org:'UK Met Office',color:'#2563eb'},
icon:{name:'ICON',title:'ICON',org:'DWD',color:'#9333ea'},
kim:{name:'KIM',title:'GDAPS (KIM)',org:'KMA',color:'#f97316'},
weathernext:{name:'WN3',title:'WeatherNext3 Mean',org:'Google DeepMind',color:'#92400e'}
};
// 화면에 쓰는 이름(12-26 사용자: 숫자와 단위를 붙이고, 벡터 오차는 그냥 바람). 생산 쪽 scores.VARIABLES의 이름보다 먼저 쓴다.
const VARIABLES={
all_surface:{name:'종합오차',unit:'',group:'surface',parts:['t2m','td2m','wind10','mslp','precip6']},
t2m:{name:'2m 기온',unit:'°C',group:'surface'},
t2m_raw:{name:'2m 기온(보정 전)',unit:'°C',group:'surface'},
td2m:{name:'2m 이슬점',unit:'°C',group:'surface'},
wind10:{name:'10m 바람',unit:'m/s',group:'surface',vector:true},
mslp:{name:'해면기압',unit:'hPa',group:'surface'},
precip6:{name:'6시간 누적강수량',unit:'mm',group:'surface',precip:6},
all_upper:{name:'종합오차',unit:'',group:'upper',parts:['z500','q700','t850','wind850','wind_top']},
z500:{name:'500hPa 고도',unit:'gpm',group:'upper'},
q700:{name:'700hPa 비습',unit:'g/kg',group:'upper'},
t850:{name:'850hPa 기온',unit:'°C',group:'upper'},
wind850:{name:'850hPa 바람',unit:'m/s',group:'upper',vector:true},
wind_top:{name:'200/300hPa 바람',unit:'m/s',group:'upper',vector:true}
};
const STAT_NAMES={bias:'BIAS',rmse:'RMSE',mae:'MAE',csi:'CSI',ets:'ETS',pod:'POD',far:'FAR',fbi:'강수 치우침'};
// 한 지점의 하루 강수는 관측된 비가 이보다 적으면 순위를 매기지 않는다(대부분의 날은 비가 없어 ETS가 뜻이 없다).
const STATION_MIN_EVENTS=3;
// 고도 추이에서 고르는 리드타임(scores.TREND_LEADS)
const TREND_LEADS=[72,120,168];

/* 정규 고층관측(TEMP) 지점: 한 지점 점수는 verify/sonde/{지점}.json (생산 저장소 sonde_check.STATIONS) */
const SONDES=[['47102','백령도'],['47104','북강릉'],['47135','추풍령'],['47138','포항'],['47155','창원'],['47169','흑산도'],['47186','태풍센터'],['47230','덕적북리'],['47269','안마도']]
.map(([id,name])=>({id,name}));

/* 한 지점의 지상 파일과 고층 파일을 날짜끼리 맞춰 하나로 합친다. 없는 파일은 null, 둘 다 없으면 null. */
function joinStation(surface,sonde){
if(!surface || !sonde) return surface||sonde||null;
const union=(a,b)=>[...new Set([...(a||[]),...(b||[])])];
const both=(a,b,names)=>Object.fromEntries(names.map(name=>[name,{...(a||{})[name],...(b||{})[name]}]));
const byGuest=(a,b,join)=>Object.fromEntries(union(Object.keys(a||{}),Object.keys(b||{})).map(guest=>[guest,join((a||{})[guest]||{},(b||{})[guest]||{})]));
const scores=(a,b)=>({...both(a,b,['sums','contingency']),ranked:union(a.ranked,b.ranked)});
const days=new Map(surface.days.map(day=>[day.date,day]));
sonde.days.forEach(day=>{
const own=days.get(day.date);
days.set(day.date,own?{...own,...scores(own,day),missing:union(own.missing,day.missing),guests:byGuest(own.guests,day.guests,scores)}:day);
});
const curves=(a,b)=>({...a,...both(a,b,['sums','contingency'])});
return {...surface,days:[...days.values()].sort((a,b)=>a.date<b.date?-1:1),leads:curves(surface.leads,sonde.leads),
guests:byGuest(surface.guests,sonde.guests,(a,b)=>({leads:curves(a.leads,b.leads)}))};
}

/* 전국 요약에 한 지점 파일(verify/station/{지점}.json: days, leads, guests)을 넣은 요약. 모델·규칙·손님 설명은 전국 것을 쓴다. */
function withStation(summary,file){
const own=file.guests||{};
const guests=summary.guests && Object.fromEntries(Object.entries(summary.guests).map(([guest,info])=>
[guest,{...info,leads:(own[guest]||{}).leads||{sums:{},contingency:{}}}]));
return {...summary,station:file.station,updated_at:file.updated_at||summary.updated_at,days:file.days||[],leads:file.leads||{},...(guests?{guests}:{})};
}

// 자리가 좁은 곳(순위 그래프, 표 머리)에 쓰는 이름.
/* 요소에 맞는 표기 {short,title,org}. WeatherNext 3은 2m 기온과 이슬점만 관측소용(Station Head) 예보이고 나머지는 격자 평균이다. */
const STATION_HEAD=['t2m','t2m_raw','td2m'];
function modelLabel(model,name){
const info=MODEL_INFO[model]||{name:model};
const label={short:info.short||info.name,title:info.title||info.name,org:info.org||''};
return model===GUEST && STATION_HEAD.includes(name)?{...label,title:'WeatherNext3 Station Head'}:label;
}

function orderModels(list){
const place=model=>model===GUEST?90:MODEL_ORDER.indexOf(model)+1||99;
return [...list].sort((a,b)=>place(a)-place(b));
}

function variableOf(name,corrected){
return name==='t2m' && !corrected?'t2m_raw':name;
}

/* 종합 지표(12-26 사용자, 지상과 고층 따로): 요소마다 모델의 오차(RMSE 또는 MAE)를 모든 모델의 기하평균으로 나누고, 그 비율을 요소끼리
   다시 기하평균한 값. 1이 모델 평균이고 RMSE처럼 낮을수록 좋다(0.87이면 오차가 평균보다 13% 작음). 기하평균이라 어느 모델을 기준으로 삼아도 순서가 같다.
   30일 자료에서 요소를 하나씩 빼거나 기간을 나눠도 큰 순서는 그대로였고, 차이가 0.03 안쪽인 이웃은 자주 바뀌었다. */
function partsOf(name){
return (VARIABLES[name]||{}).parts||null;
}

function elementsOf(name,corrected){
return (partsOf(name)||[name]).map(part=>variableOf(part,corrected));
}

/* {요소:{모델:오차}} → {values:{모델:비율}, parts:{모델:{요소:비율}}}, 비율=오차÷모델 평균(1이 평균, 낮을수록 좋음: 12-26 사용자). 모든 요소가 있는 모델만 쓰고, 오차가 0인 요소(비가 없던 지점의 강수)는 뺀다. */
function composite(errors){
const names=Object.keys(errors);
const models=names.length?Object.keys(errors[names[0]]).filter(model=>names.every(name=>Number.isFinite(errors[name][model]))):[];
const used=names.filter(name=>models.every(model=>errors[name][model]>0));
const out={values:{},parts:{}};
if(models.length<2 || !used.length) return out;
const mean=list=>list.reduce((sum,value)=>sum+value,0)/list.length;
const logs=Object.fromEntries(used.map(name=>{
const own=models.map(model=>Math.log(errors[name][model])),base=mean(own);
return [name,Object.fromEntries(models.map((model,k)=>[model,own[k]-base]))];
}));
models.forEach(model=>{
out.values[model]=Math.exp(mean(used.map(name=>logs[name][model])));
out.parts[model]=Object.fromEntries(used.map(name=>[name,Math.exp(logs[name][model])]));
});
return out;
}

/* 여러 날을 합친 종합 지표. 요소가 하나까지 빠진 날도 나머지로 쓴다(isRanked): 요소마다 모든 모델이 같은 사례라 비율은 그대로 견줄 수 있다. minEvents: 관측된 비가 이보다 적으면 강수를 뺀다. */
function compositeOf(days,metric,corrected,minEvents){
const used=days.filter(day=>isRanked(day,metric,corrected)),errors={};
elementsOf(metric.v,corrected).forEach(v=>{
const cells={};
let rain=null;
used.filter(day=>day.ranked.includes(v)).forEach(day=>{
Object.entries((day.sums||{})[v]||{}).forEach(([model,cell])=>{cells[model]=addCells(cells[model],cell);});
rain=addCells(rain,Object.values((day.contingency||{})[tableKey(v,1)]||{})[0]);
});
if(!Object.keys(cells).length || (VARIABLES[v]||{}).precip && minEvents && !(rain && rain[0]+rain[2]>=minEvents)) return;
errors[v]=Object.fromEntries(Object.entries(cells).map(([model,cell])=>[model,stat(cell,metric.stat)]));
});
return composite(errors);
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
if(name==='csi') return a+b+c>0?a/(a+b+c):null;
if(name==='ets'){
const random=(a+b)*(a+c)/n;
const denominator=a+b+c-random;
return denominator>0?(a-random)/denominator:null;
}
return null;
}

function higherIsBetter(metric){
return ['ets','csi','pod'].includes(metric.stat);
}

function tableKey(v,threshold){
return `${v}_${Number(threshold)}`;
}

// 하루(초기일) 기록에서 지표 값 {모델: 값}. minEvents: 관측된 강수가 이보다 적으면 비운다.
function dayValues(day,metric,corrected,minEvents){
if(partsOf(metric.v)) return compositeOf([day],metric,corrected,minEvents).values;
const v=variableOf(metric.v,corrected);
const out={};
if(metric.threshold){
const tables=(day.contingency||{})[tableKey(v,metric.threshold)]||{};
Object.entries(tables).forEach(([model,table])=>{
const value=table[0]+table[2]<(minEvents||0)?null:categorical(table,metric.stat);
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
const names=elementsOf(metric.v,corrected),found=names.filter(v=>(day.ranked||[]).includes(v)).length;
return found>=Math.max(1,names.length-1);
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

function rankHistory(days,metric,corrected,minEvents){
const higher=higherIsBetter(metric);
return days.filter(day=>isRanked(day,metric,corrected)).map(day=>{
const values=dayValues(day,metric,corrected,minEvents);
return {date:day.date,values,ranks:rankValues(values,higher)};
}).filter(item=>!minEvents || Object.keys(item.values).length);
}

function winCounts(history){
const wins={};
history.forEach(item=>Object.entries(item.ranks).forEach(([model,rank])=>{
if(rank===1) wins[model]=(wins[model]||0)+1;
}));
return wins;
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

/* 기간 전체 점수 순위 [{model,value,rank}]: 좋은 순, 점수가 아직 없는 모델은 rank 없이 끝에. */
function standing(days,metric,corrected,models,minEvents){
if(partsOf(metric.v)) return placed(compositeOf(days,metric,corrected,minEvents).values,metric,models);
const entry=periodTable(days,[metric.v],corrected)[metric.v];
const cells=metric.threshold?entry.tables[tableKey(entry.variable,metric.threshold)]||{}:entry.sums;
const values={};
models.forEach(model=>{
const value=metric.threshold?categorical(cells[model],metric.stat):stat(cells[model],metric.stat);
if(value!==null) values[model]=value;
});
return placed(values,metric,models);
}

function placed(values,metric,models){
const ranks=rankValues(values,higherIsBetter(metric));
return orderModels(models).map(model=>({model,value:values[model]??null,rank:ranks[model]||0})).sort((a,b)=>(a.rank||99)-(b.rank||99));
}

/* 한 요소의 리드별 합계 {모델:{리드:칸}}. 사례가 가장 많은 리드의 1/3이 안 되는 리드는 뺀다: 며칠치 사례뿐인 점이 30일치 점과
   한 선으로 이어지면 그날의 날씨가 모델의 실력처럼 튄다(12-26: 소급은 7일까지라 7.5일부터 8사례, 앞은 400~500사례). */
const LEAD_SHARE=1/3;
const cases=(cell,rain)=>rain?cell.reduce((sum,value)=>sum+value,0):cell[0];
function leadCells(leadSums,v,threshold,rain){
const source=(rain?(leadSums.contingency||{})[tableKey(v,threshold)]:(leadSums.sums||{})[v])||{};
const most={};
Object.values(source).forEach(leads=>Object.entries(leads).forEach(([lead,cell])=>{most[lead]=Math.max(most[lead]||0,cases(cell,rain));}));
const least=Math.max(0,...Object.values(most))*LEAD_SHARE;
return Object.fromEntries(Object.entries(source).map(([model,leads])=>[model,pick(leads,lead=>most[lead]>=least)]));
}

function leadCurve(leadSums,v,statName,threshold){
// leadSums: summary.leads.sums 또는 .contingency
const out={};
const rain=['ets','csi','pod','far','fbi'].includes(statName);
Object.entries(leadCells(leadSums,v,threshold,rain)).forEach(([model,leads])=>{
out[model]=Object.keys(leads).map(Number).sort((a,b)=>a-b).map(lead=>{
const cell=leads[String(lead)];
const value=rain?categorical(cell,statName):stat(cell,statName);
return {lead,value,n:cell[0]};
}).filter(point=>point.value!==null);
});
return out;
}

/* 종합 지표의 리드 곡선. 모든 모델에 모든 요소가 있는 리드만 그리고, 강수는 어느 리드에서나 쓸 수 있을 때만 넣는다: 리드마다 견주는
   모델이나 요소가 다르면 평균이 달라져 선이 꺾인다. */
function compositeCurve(leads,metric,corrected,minEvents){
const cells=Object.fromEntries(elementsOf(metric.v,corrected).map(v=>[v,leadCells(leads,v,null,false)]));
const names=Object.keys(cells);
const models=Object.keys(cells[names[0]]).filter(model=>names.every(v=>Object.keys(cells[v][model]||{}).length));
if(models.length<2) return {};
const shown=Object.keys(cells[names[0]][models[0]]).filter(lead=>names.every(v=>models.every(model=>cells[v][model][lead]))).sort((a,b)=>a-b);
const rained=(v,lead)=>{
const table=Object.values((leads.contingency||{})[tableKey(v,1)]||{})[0];
return Boolean(table && table[lead] && table[lead][0]+table[lead][2]>=minEvents);
};
const used=names.filter(v=>shown.every(lead=>models.every(model=>cells[v][model][lead][2]>0) && (!(VARIABLES[v]||{}).precip || !minEvents || rained(v,lead))));
const out=Object.fromEntries(models.map(model=>[model,[]]));
shown.forEach(lead=>{
const {values}=composite(Object.fromEntries(used.map(v=>[v,Object.fromEntries(models.map(model=>[model,stat(cells[v][model][lead],metric.stat)]))])));
models.forEach(model=>{if(model in values) out[model].push({lead:Number(lead),value:values[model],n:Math.min(...used.map(v=>cells[v][model][lead][0]))});});
});
return out;
}

/* 리드타임을 하루(24시간)씩 합친 치우침 {모델: [{day,value,n}]}: BIAS, 강수는 1mm 이상 예보 횟수÷관측 횟수(FBI).
   리드가 덜 찬 날(ICON 8일째, 아직 검증 중인 날)은 하루 평균이 아니므로 뺀다. */
function dayBias(leadSums,v,threshold){
const rain=Boolean((VARIABLES[v]||{}).precip);
const source=leadCells(leadSums,v,threshold,rain);
const days={};
Object.entries(source).forEach(([model,leads])=>{
days[model]={};
Object.entries(leads).forEach(([lead,cell])=>{
const day=Math.ceil(Number(lead)/24);
const found=days[model][day]=days[model][day]||{leads:0,cell:null};
found.leads++;
found.cell=addCells(found.cell,cell);
});
});
const full=Math.max(0,...Object.values(days).flatMap(list=>Object.values(list).map(found=>found.leads)));
return Object.fromEntries(Object.entries(days).map(([model,list])=>[model,Object.keys(list).map(Number).sort((a,b)=>a-b)
.filter(day=>list[day].leads===full).map(day=>{
const cell=list[day].cell;
const few=rain && cell[0]+cell[2]<STATION_MIN_EVENTS;
return {day,value:few?null:rain?categorical(cell,'fbi'):stat(cell,'bias'),n:rain?cell[0]+cell[2]:cell[0]};
}).filter(point=>point.value!==null)]));
}

/* 월별 500hPa 고도 RMSE {months:['202612',…], models:{모델:[{month,value,n}]}}. months: summary.months */
function monthTrend(months,lead){
const list=Object.keys(months||{}).filter(month=>Object.values(months[month]).some(leads=>leads[String(lead)])).sort();
const models={};
list.forEach(month=>Object.entries(months[month]).forEach(([model,leads])=>{
const cell=leads[String(lead)],value=stat(cell,'rmse');
if(value!==null) (models[model]=models[model]||[]).push({month,value,n:cell[0]});
}));
return {months:list,models};
}

/* 첫 순위가 나올 날(KST): 모든 모델이 들어온 첫 초기일의 00 UTC 사이클이 rankDays일 뒤까지 검증되는 날.
   이미 순위가 있거나(name을 주면 그 변수의 순위) 그런 날이 없으면 null. */
function firstRankDate(days,rankDays,name){
if((days||[]).some(day=>name?isRanked(day,{v:name},true):(day.ranked||[]).length)) return null;
const first=[...(days||[])].sort((a,b)=>a.date<b.date?-1:1).find(day=>!(day.missing||[]).length);
if(!first) return null;
return new Date(Date.UTC(+first.date.slice(0,4),+first.date.slice(4,6)-1,+first.date.slice(6,8)+rankDays)).toISOString().slice(0,10).replace(/-/g,'');
}

function isUpper(name){
return (VARIABLES[name]||{}).group==='upper';
}

const pick=(values,keep)=>Object.fromEntries(Object.entries(values||{}).filter(([key])=>keep(key)));

/* 손님을 넣은 요약: 손님도 있는 사례만 합친 값이고, 손님이 없는 날은 순위가 없다. 고층은 12-23 자료부터 받으므로(지난 자료는 요금이 들어
   받지 않음) 순위와 누적 점수는 요소마다 손님이 집계 기간(count일)을 채우기 전까지 손님 없는 원래 값을 쓴다(guestJoins). 리드 곡선은 리드마다 손님
   사례가 원래 사례의 80% 이상이면 손님이 있는 사례로, 그 전에는 손님 없이 원래 사례로 그린다(한 리드 안에서는 모든 모델이 같은 사례다). */
const GUEST_SHARE=0.8;
function withGuest(summary,guest,count){
const own=(summary.guests||{})[guest];
if(!own) return summary;
const leads=summary.leads||{},ownLeads=own.leads||{};
const joins={},shared=name=>name in joins?joins[name]:joins[name]=guestJoins(summary,guest,name,count);
const mixed=(base,found)=>({...pick(base,name=>!shared(name)),...pick(found,shared)});
const byLead=(base,found,rain)=>{
const out={...base};
Object.entries(found||{}).forEach(([name,models])=>{
const most=lead=>Math.max(0,...Object.values((base||{})[name]||{}).map(own=>own[lead]?cases(own[lead],rain):0));
const has=pick(models[guest],lead=>cases(models[guest][lead],rain)>=most(lead)*GUEST_SHARE);
if(!Object.keys(has).length) return;
out[name]=Object.fromEntries([...new Set([...Object.keys(out[name]||{}),...Object.keys(models)])].map(model=>[model,
{...pick((out[name]||{})[model],lead=>!(lead in has)),...pick(models[model],lead=>lead in has)}]));
});
return out;
};
return {...summary,models:[...(summary.models||MODEL_ORDER),guest],
days:(summary.days||[]).map(day=>{
const found=(day.guests||{})[guest];
return {...day,missing:found?day.missing:[...(day.missing||[]),guest],
ranked:[...(day.ranked||[]).filter(name=>!shared(name)),...((found||{}).ranked||[]).filter(shared)],
sums:mixed(day.sums,(found||{}).sums),contingency:shared('precip6')?(found||{}).contingency||{}:day.contingency};
}),
months:{...summary.months,...Object.fromEntries(Object.entries(own.months||{}).filter(([,models])=>((models[guest]||{})[TREND_LEADS[TREND_LEADS.length-1]])))},
leads:{...leads,sums:byLead(leads.sums,ownLeads.sums),contingency:byLead(leads.contingency,ownLeads.contingency,true)}};
}

function guestRankedDays(summary,guest,name){
return (summary.days||[]).filter(day=>elementsOf(name||'t2m',true).every(v=>(((day.guests||{})[guest]||{}).ranked||[]).includes(v))).length;
}

/* 손님을 순위에 넣을지. 고층은 과거 30일을 다른 모델만으로 채워 두었으므로(12-26 사용자), 손님이 하루 나왔다고 그날들을 버리지 않게
   집계 기간의 첫 순위일부터 손님도 순위가 있을 때 넣는다. count가 없으면 하루만 있어도 넣는다. */
function guestJoins(summary,guest,name,count){
if(!guestRankedDays(summary,guest,name)) return false;
if(!isUpper(name) || !count) return true;
const first=days=>days.map(day=>day.date).sort()[0];
const own=(summary.days||[]).filter(day=>(((day.guests||{})[guest]||{}).ranked||[]).includes(name));
const period=rankedPeriod(summary.days,count).filter(day=>(day.ranked||[]).includes(name));
return period.length>0 && first(own)<=first(period);
}

/* 고층 리드 곡선이 손님 때문에 짧은 기간만 담고 있으면 손님의 첫 초기일, 아니면 null (손님이 count일을 채우면 null) */
function guestUpperStart(summary,guest,name,count){
if(partsOf(name)) return partsOf(name).map(part=>guestUpperStart(summary,guest,part,count)).filter(Boolean).sort().pop()||null;
if(!isUpper(name) || guestJoins(summary,guest,name,count)) return null;
return (summary.days||[]).filter(day=>guest in ((((day.guests||{})[guest]||{}).sums||{})[name]||{})).map(day=>day.date).sort()[0]||null;
}

/* 리드 곡선에서 다른 모델보다 먼저 끝나는 모델과 그 마지막 리드 [{model,lead}] (이른 순) */
function earlyEnds(maxLeads){
const entries=Object.entries(maxLeads||{});
const last=Math.max(0,...entries.map(([,lead])=>lead));
return entries.filter(([,lead])=>lead<last).map(([model,lead])=>({model,lead})).sort((a,b)=>a.lead-b.lead);
}

/* 줄 끝에 쓰는 모델 이름의 높이. ends=[{model,y}](위에서 아래로), 같은 높이(동점)면 점을 가운데 두고 gap씩 띄우고, 위로는 top과
   앞 이름을 넘지 않게 내린다. {model:y} */
function spreadNames(ends,gap,top){
const out={};
let before=-Infinity;
[...new Set(ends.map(end=>end.y))].sort((a,b)=>a-b).forEach(y=>{
const tied=ends.filter(end=>end.y===y);
const start=Math.max(y-(tied.length-1)*gap/2,tied.length>1?top:-Infinity,before+gap);
tied.forEach((end,k)=>{ out[end.model]=before=start+k*gap; });
});
return out;
}

/* 집계 기간: 순위가 나온 가장 최근 날에서 거꾸로 count일. 최근 7~8일은 아직 순위가 없으므로 세지 않는다(12-26 사용자: 30일이면 점도 30개). */
function rankedPeriod(days,count){
const last=(days||[]).filter(day=>(day.ranked||[]).length).map(day=>day.date).sort().pop();
return filterDays(days,count,last);
}

/* 하루씩 볼 때 고를 수 있는 초기일 [{date,span}] (이른 순). span은 그날을 볼 때 함께 그리는 기간(30일, 그 앞은 90일)이고,
   손님을 순위에 넣을지도 그 기간으로 정한다. 그래서 하루 순위가 날짜별 순위 그래프의 점과 늘 같다. */
function dayChoices(summary,guest){
const dates=span=>rankedPeriod(withGuest(summary,guest,span).days,span).filter(day=>(day.ranked||[]).length).map(day=>day.date);
const near=dates(30);
return [...dates(90).filter(date=>!near.length || date<near[0]).map(date=>({date,span:90})),...near.map(date=>({date,span:30}))];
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
const base={t2m:1.6,t2m_raw:2.1,td2m:2.0,mslp:1.4,wind10:2.4,precip6:1.2,t850:1.1,z500:14,q700:0.7,wind850:3.2,wind_top:5.5};
const bias={t2m:-0.3,t2m_raw:-0.8,td2m:0.4,mslp:0.1,wind10:0.6,precip6:0.1,t850:0.1,z500:2,q700:-0.05,wind850:-0.3,wind_top:-0.8};
const upper=new Set(['t850','z500','q700','wind850','wind_top']);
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
const n=upper.has(v)?160:1900;
day.sums[v][model]=cell(base[v]*skill[model]*noise,(bias[v]||0)*(0.5+random()),n);
});
day.ranked.push(v);
if(v==='precip6'){
[0.1,1,5,10].forEach(threshold=>{
const key=tableKey(v,threshold);
day.contingency[key]={};
models.forEach(model=>{
const events=Math.round(120/threshold**0.6*(0.5+random()));
const hits=Math.round(events*(0.75-0.3*(skill[model]-0.8))*(0.8+0.3*random()));
const falseAlarms=Math.round(events*(0.35+0.2*random()));
day.contingency[key][model]=[hits,falseAlarms,events-hits,1900-events-falseAlarms];
});
});
}
});
days.push(day);
}
const leads={sums:{},contingency:{}};
Object.keys(base).forEach(v=>{
const list=upper.has(v)?upperModels:models;
const step=upper.has(v)?12:6;
leads.sums[v]={};
list.forEach(model=>{
leads.sums[v][model]={};
for(let lead=step;lead<=SAMPLE_MAX_LEAD[model];lead+=step){
const growth=0.55+0.45*Math.pow(lead/24,0.9)*0.35;
leads.sums[v][model][String(lead)]=cell(base[v]*skill[model]*growth,(bias[v]||0),upper.has(v)?320:3800);
}
});
});
[0.1,1,5,10].forEach(threshold=>{
const key=tableKey('precip6',threshold);
leads.contingency[key]={};
models.forEach(model=>{
leads.contingency[key][model]={};
for(let lead=6;lead<=SAMPLE_MAX_LEAD[model];lead+=6){
const events=Math.round(900/threshold**0.6);
const quality=Math.max(0.15,0.8-lead/400-(skill[model]-0.8)*0.4);
const hits=Math.round(events*quality);
leads.contingency[key][model][String(lead)]=[hits,Math.round(events*(1-quality)*0.8),events-hits,20000];
}
});
});
const months={};
for(let back=17;back>=0;back--){
const d=new Date(Date.UTC(today.getUTCFullYear(),today.getUTCMonth()-back,1));
const season=1+0.25*Math.cos(d.getUTCMonth()/6*Math.PI);
months[d.toISOString().slice(0,7).replace('-','')]=Object.fromEntries(upperModels.map(model=>[model,Object.fromEntries(TREND_LEADS.map(lead=>
[String(lead),cell(base.z500*skill[model]*lead/60*season*(0.95+0.1*random()),bias.z500,900)]))]));
}
// 손님의 값은 AIFS의 점수를 조금 바꾼 것이다.
const guestCell=(values,factor)=>{const [n,b,r,m]=values;return [n,b*factor,r*factor*factor,m*factor];};
const addGuest=(byKey,keep,table)=>Object.fromEntries(Object.entries(pick(byKey,keep)).map(([key,byModel])=>[key,{...byModel,
[GUEST]:table?byModel.aifs:guestCell(byModel.aifs,0.9+0.2*random())}]));
const keep=()=>true;
days.forEach(day=>{
day.guests={[GUEST]:{sums:addGuest(day.sums,keep),contingency:addGuest(day.contingency,keep,true),ranked:day.ranked.filter(keep)}};
});
const guestLeads={sums:{},contingency:{}};
Object.keys(leads.sums).forEach(v=>{
guestLeads.sums[v]={...leads.sums[v],[GUEST]:Object.fromEntries(Object.entries(leads.sums[v].aifs).map(([lead,values])=>[lead,guestCell(values,0.95)]))};
});
Object.keys(leads.contingency).forEach(key=>{guestLeads.contingency[key]={...leads.contingency[key],[GUEST]:leads.contingency[key].aifs};});
const guestMonths=Object.fromEntries(Object.entries(months).map(([month,byModel])=>[month,{...byModel,
[GUEST]:Object.fromEntries(Object.entries(byModel.aifs).map(([lead,values])=>[lead,guestCell(values,0.97)]))}]));
return {format:1,sample:true,guests:{[GUEST]:{from:days[0].date,leads:guestLeads,months:guestMonths}},updated_at:new Date(nowMs).toISOString(),models,upper_models:upperModels,
variables:null,thresholds:[0.1,1,5,10],rules:{lapse_rate_k_per_m:0.0065,max_dz_m:600,day_leads:[6,168],cycles:['00','12'],common_sample:true,max_leads:SAMPLE_MAX_LEAD},
days,months,leads:{days:30,...leads}};
}

/* 샘플의 한 지점(지상 또는 고층): 전국 샘플을 지점 하나 크기로 줄이고, 지점마다 모델 순위가 다르게 오차를 바꾼다. */
function buildStationSample(summary,station,upper=false){
const factors={};
const random=seeded(Number(station)||1);
[...MODEL_ORDER,GUEST].forEach(model=>{factors[model]=0.75+0.5*random();});
const share=upper?9:34;
const own=byKey=>pick(byKey,key=>isUpper(key)===upper);
const cells=(node,change)=>Array.isArray(node)?change(node):Object.fromEntries(Object.entries(node||{}).map(([key,value])=>[key,cells(value,change)]));
const sums=byVar=>Object.fromEntries(Object.entries(own(byVar)).map(([v,byModel])=>[v,Object.fromEntries(Object.entries(byModel).map(([model,node])=>
[model,cells(node,([n,b,r,m])=>{const f=factors[model]*(0.8+0.4*random());return [Math.ceil(n/share),b*f/share,r*f*f/share,m*f/share];})]))]));
const tables=byKey=>cells(upper?{}:byKey,table=>table.map(value=>Math.round(value/20)));
const part=found=>({...found,sums:sums(found.sums),contingency:tables(found.contingency)});
return {format:1,station,updated_at:summary.updated_at,leads:part(summary.leads),
days:summary.days.map(day=>({date:day.date,missing:day.missing,...part({sums:day.sums,contingency:day.contingency}),ranked:day.ranked.filter(v=>isUpper(v)===upper),
...(day.guests?{guests:{[GUEST]:{...part(day.guests[GUEST]),ranked:day.guests[GUEST].ranked.filter(v=>isUpper(v)===upper)}}}:{})})),
guests:summary.guests?{[GUEST]:{leads:part(summary.guests[GUEST].leads)}}:{}};
}

const api={partsOf,composite,compositeOf,compositeCurve,SONDES,joinStation,standing,TREND_LEADS,dayBias,monthTrend,GUEST,STATION_MIN_EVENTS,withStation,buildStationSample,isUpper,withGuest,guestJoins,guestRankedDays,guestUpperStart,MODEL_ORDER,MODEL_INFO,VARIABLES,STAT_NAMES,modelLabel,orderModels,variableOf,addCells,stat,categorical,higherIsBetter,
tableKey,dayValues,isRanked,rankValues,rankHistory,winCounts,periodTable,leadCurve,firstRankDate,earlyEnds,filterDays,rankedPeriod,dayChoices,spreadNames,buildSample};

if(typeof module!=='undefined' && module.exports) module.exports=api;
else global.VerifyCore=api;
})(typeof window!=='undefined'?window:globalThis);
