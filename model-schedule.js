(function(global){
'use strict';

// UTC 기준 예상 공개 시간대의 기본값. 처음에는 2026-11-20..23 기록이었고, 12-23에 생산 쪽의
// 12-21..22 실측(status/schedule.json)으로 다시 맞췄다. 실측이 이상한 06Z KIM은 예전 값을 둔다.
// 시작·끝은 5분 단위로 올려 예상이 이르기보다 늦게 틀리도록 한다.
// 생산 쪽이 최근 2일 실측(R2의 status/schedule.json: 시작·끝 모두 중앙값, 5분 단위 올림)을
// 올리면 그 값이 이 기본값을 대신한다(12-21).
// 각 런은 실제 자료로 확인한다: R2 런은 뷰어가 가진 스냅숏(과 HEAD 요청으로 얻은
// 업로드 시각)으로, KMA 런은 첫 리드나 마지막 리드 이미지를 불러와서 확인한다.
const KMA_BASE='https://dmdw.kma.go.kr/map/data/CHT';
const SCHEDULE=[
{model:'KIM_GDAPS',status:'kim_gdps',kma:['KIMG','kim_gdps_erly_asia_gph500_ft06_pa4_s{fh}_{run}.png'],runs:[
[0,'000~288','kma','03:20','05:55'],[6,'000~084','kma','09:20','10:05'],
[12,'000~288','kma','15:20','17:55'],[18,'000~084','kma','21:20','22:00']]},
// UKUM 00/12Z: 000-144 h는 KMA 이미지이고, 자체 생산한 156/168 h는 KMA가 144 h를
// 공개한 뒤에만 보인다({after:'kma'}). ECMWF 00/12Z 252-360 h도 KMA 240 h 뒤에만 보인다.
// 이런 런의 예상은 언제나 KMA 런의 끝 뒤에 이어 붙이고, KMA 런이 끝나기 전에는 '대기'로 둔다.
{model:'UKUM',id:'ukmo',status:'ukmo',kma:['GDPS','ukum_erly_asia_gph500_s{fh}_{run}.png'],runs:[
[0,'000~144','kma','06:10','07:15'],[0,'156~168','self','07:15','07:20',{after:'kma'}],
[6,'000~069','self','11:35','12:10'],
[12,'000~144','kma','18:05','19:00'],[12,'156~168','self','19:00','19:05',{after:'kma'}],
[18,'000~069','self','23:35','00:15']]},
{model:'ECMWF',id:'ecmwf',status:'ecmwf',kma:['ECMW','ecmw_lc40_asia_gph500_s{fh}_{run}.gif'],runs:[
[0,'000~240','kma','05:55','07:00'],[0,'252~360','self','07:00','07:40',{after:'kma'}],[6,'000~144','self','12:30','12:55'],
[12,'000~240','kma','18:00','19:00'],[12,'252~360','self','19:00','19:40',{after:'kma'}],[18,'000~144','self','00:30','00:50']]},
{model:'AIFS',id:'aifs',runs:[
[0,'000~360','self','05:35','05:40'],[6,'000~360','self','11:35','11:40'],
[12,'000~360','self','18:05','18:10'],[18,'000~360','self','23:30','23:35']]},
{model:'GFS',id:'gfs',runs:[
[0,'000~360','self','03:35','05:10'],[6,'000~360','self','09:35','11:15'],
[12,'000~360','self','15:35','17:10'],[18,'000~360','self','21:40','23:15']]},
{model:'AIGFS',id:'aigfs',runs:[
[0,'000~360','self','03:40','04:15'],[6,'000~360','self','09:40','10:15'],
[12,'000~360','self','15:45','16:20'],[18,'000~360','self','21:40','22:15']]},
{model:'CMC',id:'cmc',runs:[[0,'000~240','self','03:55','05:30'],[12,'000~240','self','15:55','17:00']]},
{model:'ICON',id:'icon',runs:[
[0,'000~180','self','02:45','03:25'],[6,'000~120','self','08:45','09:20'],
[12,'000~180','self','14:45','15:35'],[18,'000~120','self','20:45','21:15']]},
{model:'KIM_RDAPS',status:'kim_rdps',kma:['KIMR1','kim_rdps_erly_asia_gph500_s{fh}_{run}.png'],runs:[
[0,'000~120','kma','03:55','05:30'],[6,'000~072','kma','09:45','10:50'],
[12,'000~120','kma','15:50','17:20'],[18,'000~072','kma','21:45','22:40']]},
{model:'KIM_LDAPS',status:'kim_ldps',kma:['KIML','kim_ldps_erly_hkor_gph500_s{fh}_{run}.png'],runs:[
[0,'000~048','kma','03:55','04:55'],[6,'000~048','kma','09:45','10:40'],
[12,'000~048','kma','15:50','16:50'],[18,'000~048','kma','21:45','22:35']]},
{model:'KIM_KLAPS',hourly:{leads:'000~012',source:'kma',start:15,end:20}}
];
const MODELS=SCHEDULE.filter(entry=>!entry.hourly).map(entry=>entry.model);
const SOURCE_LABEL={kma:'기상청',self:'자체생산'};
const STATE_LABEL={done:'완료',live:'생산중',next:'예정',late:'지연',wait:'대기'};
const DAY=1440;
const MINUTE=60000;
const HOUR_MS=3600000;
// 예상 종료가 이보다 오래된 런은 끝난 것으로 보고 확인하지 않는다.
// KMA 확인은 차트 이미지 전체(0.2-0.6 MB)를 불러오므로 이 시간을 짧게 둔다.
const LATE_WINDOW=3*60;
const LONG_LATE_WINDOW=6*60;
// 예상 종료가 지난 생산 중인 런은 리드가 계속 들어오는 동안 '생산중'으로 남고,
// 이 시간 동안 새 리드가 없을 때에만 지연으로 본다.
const STALL_MS=10*MINUTE;
const TAB_STORE='cds.schedule.tab';
// 24시간 타임라인은 02:00 UTC(11:00 KST)에서 시작해 하루가 00Z, 06Z, 12Z, 18Z 순으로 읽힌다.
const AXIS_START_UTC=2*60;
const PRODUCT={category:'asia',id:'gph500'};

const minutes=text=>{const [h,m]=text.split(':').map(Number);return h*60+m;};
const pad=value=>String(value).padStart(2,'0');
const clock=value=>{const m=((value%DAY)+DAY)%DAY;return pad(Math.floor(m/60))+':'+pad(m%60);};
const offsetFor=mode=>mode==='UTC'?0:540;
const axisMinute=(value,offset)=>((value-AXIS_START_UTC-offset)%DAY+DAY)%DAY;
const leadRange=leads=>leads.split('~').map(Number);
const dayMinute=ms=>Math.floor((ms%86400000)/MINUTE);
const nowMs=()=>global.CDSPublicCharts?.clockNow?.()??Date.now();

// 생산 쪽이 기록한 최근 2일 실측 시간대: {'ecmwf|00|252~360|self':{start:'08:05',end:'08:20',samples:4}}.
// 표본이 MEASURED_MIN_SAMPLES 이상인 행만 기본값을 바꾼다.
const SCHEDULE_KEY='status/schedule.json';
const SCHEDULE_STALE=2*DAY*MINUTE;
const MEASURED_MIN_SAMPLES=1;
let measured=null;
function measuredWindow(name,cycle,leads,source){
const entry=measured?.[`${name}|${pad(cycle)}|${leads}|${source}`];
if(!entry || !(entry.samples>=MEASURED_MIN_SAMPLES) || !/^\d\d:\d\d$/.test(entry.start||'') || !/^\d\d:\d\d$/.test(entry.end||'')) return null;
return [entry.start,entry.end];
}
function setMeasured(windows){measured=windows&&typeof windows==='object'?windows:null;}
function measuredActive(){return Boolean(measured&&Object.values(measured).some(entry=>entry?.samples>=MEASURED_MIN_SAMPLES));}

function windows(){
const rows=[];
for(const entry of SCHEDULE){
if(entry.hourly){
for(let hour=0;hour<24;hour++) rows.push({model:entry.model,cycle:hour,leads:entry.hourly.leads,source:entry.hourly.source,
start:hour*60+entry.hourly.start,end:hour*60+entry.hourly.end,hourly:true});
continue;
}
for(const [cycle,leads,source,start,end,checks={}] of entry.runs){
const real=measuredWindow(source==='kma'?entry.status:entry.id,cycle,leads,source);
let from=minutes(real?real[0]:start),to=minutes(real?real[1]:end);
if(to<from) to+=DAY;
const kind=source==='self'?'public':'kma';
const row={model:entry.model,id:entry.id,kma:entry.kma,status:source==='kma'?entry.status:undefined,cycle,leads,source,start:from,end:to,measured:Boolean(real),
firstCheck:checks.first||kind,lastCheck:checks.last||kind,after:checks.after==='kma'?entry.status:undefined};
// KMA 런 뒤에만 보이는 런은 그 KMA 런의 예상 끝보다 일찍 시작하지 않는다.
const before=row.after&&rows.find(other=>other.model===row.model&&other.cycle===cycle&&other.source==='kma');
if(before && row.start<before.end){
const shift=before.end-row.start;
row.start+=shift;row.end+=shift;
}
rows.push(row);
}
}
return rows;
}

// 이틀 전부터 하루 뒤까지, 모든 시간대의 모든 발생을 절대 시각으로.
function occurrences(now){
const midnight=Math.floor(now/86400000)*86400000;
const result=[];
for(const row of windows()){
if(row.hourly) continue;
const lag=((row.start-row.cycle*60)%DAY+DAY)%DAY;
for(const day of [-2,-1,0,1]){
const startMs=midnight+(day*DAY+row.start)*MINUTE;
const endMs=midnight+(day*DAY+row.end)*MINUTE;
const cycleMs=Math.round((startMs-lag*MINUTE)/HOUR_MS)*HOUR_MS;
result.push({...row,startMs,endMs,cycleMs,key:`${row.model}|${row.cycle}|${row.leads}|${cycleMs}`});
}
}
return result;
}

// ---------- 실제 자료 ----------
const probeCache=new Map();
function kmaImageLoads(url){
const cached=probeCache.get(url);
if(cached && (cached.ok || Date.now()-cached.at<120000)) return cached.promise;
const promise=new Promise(resolve=>{
const image=new Image();
const timer=setTimeout(()=>resolve(null),10000);
image.onload=()=>{clearTimeout(timer);resolve(image.naturalWidth>0);};
image.onerror=()=>{clearTimeout(timer);resolve(false);};
image.referrerPolicy='no-referrer';
image.src=url;
});
const entry={promise,at:Date.now(),ok:false};
promise.then(ok=>{entry.ok=ok===true;});
probeCache.set(url,entry);
return promise;
}

const timeCache=new Map();
function uploadTime(url){
if(!timeCache.has(url)){
const promise=fetch(url,{method:'HEAD',credentials:'omit'})
.then(response=>{
const value=response.ok?Date.parse(response.headers.get('Last-Modified')||''):NaN;
if(!Number.isFinite(value)) timeCache.delete(url);
return Number.isFinite(value)?value:null;
})
.catch(()=>{timeCache.delete(url);return null;});
timeCache.set(url,promise);
}
return timeCache.get(url);
}

function cycleText(ms){
const d=new Date(ms);
return d.getUTCFullYear()+pad(d.getUTCMonth()+1)+pad(d.getUTCDate())+pad(d.getUTCHours());
}

// 생산 쪽이 올린 KMA 공개 시각(R2의 status/releases.json). 브라우저는 KMA 응답
// 헤더를 읽을 수 없으므로 KMA 런의 실제 시각은 여기서 얻는다. 덕분에 뷰어가 런이 나왔는지
// 보려고 차트 이미지 전체를 불러오지 않아도 된다.
const RELEASE_KEY='status/releases.json';
const RELEASE_STALE=20*MINUTE;
async function loadReleases(now){
const origin=global.CDSPublicCharts?.getR2Base?.();
if(!origin) return null;
try{
const response=await fetch(origin+RELEASE_KEY,{cache:'no-store',credentials:'omit'});
if(!response.ok) return null;
const status=await response.json();
const at=Date.parse(status?.generated_at);
if(status?.schema!==1 || !Number.isFinite(at) || now-at>RELEASE_STALE || typeof status.runs!=='object') return null;
return status.runs;
}catch{return null;}
}

async function loadSchedule(now){
const origin=global.CDSPublicCharts?.getR2Base?.();
if(!origin) return null;
try{
const response=await fetch(origin+SCHEDULE_KEY,{cache:'no-store',credentials:'omit'});
if(!response.ok) return null;
const status=await response.json();
const at=Date.parse(status?.generated_at);
if(status?.schema!==1 || !Number.isFinite(at) || now-at>SCHEDULE_STALE || typeof status.windows!=='object') return null;
return status.windows;
}catch{return null;}
}

function releaseEntry(run,ctx){
if(!ctx.releases || !run.status) return undefined;
return ctx.releases[`${run.status}/${cycleText(run.cycleMs)}`]||null;
}

// true / false, 알 수 없으면 null(새 R2 스냅숏이 없거나 KMA가 응답하지 않을 때).
function leadExists(run,hour,kind,ctx){
if(kind==='public'){
const store=global.CDSPublicCharts;
if(!ctx.publicFresh || !store?.readyHours || !run.id) return Promise.resolve(null);
const hours=store.readyHours({modelId:run.id,product:PRODUCT,runUTC:new Date(run.cycleMs)});
return Promise.resolve(hours.includes(hour));
}
const entry=releaseEntry(run,ctx);
if(entry!==undefined){
if(!entry) return Promise.resolve(false);
return Promise.resolve(Boolean(hour===entry.leads?.[0]?entry.first:entry.last));
}
if(!run.kma) return Promise.resolve(null);
const text=cycleText(run.cycleMs);
const [folder,template]=run.kma;
const name=template.replace('{fh}',String(hour).padStart(3,'0')).replace('{run}',text);
return kmaImageLoads(`${KMA_BASE}/${folder}/${text.slice(0,6)}/${text.slice(6,8)}/${name}`);
}

// 리드가 나온 시각: 자체 생산 런은 R2 업로드 시각, KMA 런은 생산 쪽이 기록한 KMA
// 공개 시각. KMA 런 뒤에만 보이는 차트(UKUM 156/168 h)는 자기 업로드와 KMA 마지막 리드 중
// 더 늦은 쪽부터 센다.
function leadTime(run,hour,ctx){
if(run.source!=='self'){
const entry=releaseEntry(run,ctx);
const value=entry?Date.parse(hour===leadRange(run.leads)[0]?entry.first:entry.last):NaN;
return Promise.resolve(Number.isFinite(value)?value:null);
}
const store=global.CDSPublicCharts;
const origin=store?.getR2Base?.();
if(!ctx.publicFresh || !origin || !store?.resolveUrls) return Promise.resolve(null);
const url=store.resolveUrls({modelId:run.id,product:PRODUCT,runUTC:new Date(run.cycleMs),forecastHour:hour})[0];
// 묶음에 든 그림은 묶음이 올라온 시각을 쓴다. 같은 묶음은 한 번만 묻는다.
const uploaded=url&&url.startsWith(origin)?uploadTime(store.packedImage?.(url)?.url||url):Promise.resolve(null);
if(!run.after) return uploaded;
const gate=Date.parse(ctx.releases?.[`${run.after}/${cycleText(run.cycleMs)}`]?.last||'');
return uploaded.then(value=>value===null?null:Number.isFinite(gate)?Math.max(value,gate):value);
}

// 진행 중인 런이 어디까지 왔는지: 자체 생산 런은 R2에 올라온 가장 먼 리드,
// KMA 런은 생산 쪽이 기록한 KMA의 가장 먼 리드(리드 12시간마다, KIM LDAPS는 6시간마다 확인).
function leadProgress(run,ctx){
const [first,last]=leadRange(run.leads);
if(run.source==='self'){
const store=global.CDSPublicCharts;
if(!ctx.publicFresh || !store?.readyHours || !run.id) return null;
const hours=store.readyHours({modelId:run.id,product:PRODUCT,runUTC:new Date(run.cycleMs)})
.filter(hour=>hour>=first && hour<=last);
return hours.length?Math.max(...hours):null;
}
const entry=releaseEntry(run,ctx);
if(!entry?.first || !Number.isFinite(entry.latest)) return null;
return Math.min(Math.max(entry.latest,first),last);
}

// 가장 먼 리드가 나온 시각: 자체 생산 런은 R2 업로드 시각, KMA 런은 생산 쪽이
// 기록한 그 리드의 KMA Last-Modified.
function progressTime(run,progress,ctx){
if(run.source==='self') return leadTime(run,progress,ctx);
const value=Date.parse(releaseEntry(run,ctx)?.latest_at||'');
return Promise.resolve(Number.isFinite(value)?value:null);
}

async function resolveRun(run,now,ctx,deep){
const duration=run.endMs-run.startMs;
const estimate={...run,showStart:run.startMs,showEnd:run.endMs,realStart:false,realEnd:false};
if(run.cycleMs>now) return {...estimate,state:'next'};
// 오래된 런과 시작까지 먼 런은 확인하지 않는다.
const recent=run.endMs>=now-ctx.window*MINUTE;
if(!recent && !deep) return {...estimate,state:'done'};
if(now<run.startMs-HOUR_MS) return {...estimate,state:'next'};
const [first,last]=leadRange(run.leads);
const finished=await leadExists(run,last,run.lastCheck,ctx);
if(finished===true){
const [start,end]=await Promise.all([leadTime(run,first,ctx),leadTime(run,last,ctx)]);
return {...estimate,state:'done',showStart:start??run.startMs,showEnd:end??run.endMs,realStart:!!start,realEnd:!!end};
}
const started=await leadExists(run,first,run.firstCheck,ctx);
if(started===true){
const start=await leadTime(run,first,ctx);
const showStart=start??run.startMs;
// 늦게 시작하면 종료도 늦추지만, 일찍 시작해도 종료를 예상보다 당기지는 않는다.
let showEnd=Math.max(run.endMs,showStart+duration);
let state=now>showEnd&&recent?'late':now>showEnd?'done':'live';
const progress=leadProgress(run,ctx);
if(state==='late' && Number.isFinite(progress) && progress>first){
const advanced=await progressTime(run,progress,ctx);
if(advanced!==null && now-advanced<STALL_MS){
// 아직 진행 중: 지금까지의 속도로 종료를 추정한다. 리드 시간 기준 속도는 늦게 틀리는데,
// 뒤쪽 리드가 앞쪽보다 간격이 넓기 때문이다.
const pace=(advanced-showStart)/(progress-first);
showEnd=Math.max(now+5*MINUTE,showStart+pace*(last-first));
state='live';
}
}
return {...estimate,state,showStart,showEnd,realStart:!!start,progress};
}
if(finished===false && started===false){
return {...estimate,state:now>run.endMs?(recent?'late':'done'):'next'};
}
// 알 수 없음: 예상만 쓰며, 이 경우 지연이라고 표시하지 않는다.
return {...estimate,state:now<run.startMs?'next':now<run.endMs?'live':'done'};
}

async function resolveStates(now){
const store=global.CDSPublicCharts;
const ctx={publicFresh:false,releases:null,window:LATE_WINDOW};
const [loaded,releases,schedule]=await Promise.all([Promise.resolve(store?.load?.()).catch(()=>null),loadReleases(now),
loadSchedule(now)]);
setMeasured(schedule);
ctx.publicFresh=loaded?.ok===true && store.getSource?.()==='r2';
ctx.releases=releases;
// 생산 쪽 기록이 있으면 KMA 이미지를 불러올 필요가 없으므로 지연을 더 오래 지켜본다.
if(releases) ctx.window=LONG_LATE_WINDOW;
const runs=occurrences(now);
// 스트림마다 가장 최근의 지난 런도 실제 시각을 받는다('최근 완료'에 보이는 값). 단, 읽기 비용이
// 적을 때만: R2 업로드 시각이나 생산 쪽 기록의 KMA 시각.
const older=new Map();
for(const run of runs){
if(run.endMs>=now-ctx.window*MINUTE || run.source!=='self' && !releases) continue;
const stream=`${run.model}|${run.cycle}|${run.leads}`;
if(!older.has(stream) || older.get(stream).cycleMs<run.cycleMs) older.set(stream,run);
}
const deep=new Set([...older.values()].map(run=>run.key));
const states=await Promise.all(runs.map(run=>resolveRun(run,now,ctx,deep.has(run.key))
.catch(()=>({...run,showStart:run.startMs,showEnd:run.endMs,state:run.endMs<now?'done':'next'}))));
return followKma(states,now);
}

// KMA 런 뒤에만 보이는 런(UKUM 156-168 h, ECMWF 252-360 h): KMA 런이 끝나기 전에는 늦을 수 없으므로
// '대기'로 두고, 예상 시각은 KMA 런의 (실제 또는 예상) 끝에 잇는다(12-23: KMA UKUM이 늦자
// 자체생산 줄만 '지연'으로 떠서 정작 늦은 KMA 줄이 가려졌다).
function followKma(states,now){
for(const run of states){
if(!run.after || run.realStart || run.state==='done') continue;
const kma=states.find(other=>other.model===run.model&&other.cycleMs===run.cycleMs&&other.source==='kma');
if(!kma) continue;
const duration=run.endMs-run.startMs;
// 늦어진 KMA 런은 지금보다 일찍 끝날 수 없다.
run.showStart=Math.max(run.showStart,kma.state==='late'?Math.max(kma.showEnd,now):kma.showEnd);
run.showEnd=Math.max(run.showEnd,run.showStart+duration);
if(kma.state!=='done'){
if(run.cycleMs<=now) run.state='wait';
}else if(run.state==='late' && now<=run.showEnd){
run.state=now<run.showStart?'next':'live';
}
}
return states;
}

// ---------- 시간표 보드 선택 ----------
const STATE_ORDER={late:0,live:1,done:2,wait:3,next:4};
function boardRows(states,{model,cycle},now=nowMs()){
const pool=states.filter(run=>cycle===null||run.cycle===cycle);
const latestDone=list=>list.filter(run=>run.state==='done').sort((a,b)=>b.showEnd-a.showEnd)[0];
if(model){
// 스트림이 아니라 사이클 단위로 센다: ECMWF처럼 한 사이클을 KMA(000-240 h)와
// 자체 생산(252-360 h)이 함께 내면, 가장 최근 완료 사이클과 앞으로의 사이클에서 두 행을 모두 보인다.
const mine=pool.filter(run=>run.model===model);
const cycles=new Set(mine.map(run=>run.cycle)).size;
const last=latestDone(mine);
const done=last?mine.filter(run=>run.cycleMs===last.cycleMs&&run.state==='done'):[];
const ahead=[...new Set(mine.filter(run=>run.state!=='done').map(run=>run.cycleMs))]
.sort((a,b)=>a-b).slice(0,Math.max(1,cycles-1));
const byStart=(a,b)=>a.showStart-b.showStart;
return [...done.sort(byStart),...mine.filter(run=>run.state!=='done'&&ahead.includes(run.cycleMs)).sort(byStart)];
}
// 모델마다 한 행: 지연되거나 생산 중인 런, 아니면 가장 최근 완료와 다음 시작 중
// 시간상 더 가까운 쪽. 그다음 상태별로 묶어 순서가 예측 가능하게 한다.
const picked=[];
for(const name of MODELS){
const mine=pool.filter(run=>run.model===name);
const last=latestDone(mine);
const next=mine.filter(run=>run.state==='next'||run.state==='wait').sort((a,b)=>a.showStart-b.showStart)[0];
let pick=mine.filter(run=>run.state==='late').sort((a,b)=>b.showEnd-a.showEnd)[0]
||mine.filter(run=>run.state==='live').sort((a,b)=>a.showStart-b.showStart)[0];
if(!pick && last && next) pick=now-last.showEnd<=Math.max(0,next.showStart-now)?last:next;
pick=pick||next||last;
if(pick) picked.push(pick);
}
const order=(a,b)=>STATE_ORDER[a.state]-STATE_ORDER[b.state]
||(a.state==='done'?b.showEnd-a.showEnd:a.state==='late'?a.showEnd-b.showEnd:a.showStart-b.showStart);
return picked.sort(order);
}

// ---------- 렌더링 ----------
function duration(value){
value=Math.max(0,Math.round(value));
if(value<60) return value+'분';
const h=Math.floor(value/60),m=value%60;
return m?`${h}시간 ${m}분`:`${h}시간`;
}

function element(tag,className,text){
const node=document.createElement(tag);
if(className) node.className=className;
if(text!==undefined) node.textContent=text;
return node;
}

function currentMode(){
try{return typeof timeMode==='string'&&timeMode==='UTC'?'UTC':'KST';}catch{return 'KST';}
}

function remainText(run,now){
if(run.state==='done') return duration((now-run.showEnd)/MINUTE)+' 전 완료';
// 종료는 예상치이므로 남은 시간은 5분 단위로 올린다.
if(run.state==='live') return '약 '+duration(Math.ceil((run.showEnd-now)/MINUTE/5)*5)+' 남음';
if(run.state==='late') return duration((now-run.showEnd)/MINUTE)+' 지연';
if(run.state==='wait') return '기상청 자료 대기';
return run.showStart>now?duration((run.showStart-now)/MINUTE)+' 후':'시작 대기';
}

// 생산 중이거나 지연된 런은 진행 정도를 "+168/360h"처럼, 나머지는 리드 범위를 보여 준다.
function leadsCell(run){
const last=leadRange(run.leads)[1];
if((run.state==='live' || run.state==='late') && Number.isFinite(run.progress)){
const cell=element('td','schedule-board-leads is-progress','+'+String(run.progress).padStart(3,'0')+'/'+String(last).padStart(3,'0')+'h');
cell.title=`+${run.progress}h까지 표출됨 (전체 +${last}h)`;
return cell;
}
return element('td','schedule-board-leads','+'+run.leads+'h');
}

function renderBoard(container,mode,now,states,filters){
container.replaceChildren();
const table=element('table','schedule-board');
const body=element('tbody');
if(!states){
// 자료가 도착해도 창이 커지지 않도록 보드의 열 줄 높이를 미리 확보한다.
const loading=element('div','schedule-board-loading');
loading.setAttribute('role','status');
loading.append(element('span','schedule-spinner'),element('span','','실제 자료를 확인하고 있습니다'));
container.append(loading);
return;
}else{
const rows=boardRows(states,filters);
if(!rows.length){
const tr=element('tr','is-loading');
tr.append(element('td','schedule-board-empty','조건에 맞는 자료가 없습니다.'));
body.append(tr);
}
const offset=offsetFor(mode)*MINUTE;
for(const run of rows){
const tr=element('tr','is-'+run.state);
const status=element('td','schedule-board-state');
status.append(element('span','schedule-state is-'+run.state,STATE_LABEL[run.state]));
const time=element('td','schedule-board-time');
time.append(element('span',run.realStart?'':'is-est',clock(dayMinute(run.showStart+offset))),
document.createTextNode('–'),
element('span',run.realEnd?'':'is-est',clock(dayMinute(run.showEnd+offset))));
const cycle=element('td','schedule-board-cycle');
cycle.append(element('mark','schedule-mark c'+pad(run.cycle),pad(run.cycle)+'Z'));
tr.append(status,time,
element('td','schedule-board-source',SOURCE_LABEL[run.source]),
element('td','schedule-board-model',run.model),
cycle,
leadsCell(run),
element('td','schedule-board-remain',remainText(run,now)));
body.append(tr);
}
}
table.append(body);
container.append(table);
}

// 24시간 막대: 오늘 축(02:00 UTC부터 하루)에 들어오는 각 런을, 이미 시작한 것은 실제 시각으로,
// 아직이면 예상(최근 2일 실측 또는 기본값)으로 그린다(12-23).
function axisStartMs(now){
return Math.floor((now-AXIS_START_UTC*MINUTE)/86400000)*86400000+AXIS_START_UTC*MINUTE;
}

function barPlan(row,now,states){
const origin=axisStartMs(now);
const startMs=origin+axisMinute(row.start,0)*MINUTE;
const length=Math.max(row.end-row.start,5)*MINUTE;
const estimate=row.measured?'measured':'default';
const run=states?.find(item=>item.model===row.model&&item.cycle===row.cycle&&item.leads===row.leads&&item.startMs===startMs);
const plan={row,run,origin,kind:estimate,start:startMs,end:startMs+length,segments:[]};
if(run && run.realStart && run.state!=='next' && run.state!=='wait'){
plan.start=run.showStart;
if(run.state==='done'){
plan.kind='real';plan.end=Math.max(run.showEnd,run.showStart);
plan.segments.push({from:plan.start,to:plan.end,kind:'real'});
}else if(run.state==='late'){
// 늦어지는 런: 지금까지 실제로 그리고, 끝은 알 수 없으므로 더 그리지 않는다.
plan.kind='late';plan.end=now;plan.due=run.showEnd;plan.progress=run.progress;
plan.segments.push({from:plan.start,to:now,kind:'real'});
}else{
// 진행 중: 시작부터 지금까지는 실제, 남은 부분은 예상.
plan.kind='live';plan.end=Math.max(run.showEnd,now);
plan.segments.push({from:plan.start,to:now,kind:'real'},{from:now,to:plan.end,kind:estimate});
}
return plan;
}
if(run && run.state!=='done'){
// 시작하지 않은 오늘 런: 늦게 시작하는 KMA 런 뒤에 잇는 등 조정된 예상 시각.
plan.start=run.showStart;plan.end=Math.max(run.showEnd,run.showStart+5*MINUTE);
if(run.state==='wait') plan.wait=true;
}
plan.segments.push({from:plan.start,to:plan.end,kind:estimate});
return plan;
}

const BAR_KIND={real:'실제',live:'실제',measured:'최근 2일 실측 예상',default:'기본값 예상(실측 기록 없음)'};
function planText(plan,mode){
const {row}=plan;
const offset=offsetFor(mode)*MINUTE;
const at=ms=>clock(dayMinute(ms+offset));
const head=`${row.model} ${pad(row.cycle)}Z · +${row.leads}h · ${SOURCE_LABEL[row.source]}`;
if(plan.kind==='real') return `${head} · 실제 ${at(plan.start)} 시작 → ${at(plan.end)} 완료 (${mode})`;
if(plan.kind==='live') return `${head} · 실제 ${at(plan.start)} 시작 → ${at(plan.end)} 완료 예상 (${mode})`;
if(plan.kind==='late'){
const reached=Number.isFinite(plan.progress)?` · +${String(plan.progress).padStart(3,'0')}h까지 나옴`:'';
return `${head} · 실제 ${at(plan.start)} 시작${reached} · 예상 완료 ${at(plan.due)} 지남 (${mode})`;
}
const wait=plan.wait?' · 기상청 자료 대기':'';
return `${head}${wait} · ${BAR_KIND[plan.kind]} ${at(plan.start)} 시작 → ${at(plan.end)} 완료 (${mode})`;
}

function renderTimeline(container,mode,now,filters,onSelect,states){
container.replaceChildren();
const offset=offsetFor(mode);
const axis=element('div','schedule-axis');
axis.append(element('span'));
const ticks=element('div','schedule-axis-track');
for(let hour=0;hour<24;hour+=3){
const tick=element('span','schedule-axis-tick',pad(hour));
tick.style.left=(axisMinute(hour*60,offset)/DAY*100)+'%';
ticks.append(tick);
}
axis.append(ticks);
container.append(axis);
const all=windows();
for(const entry of SCHEDULE){
const laneDim=filters.model&&filters.model!==entry.model;
const lane=element('div','schedule-lane'+(laneDim?' is-dim':''));
lane.append(element('span','schedule-lane-name',entry.model));
const track=element('div','schedule-lane-track');
for(const row of all.filter(item=>item.model===entry.model)){
const dim=laneDim||(filters.cycle!==null&&(row.hourly||row.cycle!==filters.cycle));
if(row.hourly){
const bar=element('button',`schedule-bar is-${row.source} is-hourly${dim?' is-dim':''}`);
bar.type='button';
bar.style.left=(axisMinute(row.start+offset,offset)/DAY*100)+'%';
bar.style.width=(2/DAY*100)+'%';
const text=`${row.model} ${pad(row.cycle)}Z ${row.leads}h ${SOURCE_LABEL[row.source]} ${clock(row.start+offset)}~${clock(row.end+offset)} ${mode}`;
bar.title=text;bar.setAttribute('aria-label',text);
bar.addEventListener('click',()=>onSelect({row,kind:'hourly'},bar));
track.append(bar);
continue;
}
const plan=barPlan(row,now,states);
const text=`${row.model} ${pad(row.cycle)}Z ${row.leads}h · ${planText(plan,mode)}`;
let tagged=false;
for(const segment of plan.segments){
// 축 위의 분: 실제는 축 안으로 자르고, 예상은 하루를 넘으면 앞으로 감아 그린다.
let from=(segment.from-plan.origin)/MINUTE,to=(segment.to-plan.origin)/MINUTE;
if(segment.kind==='real'){from=Math.max(0,from);to=Math.min(DAY,to);}
else{const shift=Math.floor(from/DAY)*DAY;from-=shift;to-=shift;}
if(to<=from && segment.kind!=='real') to=from+2;
if(to<=from) continue;
const parts=to>DAY?[[from,DAY-from],[0,to-DAY]]:[[from,to-from]];
parts.forEach(([left,width],index)=>{
const bar=element('button',`schedule-bar is-${row.source} c${pad(row.cycle)} is-${segment.kind}${plan.wait?' is-wait':''}${dim?' is-dim':''}`);
bar.type='button';
bar.style.left=(left/DAY*100)+'%';
bar.style.width=(width/DAY*100)+'%';
bar.title=text;bar.setAttribute('aria-label',text);
bar.planInfo=plan;
bar.addEventListener('click',()=>onSelect(plan,bar));
track.append(bar);
if(!tagged && index===0){
tagged=true;
const tag=element('span',`schedule-bar-tag c${pad(row.cycle)}${dim?' is-dim':''}`,pad(row.cycle)+'Z');
tag.style.left=(left/DAY*100)+'%';
track.append(tag);
}
});
}
}
lane.append(track);
container.append(lane);
}
const nowLine=element('div','schedule-now');
const nowMinutes=dayMinute(now);
nowLine.style.setProperty('--now',String(axisMinute(nowMinutes+offset,offset)/DAY));
nowLine.append(element('span','schedule-now-label',clock(nowMinutes+offset)));
container.append(nowLine);
}

// 같은 줄에서 앞 사이클 태그와 겹치는 태그는 숨긴다.
function hideCrowdedTags(root){
for(const track of root.querySelectorAll('.schedule-lane-track')){
let right=-Infinity;
const tags=[...track.querySelectorAll('.schedule-bar-tag')]
.sort((a,b)=>a.offsetLeft-b.offsetLeft);
for(const tag of tags){
tag.hidden=false;
// 오른쪽 끝의 태그는 트랙 안쪽으로 당긴다.
const overflow=tag.offsetLeft+tag.offsetWidth-track.clientWidth;
if(overflow>0) tag.style.left=(track.clientWidth-tag.offsetWidth)+'px';
const left=tag.offsetLeft;
if(left<right+3){tag.hidden=true;continue;}
right=left+tag.offsetWidth;
}
}
// "now" 라벨 아래에 가려지는 축 시각.
const label=root.querySelector('.schedule-now-label')?.getBoundingClientRect();
for(const tick of root.querySelectorAll('.schedule-axis-tick')){
tick.style.visibility='';
const box=tick.getBoundingClientRect();
if(label && box.right>label.left-2 && box.left<label.right+2) tick.style.visibility='hidden';
}
}

function renderTable(container,mode,states){
container.replaceChildren();
const offset=offsetFor(mode);
const current=windows();
const badges=new Map();
for(const run of states||[]){
const stream=run.model+run.cycle+run.leads;
if(run.state==='late') badges.set(stream,'late');
else if(run.state==='live' && badges.get(stream)!=='late') badges.set(stream,'live');
else if(run.state==='wait' && !badges.get(stream)) badges.set(stream,'wait');
}
const table=element('table','schedule-table');
const head=element('thead');
const headRow=element('tr');
for(const text of ['모델','자료시각','예측시간','구분',`표출 (${mode})`]) headRow.append(element('th','',text));
head.append(headRow);
const body=element('tbody');
for(const entry of SCHEDULE){
const runs=entry.hourly
?[{cycle:null,label:'매시',leads:entry.hourly.leads,source:entry.hourly.source,time:`정시+${entry.hourly.start}~${entry.hourly.end}분`}]
:entry.runs.map(([cycle,leads,source])=>{
// 표도 막대와 같은 예상(최근 2일 실측, 없으면 기본값)을 쓴다.
const row=current.find(item=>item.model===entry.model&&item.cycle===cycle&&item.leads===leads&&item.source===source);
return {cycle,label:pad(cycle)+'Z',leads,source,
time:`${clock(row.start+offset)}–${clock(row.end+offset)}${row.measured?'':' (기본값)'}`};
});
runs.forEach((run,index)=>{
const state=run.cycle===null?'':badges.get(entry.model+run.cycle+run.leads)||'';
const tr=element('tr',state?'is-'+state:'');
if(index===0){
const name=element('th','schedule-table-model',entry.model);
name.scope='row';name.rowSpan=runs.length;
tr.append(name);
}
const time=element('td','schedule-table-time',run.time);
const cycle=element('td','schedule-table-cycle');
cycle.append(run.cycle===null?document.createTextNode(run.label):element('mark','schedule-mark c'+pad(run.cycle),run.label));
if(state) time.append(element('span','schedule-state is-'+state,STATE_LABEL[state]));
tr.append(cycle,element('td','schedule-table-leads',run.leads),
element('td','schedule-table-source',SOURCE_LABEL[run.source]),time);
body.append(tr);
});
}
table.append(head,body);
container.append(table);
}

// 가로 넘침 안내: 오른쪽에 내용이 더 있으면 가장자리를 흐리게 하고 ▶를 보여 준다.
function scrollHint(wrap){
const arrow=element('button','schedule-scroll-more','▶');
arrow.type='button';arrow.setAttribute('aria-label','오른쪽 내용 더 보기');arrow.tabIndex=-1;
arrow.onclick=()=>wrap.querySelector('.schedule-scroll')?.scrollBy({left:160,behavior:'smooth'});
wrap.append(arrow);
const update=()=>{
const scroller=wrap.querySelector('.schedule-scroll');
if(!scroller) return;
wrap.classList.toggle('has-more-right',scroller.scrollWidth-scroller.clientWidth-scroller.scrollLeft>4);
};
wrap.addEventListener('scroll',update,{capture:true,passive:true});
return update;
}

function open(){
const dialog=element('dialog','schedule-dialog');
dialog.setAttribute('aria-labelledby','scheduleTitle');
let mode=currentMode();
let tab='timeline';
try{if(localStorage.getItem(TAB_STORE)==='table') tab='table';}catch{}
const filters={model:null,cycle:null};
let states=null;

const header=element('header','schedule-header');
const title=element('h2','schedule-title','모델 표출 시간표');
title.id='scheduleTitle';
const modes=element('div','schedule-mode');
modes.setAttribute('role','group');modes.setAttribute('aria-label','시간 기준');
const modeButtons=['KST','UTC'].map(value=>{
const button=element('button','',value);button.type='button';
button.onclick=()=>{mode=value;render();};
modes.append(button);return button;
});
const close=element('button','schedule-close','×');
close.type='button';close.setAttribute('aria-label','시간표 닫기');close.title='닫기';
close.onclick=()=>dialog.close();
header.append(title,modes,close);

// 필터: 모델 하나, 사이클 하나.
const filterBar=element('div','schedule-filters');
const modelLabel=element('label','schedule-select');
const modelSelect=element('select');
modelSelect.setAttribute('aria-label','모델 필터');
modelSelect.append(new Option('모델 전체',''));
for(const name of MODELS) modelSelect.append(new Option(name,name));
modelSelect.onchange=()=>{filters.model=modelSelect.value||null;render();};
modelLabel.append(modelSelect);
const cycleGroup=element('div','schedule-cycles');
cycleGroup.setAttribute('role','group');cycleGroup.setAttribute('aria-label','시간대 필터');
const cycleButtons=[[null,'전체'],[0,'00Z'],[6,'06Z'],[12,'12Z'],[18,'18Z']].map(([value,text])=>{
const button=element('button',value===null?'':'c'+pad(value),text);button.type='button';
button.onclick=()=>{filters.cycle=value;render();};
cycleGroup.append(button);return {value,button};
});
filterBar.append(modelLabel,cycleGroup);

const boardWrap=element('div','schedule-scroll-wrap');
const board=element('div','schedule-scroll schedule-board-wrap');
boardWrap.append(board);
const updateBoardHint=scrollHint(boardWrap);

const tabs=element('div','schedule-tabs');
tabs.setAttribute('role','tablist');
const tabButtons={};
for(const [value,text] of [['timeline','24시간'],['table','표']]){
const button=element('button','',text);button.type='button';button.setAttribute('role','tab');
button.onclick=()=>{tab=value;try{localStorage.setItem(TAB_STORE,tab);}catch{}render();};
tabButtons[value]=button;tabs.append(button);
}

const timeline=element('div','schedule-timeline');
const detail=element('p','schedule-detail');
detail.setAttribute('aria-live','polite');
const timelinePanel=element('div','schedule-panel');
timelinePanel.append(timeline,detail);
const tableWrap=element('div','schedule-panel schedule-scroll-wrap');
const tablePanel=element('div','schedule-scroll schedule-table-wrap');
tableWrap.append(tablePanel);
const updateTableHint=scrollHint(tableWrap);

const legend=element('footer','schedule-legend');
const sources=element('span','schedule-legend-group');
sources.append(element('i','schedule-key is-kma'),document.createTextNode('기상청'),
element('i','schedule-key is-self'),document.createTextNode('자체생산'));
const kinds=element('span','schedule-legend-group');
kinds.append(element('i','schedule-key is-kma is-real'),document.createTextNode('실제'),
element('i','schedule-key is-kma is-measured'),document.createTextNode('예상'),
element('i','schedule-key is-kma is-default'),document.createTextNode('기본값'));
const cycles=element('span','schedule-legend-group');
for(const cycle of [0,6,12,18]) cycles.append(element('mark','schedule-mark c'+pad(cycle),pad(cycle)+'Z'));
const legendNote=element('span','schedule-legend-note','');
legend.append(sources,kinds,cycles,legendNote);

dialog.append(header,filterBar,boardWrap,tabs,timelinePanel,tableWrap,legend);

let selected=null;
const barPrefix=row=>`${row.model} ${pad(row.cycle)}Z ${row.leads}h`;
const select=(plan,bar)=>{
selected=plan.row;
timeline.querySelectorAll('.schedule-bar.is-selected').forEach(node=>node.classList.remove('is-selected'));
timeline.querySelectorAll('.schedule-bar').forEach(node=>{
if(node===bar||bar&&node.planInfo&&node.planInfo===bar.planInfo) node.classList.add('is-selected');
});
const {row}=plan;
detail.textContent=plan.kind==='hourly'
?`${row.model} 매시 · +${row.leads}h · ${SOURCE_LABEL[row.source]} · 정시+${row.start%60}~${row.end%60}분`
:planText(plan,mode);
};

function render(){
const now=nowMs();
legendNote.textContent=measuredActive()?'예상: 최근 2일 실측, 기록 없으면 기본값':'예상: 기본값(12월 실측)';
modeButtons.forEach(button=>button.setAttribute('aria-pressed',String(button.textContent===mode)));
for(const [value,button] of Object.entries(tabButtons)) button.setAttribute('aria-selected',String(value===tab));
cycleButtons.forEach(({value,button})=>button.setAttribute('aria-pressed',String(value===filters.cycle)));
timelinePanel.hidden=tab!=='timeline';
tableWrap.hidden=tab!=='table';
renderBoard(board,mode,now,states,filters);
renderTimeline(timeline,mode,now,filters,select,states);
renderTable(tablePanel,mode,states);
const first=selected||(states&&boardRows(states,filters)[0]);
if(first){
const match=[...timeline.querySelectorAll('.schedule-bar')]
.find(bar=>bar.getAttribute('aria-label').startsWith(barPrefix(first)+' '));
if(match?.planInfo) select(match.planInfo,match);
}
requestAnimationFrame(()=>{hideCrowdedTags(timeline);updateBoardHint();updateTableHint();});
}

let checking=false;
async function refresh(){
if(checking) return;
checking=true;
try{states=await resolveStates(nowMs());}
finally{checking=false;}
if(dialog.open) render();
}

const resize=()=>{hideCrowdedTags(timeline);updateBoardHint();updateTableHint();};
const timer=setInterval(()=>{if(dialog.open){render();refresh();}},60000);
dialog.addEventListener('close',()=>{clearInterval(timer);global.removeEventListener('resize',resize);dialog.remove();});
dialog.addEventListener('click',event=>{if(event.target===dialog) dialog.close();});
global.addEventListener('resize',resize);
document.body.append(dialog);
render();
dialog.showModal();
refresh();
}

function button(){
const node=element('button','viewer-icon-button schedule-button');
node.type='button';node.title='모델 표출 시간표';node.setAttribute('aria-label','모델 표출 시간표');
node.setAttribute('aria-haspopup','dialog');
node.append(CDSViewerIcons('Clock'),element('span','schedule-button-text','시간표'));
node.onclick=open;
return node;
}

global.CDSModelSchedule={button,open,windows,occurrences,resolveStates,boardRows,followKma,barPlan,planText,SCHEDULE,setMeasured,measuredActive};
})(window);
