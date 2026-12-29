(function(global){
'use strict';

// UTC 기준 예상 공개 시간대의 기본값. 처음에는 2026-11-20..23 기록이었고, 12-23에 생산 쪽의
// 12-21..22 실측(status/schedule.json)으로 다시 맞췄다. 실측이 이상한 06Z KIM은 예전 값을 둔다.
// 시작·끝은 5분 단위로 올려 예상이 이르기보다 늦게 틀리도록 한다.
// 생산 쪽이 최근 2일 실측(R2의 status/schedule.json: 시작·끝 모두 중앙값, 5분 단위 올림)을
// 올리면 그 값이 이 기본값을 대신한다(12-21).
// 각 런은 실제 자료로 확인한다: R2 런은 뷰어가 가진 스냅숏(과 HEAD 요청으로 얻은
// 업로드 시각)으로, KMA 런은 생산 쪽 기록과 브라우저가 직접 물어본 답으로 확인한다(checkKma).
const KMA_BASE='https://dmdw.kma.go.kr/map/data/CHT';
const KMA_TIME_BASE='https://data.kma.go.kr/CHT';
// kma: [폴더, 파일 이름, 리드 간격]. 간격이 없으면 전지구 모델의 간격(84 h까지 3시간, 90 h, 그 뒤 12시간)이다.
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
{model:'ECMWF',grid:'0.25°',id:'ecmwf',status:'ecmwf',kma:['ECMW','ecmw_lc40_asia_gph500_s{fh}_{run}.gif'],runs:[
[0,'000~240','kma','05:55','07:00'],[0,'252~360','self','07:00','07:40',{after:'kma'}],[6,'000~144','self','12:30','12:55'],
[12,'000~240','kma','18:00','19:00'],[12,'252~360','self','19:00','19:40',{after:'kma'}],[18,'000~144','self','00:30','00:50']]},
// 한반도 0.1도는 0.25도와 따로 나온다. 06/18Z는 두 시간쯤 늦어 다음 시간대의 ICON 바로 앞까지 온다.
// 기본값은 12-22..23 업로드 시각이고, 생산 쪽 기록은 생산 모델 이름(ecmwf01)으로 찾는다.
{model:'ECMWF',grid:'0.1°',id:'ecmwf',record:'ecmwf01',product:{category:'hkor',id:'gph500'},runs:[
[0,'000~360','self','05:50','07:40'],[6,'000~144','self','14:30','14:35'],
[12,'000~360','self','18:10','19:40'],[18,'000~144','self','02:30','02:35']]},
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
// WeatherNext 3은 로그인이 확인된 사람에게만 보인다(private-access.js). 시각도 비공개 서버의 목록에서 읽는다(memberTime).
{model:'WN3',id:'weathernext',member:true,runs:[[0,'006~240','self','08:05','08:15'],[12,'006~240','self','20:05','20:15']]},
// AIFS-ENS(앙상블 메뉴)는 따로 생산하고 목록도 따로라 생산 쪽 실측 기록에 없다. 시각은 그 목록에서 읽는다(ensembleTime).
{model:'AIFS-ENS',id:'aifs_ens',ensemble:true,runs:[[0,'000~360','self','06:50','07:05'],[12,'000~360','self','18:50','19:05']]},
{model:'KIM_RDAPS',status:'kim_rdps',kma:['KIMR1','kim_rdps_erly_asia_gph500_s{fh}_{run}.png',3],runs:[
[0,'000~120','kma','03:55','05:30'],[6,'000~072','kma','09:45','10:50'],
[12,'000~120','kma','15:50','17:20'],[18,'000~072','kma','21:45','22:40']]},
{model:'KIM_LDAPS',status:'kim_ldps',kma:['KIML','kim_ldps_erly_hkor_gph500_s{fh}_{run}.png',1],runs:[
[0,'000~048','kma','03:55','04:55'],[6,'000~048','kma','09:45','10:40'],
[12,'000~048','kma','15:50','16:50'],[18,'000~048','kma','21:45','22:35']]},
{model:'KIM_KLAPS',hourly:{leads:'000~012',source:'kma',start:15,end:20}}
];
const SOURCE_LABEL={kma:'기상청',self:'자체생산'};
const STATE_LABEL={due:'대기',late:'지연'};
const DAY=1440;
const MINUTE=60000;
const HOUR_MS=3600000;
// 생산 쪽 기록이 없을 때, 예상 종료가 이보다 오래된 KMA 런은 끝난 것으로 보고 확인하지 않는다.
const LATE_WINDOW=3*60;
// 예상 종료가 지난 생산 중인 런은 리드가 계속 들어오는 동안 '생산중'으로 남고,
// 이 시간 동안 새 리드가 없을 때에만 지연으로 본다.
const STALL_MS=10*MINUTE;
// 예상 시작이 지났는데 아무것도 안 나온 런은 이 시간까지 '대기', 넘으면 '지연'이다(12-24 사용자).
const DUE_MS=10*MINUTE;
const REFRESH_MS=20000;
const TAB_STORE='cds.schedule.tab';
const PRODUCT={category:'asia',id:'gph500'};

const minutes=text=>{const [h,m]=text.split(':').map(Number);return h*60+m;};
const pad=value=>String(value).padStart(2,'0');
const clock=value=>{const m=((value%DAY)+DAY)%DAY;return pad(Math.floor(m/60))+':'+pad(m%60);};
const offsetFor=mode=>mode==='UTC'?0:540;
const leadRange=leads=>leads.split('~').map(Number);
const dayMinute=ms=>Math.floor((ms%86400000)/MINUTE);
// 자료시각에서 시작까지의 분.
const startLag=row=>((row.start-row.cycle*60)%DAY+DAY)%DAY;
const memberReady=()=>global.CDSPublicCharts?.getPrivateState?.()==='ready';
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

// WeatherNext 3의 시각은 공개 기록에 없고 비공개 목록에만 있다. 그리는 중이면 last가, 12-24 전의 사이클은 둘 다 없다.
function memberTime(cycleMs,kind){
return Date.parse(global.CDSPublicCharts?.getPrivateTimes?.()?.[cycleText(cycleMs)]?.[kind]||'');
}

// AIFS-ENS의 시각. 시작은 첫 예측시간 그림의 업로드 시각, 끝은 목록이 '다 나왔다'고 한 시각이다.
// 지도가 먼저, 지점 그림(EPSgram)이 마지막에 나오므로 +360h 지도가 나왔어도 끝난 것이 아니다.
const ENSEMBLE_CHART={category:'stdv',id:'h500'};
// '2026122900' -> {complete, updatedAt, first}. 목록을 아직 못 읽었으면 null.
let ensembleRuns=null;
async function loadEnsembleRuns(){
const store=global.CDSPublicCharts;
const runs=await store?.readEnsembleRuns?.();
if(!runs) return null;
await Promise.all(Object.entries(runs).map(async([cycle,run])=>{
const runUTC=new Date(Date.UTC(+cycle.slice(0,4),cycle.slice(4,6)-1,+cycle.slice(6,8),+cycle.slice(8,10)));
const url=store.resolveUrls({modelId:'aifs_ens',product:ENSEMBLE_CHART,runUTC,forecastHour:0})[0];
run.first=url?await uploadTime(store.packedImage?.(url)?.url||url):null;
}));
return runs;
}
function ensembleTime(cycleMs,kind){
const run=ensembleRuns?.[cycleText(cycleMs)];
if(kind==='first') return run?.first??NaN;
return run?.complete?Date.parse(run.updatedAt||''):NaN;
}

// 생산 쪽 기록과 같은 방법의 예상: 최근 2일 사이클의 시작·끝 중앙값, 5분 단위 올림. 목록에서 시각을 읽는 모델용이다.
function listedWindow(cycle,time){
const lags={first:[],last:[]};
const latest=Math.floor(nowMs()/HOUR_MS)*HOUR_MS;
for(let cycleMs=latest;cycleMs>=latest-2*DAY*MINUTE;cycleMs-=HOUR_MS){
if(new Date(cycleMs).getUTCHours()!==cycle) continue;
const first=time(cycleMs,'first'),last=time(cycleMs,'last');
if(!Number.isFinite(first) || !Number.isFinite(last)) continue;
lags.first.push((first-cycleMs)/MINUTE);
lags.last.push((last-cycleMs)/MINUTE);
}
if(!lags.first.length) return null;
return [lags.first,lags.last].map(list=>{
list.sort((a,b)=>a-b);
const middle=(list[Math.floor((list.length-1)/2)]+list[Math.floor(list.length/2)])/2;
return clock(cycle*60+Math.ceil(Math.floor(middle)/5)*5);
});
}

function windows(){
const rows=[];
for(const entry of SCHEDULE){
if(entry.hourly){
for(let hour=0;hour<24;hour++) rows.push({model:entry.model,cycle:hour,leads:entry.hourly.leads,source:entry.hourly.source,
start:hour*60+entry.hourly.start,end:hour*60+entry.hourly.end,hourly:true});
continue;
}
for(const [cycle,leads,source,start,end,checks={}] of entry.runs){
const real=entry.member?memberReady()&&listedWindow(cycle,memberTime):entry.ensemble?listedWindow(cycle,ensembleTime):measuredWindow(source==='kma'?entry.status:entry.record||entry.id,cycle,leads,source);
let from=minutes(real?real[0]:start),to=minutes(real?real[1]:end);
if(to<from) to+=DAY;
// 기본값에서 걸리는 시간. 실측 예상이 크게 빗나간 날에 쓴다.
const usual=((minutes(end)-minutes(start))%DAY+DAY)%DAY;
const kind=source==='self'?'public':'kma';
const row={model:entry.model,grid:entry.grid,member:entry.member,ensemble:entry.ensemble,product:entry.product,id:entry.id,kma:entry.kma,status:source==='kma'?entry.status:undefined,cycle,leads,source,start:from,end:to,usual,measured:Boolean(real),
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

// 주어진 자료시각들의 모든 런을 절대 시각으로.
function occurrences(now,cycles=columnCycles(now)){
const result=[];
for(const row of windows()){
if(row.hourly || row.member && !memberReady()) continue;
for(const cycleMs of cycles){
if(new Date(cycleMs).getUTCHours()!==row.cycle) continue;
const startMs=cycleMs+startLag(row)*MINUTE;
result.push({...row,startMs,endMs:startMs+(row.end-row.start)*MINUTE,cycleMs});
}
}
return result;
}

// ---------- 실제 자료 ----------
// 기상청 그림이 나왔는지 브라우저가 직접 묻는다(12-29 사용자). 생산 쪽 러너가 가끔 기상청에 접속하지 못해
// 런 내내 기록이 멈추기 때문이다. dmdw에는 그림을 받지 않고 있는지만 묻고(HEAD), 올린 시각은 data.kma.go.kr에
// 앞 64바이트만 받아 읽는다. data.kma.go.kr은 많이 물으면 막으므로 첫 리드와 마지막 리드만 한 번씩 묻는다.
// 요청은 언제나 하나씩, 시간표가 보이는 동안 KMA_ASK_MS마다 나오는 중인 런만 묻는다.
const KMA_ASK_MS=MINUTE;
const KMA_FAIL_MS=5*MINUTE;
const KMA_STAMP_RETRY_MS=10*MINUTE;
// 아직 시작 기록이 없는 런은 예상 시작 이만큼 전부터 묻는다.
const KMA_EARLY_MS=30*MINUTE;
const KMA_MAX_ASKS=40;
// 'ukmo/2026122812' -> {asked, first, last, latest, latest_at}. 나온 것은 알지만 시각을 모르면 SEEN이다.
const kmaSeen=new Map();
const kmaStamps=new Map();
const SEEN='seen';
let kmaAskAt=-Infinity;
let kmaAsking=false;

function kmaPath(run,hour){
const text=cycleText(run.cycleMs);
const [folder,template]=run.kma;
return `/${folder}/${text.slice(0,6)}/${text.slice(6,8)}/${template.replace('{fh}',String(hour).padStart(3,'0')).replace('{run}',text)}`;
}

async function askKma(url,options){
const controller=new AbortController();
const timer=setTimeout(()=>controller.abort(),5000);
try{return await fetch(url,{credentials:'omit',referrerPolicy:'no-referrer',cache:'no-store',signal:controller.signal,...options});}
finally{clearTimeout(timer);}
}

// 있으면 true, 아직 없으면 false. 그 밖의 답은 예외: 아무것도 알 수 없다.
async function kmaExists(run,hour){
const response=await askKma(KMA_BASE+kmaPath(run,hour),{method:'HEAD'});
if(response.ok) return true;
if(response.status===404 || response.status===410) return false;
throw new Error('HTTP '+response.status);
}

async function kmaUploaded(run,hour){
const path=kmaPath(run,hour);
const known=kmaStamps.get(path);
if(known && (known.value || nowMs()-known.at<KMA_STAMP_RETRY_MS)) return known.value;
let value=null;
try{
const response=await askKma(KMA_TIME_BASE+path,{headers:{Range:'bytes=0-63'}});
const at=response.ok?Date.parse(response.headers.get('Last-Modified')||''):NaN;
response.body?.cancel?.()?.catch?.(()=>{});
if(Number.isFinite(at)) value=new Date(at).toISOString();
}catch{}
kmaStamps.set(path,{value,at:nowMs()});
return value;
}

// known 뒤로 어디까지 나왔는지. 보통은 다음 리드 하나만 묻고, 나왔으면 간격을 두 배씩 넓혀 찾는다.
async function furthestLead(leads,known,exists){
let low=known,high=leads.length;
for(let step=1;low+1<high;step*=2){
const next=Math.min(low+step,leads.length-1);
if(!await exists(leads[next])){high=next;break;}
low=next;
}
while(low+1<high){
const middle=(low+high)>>1;
if(await exists(leads[middle])) low=middle;
else high=middle;
}
return low;
}

const kmaLeads=run=>{
const [first,last]=leadRange(run.leads),step=run.kma[2];
const hours=step?Array.from({length:Math.floor(last/step)+1},(_,index)=>index*step):FINE_HOURS;
return hours.filter(hour=>hour>=first && hour<=last);
};

async function askRun(run,releases,now,exists){
const key=`${run.status}/${cycleText(run.cycleMs)}`;
const record=releases?.[key]||{};
if(record.last && !record.last_seen) return;
const seen={...kmaSeen.get(key),asked:now};
const leads=kmaLeads(run);
let reached=leads.indexOf(Math.max(record.first?record.latest??leads[0]:-1,seen.first?seen.latest??leads[0]:-1));
const from=reached;
if(!record.last && !seen.last){
// 이미 끝났을 때가 지난 런은 마지막 리드부터 묻는다.
if(reached<0 && now>=run.endMs && await exists(run,leads[leads.length-1])) reached=leads.length-1;
else if(reached>=0 || await exists(run,leads[0])) reached=await furthestLead(leads,Math.max(reached,0),hour=>exists(run,hour));
}else reached=leads.length-1;
if(reached>=0){
seen.first=(!record.first || record.first_seen) && await kmaUploaded(run,leads[0]) || seen.first || SEEN;
if(reached===leads.length-1) seen.last=await kmaUploaded(run,leads[reached]) || seen.last || SEEN;
if(reached>from){seen.latest=leads[reached];seen.latest_at=new Date(now).toISOString();}
}
kmaSeen.set(key,seen);
}

// 나오는 중이거나 나올 때가 된 기상청 런을 하나씩 묻는다. 물었으면 true.
async function checkKma(now,releases){
if(kmaAsking || now-kmaAskAt<KMA_ASK_MS || global.document?.visibilityState==='hidden') return false;
kmaAsking=true;
kmaAskAt=now;
let left=KMA_MAX_ASKS;
const exists=(run,hour)=>{
if(left--<=0) throw new Error('KMA ask limit');
return kmaExists(run,hour);
};
try{
for(const run of occurrences(now)){
if(run.source!=='kma' || !run.status || run.cycleMs>now) continue;
const entry=releaseEntry(run,{releases});
if(!entry?.first && (now<run.startMs-KMA_EARLY_MS || now>run.endMs+LATE_WINDOW*MINUTE)) continue;
await askRun(run,releases,now,exists);
}
}catch{
// 답이 없으면 아무것도 단정하지 않고, 잠시 쉬었다가 다시 묻는다.
kmaAskAt=now+KMA_FAIL_MS-KMA_ASK_MS;
}finally{kmaAsking=false;}
return true;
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
// 헤더를 읽을 수 없다고 보고 만든 기록이다. 지금도 먼저 쓰고, 여기에 없는 것만 직접 묻는다(checkKma).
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

// 생산 쪽 기록에 브라우저가 직접 본 것을 더한다. 시각은 기록이 있으면 기록을 쓴다.
// 나온 것이 없으면 null, 기록도 없고 물어보지도 않았으면 undefined(모름).
function releaseEntry(run,ctx){
if(!run.status) return undefined;
const key=`${run.status}/${cycleText(run.cycleMs)}`;
const record=ctx.releases?.[key],seen=kmaSeen.get(key);
if(!record && !seen?.first) return ctx.releases || seen ? null : undefined;
if(!seen?.first) return record;
const merged={...record,leads:record?.leads||leadRange(run.leads)};
for(const kind of ['first','last']){
if(!merged[kind] || merged[kind+'_seen'] && seen[kind] && seen[kind]!==SEEN) merged[kind]=seen[kind];
}
if(seen.latest>(merged.latest??-1)){merged.latest=seen.latest;merged.latest_at=seen.latest_at;}
return merged;
}

// 자체 생산 런에서 뷰어가 지금 보여 줄 수 있는 리드. ECMWF 0.1도는 따로 찾는다. 모르면 null.
const FINE_HOURS=Array.from({length:121},(_,index)=>index*3).filter(hour=>hour<=84 || hour===90 || hour%12===0);
function publicHours(run,ctx){
const store=global.CDSPublicCharts;
if(run.ensemble) return ensembleRuns&&store.readyHours({modelId:run.id,product:ENSEMBLE_CHART,runUTC:new Date(run.cycleMs)});
if(!(run.member?memberReady():ctx.publicFresh) || !store?.readyHours || !run.id) return null;
const runUTC=new Date(run.cycleMs);
if(run.product) return FINE_HOURS.filter(forecastHour=>store.resolveKoreaHires({modelId:run.id,product:run.product,runUTC,forecastHour}).length);
return store.readyHours({modelId:run.id,product:PRODUCT,runUTC});
}

// true / false, 알 수 없으면 null(새 R2 스냅숏이 없거나 KMA가 응답하지 않을 때).
function leadExists(run,hour,kind,ctx){
if(kind==='public'){
if(run.ensemble && hour===leadRange(run.leads)[1]) return Promise.resolve(ensembleRuns&&!!ensembleRuns[cycleText(run.cycleMs)]?.complete);
const hours=publicHours(run,ctx);
return Promise.resolve(hours&&hours.includes(hour));
}
const entry=releaseEntry(run,ctx);
if(entry===undefined) return Promise.resolve(null);
return Promise.resolve(Boolean(entry && (hour===entry.leads?.[0]?entry.first:entry.last)));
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
if(run.member){
const [first,last]=leadRange(run.leads);
const value=hour===first?memberTime(run.cycleMs,'first'):hour===last?memberTime(run.cycleMs,'last'):NaN;
return Promise.resolve(Number.isFinite(value)?value:null);
}
if(run.ensemble){
// 첫 그림 뒤로는 목록을 마지막으로 올린 시각이 가장 먼 그림의 시각이다.
const listed=ensembleRuns?.[cycleText(run.cycleMs)];
const value=hour===leadRange(run.leads)[0]?listed?.first:Date.parse(listed?.updatedAt||'');
return Promise.resolve(Number.isFinite(value)?value:null);
}
const store=global.CDSPublicCharts;
const origin=store?.getR2Base?.();
if(!ctx.publicFresh || !origin || !store?.resolveUrls) return Promise.resolve(null);
const selection={modelId:run.id,product:run.product||PRODUCT,runUTC:new Date(run.cycleMs),forecastHour:hour};
const url=(run.product?store.resolveKoreaHires(selection):store.resolveUrls(selection))[0];
// 묶음에 든 그림은 묶음이 올라온 시각을 쓴다. 같은 묶음은 한 번만 묻는다.
const uploaded=url&&url.startsWith(origin)?uploadTime(store.packedImage?.(url)?.url||url):Promise.resolve(null);
if(!run.after) return uploaded;
const gate=Date.parse(ctx.releases?.[`${run.after}/${cycleText(run.cycleMs)}`]?.last||'');
return uploaded.then(value=>value===null?null:Number.isFinite(gate)?Math.max(value,gate):value);
}

// 진행 중인 런이 어디까지 왔는지: 자체 생산 런은 R2에 올라온 가장 먼 리드,
// KMA 런은 생산 쪽이 기록한 KMA의 가장 먼 리드(KMA가 그리는 리드마다 확인).
function leadProgress(run,ctx){
const [first,last]=leadRange(run.leads);
if(run.source==='self'){
const hours=(publicHours(run,ctx)||[]).filter(hour=>hour>=first && hour<=last);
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

// 아직 아무것도 안 나온 런(pending)의 상태.
function pendingState(now,startMs){
return now<startMs?'next':now-startMs<=DUE_MS?'due':'late';
}

async function resolveRun(run,now,ctx){
const duration=run.endMs-run.startMs;
const estimate={...run,showStart:run.startMs,showEnd:run.endMs,realStart:false,realEnd:false};
if(run.cycleMs>now) return {...estimate,state:'next'};
// 끝난 지 오래된 KMA 런은 생산 쪽 기록이 있을 때만 확인한다(없으면 기상청에 물어야 한다).
// 시작까지 먼 KMA 런도 마찬가지다. 자체 생산 런은 이미 가진 목록을 보는 것이라 언제나 확인한다
// (12-29: 이틀 동안 늦게 받던 ECMWF 0.1도가 제시간에 나오자, 예상 1시간 전까지 나온 것을 보지 않았다).
if(run.source!=='self' && !ctx.releases && run.endMs<now-LATE_WINDOW*MINUTE) return {...estimate,state:'done'};
if(run.source!=='self' && !ctx.releases && now<run.startMs-HOUR_MS) return {...estimate,state:'next'};
const [first,last]=leadRange(run.leads);
const finished=await leadExists(run,last,run.lastCheck,ctx);
if(finished===true){
const [start,end]=await Promise.all([leadTime(run,first,ctx),leadTime(run,last,ctx)]);
return {...estimate,state:'done',showStart:start??run.startMs,showEnd:end??run.endMs,realStart:!!start,realEnd:!!end};
}
const started=await leadExists(run,first,run.firstCheck,ctx);
if(started===true){
const start=await leadTime(run,first,ctx);
const showStart=start??Math.min(run.startMs,now);
// 늦게 시작하면 종료도 늦추지만, 일찍 시작해도 종료를 예상보다 당기지는 않는다.
// 예상보다 1시간 넘게 일찍 시작했으면 그 예상이 틀린 날이므로, 실제 시작에 걸리는 시간을 더한다.
let showEnd=start && run.startMs-start>HOUR_MS?start+Math.max(duration,run.usual*MINUTE):Math.max(run.endMs,showStart+duration);
let state=now>showEnd?'late':'live';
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
return {...estimate,pending:true,state:pendingState(now,run.startMs)};
}
// 알 수 없음: 예상만 쓰며, 이 경우 지연이라고 표시하지 않는다.
return {...estimate,state:now<run.startMs?'next':now<run.endMs?'live':'done'};
}

// 세 시간대의 런마다 실제 상태. onProgress(끝난 확인, 전체 확인)는 처음 열 때의 진행 막대용이다.
// 돌려준 ctx를 다시 넘기면 목록과 기록을 새로 받지 않고 상태만 다시 정한다(기상청에 물어본 뒤).
async function resolveStates(now,onProgress=()=>{},known=null){
const store=global.CDSPublicCharts;
const ctx=known||{publicFresh:false,releases:null};
let done=0,total=4+occurrences(now).length;
const step=promise=>promise.finally(()=>onProgress(++done,total));
if(!known){
const [loaded,releases,schedule,ensemble]=await Promise.all([step(Promise.resolve(store?.load?.()).catch(()=>null)),
step(loadReleases(now)),step(loadSchedule(now)),step(loadEnsembleRuns().catch(()=>null))]);
setMeasured(schedule);
ensembleRuns=ensemble;
ctx.publicFresh=loaded?.ok===true && store.getSource?.()==='r2';
ctx.releases=releases;
}
const cycles=columnCycles(now);
const runs=occurrences(now,cycles);
total=4+runs.length;
const states=await Promise.all(runs.map(run=>step(resolveRun(run,now,ctx)
.catch(()=>({...run,showStart:run.startMs,showEnd:run.endMs,state:run.endMs<now?'done':'next'})))));
return {cycles,states:followKma(states,now),ctx};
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
}else if(run.pending){
run.state=pendingState(now,run.showStart);
}else if(run.state==='late' && now<=run.showEnd){
run.state=now<run.showStart?'next':'live';
}
}
return states;
}

// ---------- 세 시간대 ----------
// 표와 시간축의 한 줄. ECMWF는 해상도마다 한 줄이다.
const ROWS=SCHEDULE.filter(entry=>!entry.hourly);
const rowName=entry=>entry.model+(entry.grid?' '+entry.grid:'');
function visibleRows(){
return ROWS.filter(entry=>!entry.member || memberReady());
}

// 과거·현재·미래 순서의 세 자료시각(12-24 사용자). 현재는 가장 먼저 나오는 모델이 나올 때가 된 최근 시간대다.
// 자료시각이 지난 것만으로 넘기면 그 뒤 몇 시간 동안 아직 아무것도 없는 시간대가 두 칸을 차지한다.
function columnCycles(now){
const step=6*HOUR_MS;
const rows=windows().filter(row=>!row.hourly);
let current=Math.floor(now/step)*step;
const started=cycleMs=>{
const hour=new Date(cycleMs).getUTCHours();
return now>=cycleMs+Math.min(...rows.filter(row=>row.cycle===hour).map(startLag))*MINUTE;
};
while(!started(current)) current-=step;
return [current-step,current,current+step];
}

// 한 줄·한 시간대의 런들(예측시간 순). 막대 자리는 앞 런의 끝에서 이어진다.
function cellRuns(states,entry,cycleMs){
const runs=states.filter(run=>run.model===entry.model&&run.grid===entry.grid&&run.cycleMs===cycleMs)
.sort((a,b)=>leadRange(a.leads)[0]-leadRange(b.leads)[0]);
let from=0;
return runs.map(run=>{
const [first,last]=leadRange(run.leads);
const reached=run.state==='done'?last:['live','late'].includes(run.state)&&Number.isFinite(run.progress)?run.progress:null;
const part={run,from,to:last,reached,fill:reached===null?0:Math.max(0,Math.min(1,(reached-from)/(last-from)))};
from=last;
return part;
});
}

// ---------- 글 ----------
const pad3=value=>String(value).padStart(3,'0');
// "+054/144h": 나온 곳/끝. 아직 나온 것이 없으면 +000, 확인 전이거나 어디까지 나왔는지 모르면 '–'.
function leadText({run,reached,to}){
const shown=reached??(!run.unchecked&&(run.pending||['next','wait'].includes(run.state))?0:null);
return (shown===null?'–':'+'+pad3(shown))+'/'+pad3(to)+'h';
}

function runTimes(run,mode){
const offset=offsetFor(mode)*MINUTE;
return [clock(dayMinute(run.showStart+offset)),clock(dayMinute(run.showEnd+offset))];
}

function runText(run,mode){
const [start,end]=runTimes(run,mode);
const head=[`${run.model}${run.grid?' '+run.grid:''} ${pad(run.cycle)}Z`,`+${run.leads}h`,SOURCE_LABEL[run.source]].join(' · ');
const reached=Number.isFinite(run.progress)?` · +${pad3(run.progress)}h까지 나옴`:'';
const basis=run.measured?'최근 2일 실측 예상':'기본값 예상';
let body;
if(run.state==='done') body=run.realEnd?`실제 ${run.realStart?start+' 시작 → ':''}${end} 완료`:`완료 · ${basis} ${start} → ${end}`;
else if(run.state==='live') body=`${run.realStart?'실제':basis} ${start} 시작${reached} · ${end} 완료 예상`;
else if(run.pending && ['due','late'].includes(run.state)) body=`${STATE_LABEL[run.state]} · 아직 나온 것 없음 · ${basis} ${start} → ${end}`;
else if(run.state==='late') body=`지연${run.realStart?` · 실제 ${start} 시작`:''}${reached} · 예상 완료 ${end} 지남`;
else body=`${run.state==='wait'?'기상청 자료 대기 · ':''}${basis} ${start} → ${end}`;
return `${head} · ${body} (${mode})`;
}

// ---------- 렌더링 ----------
function element(tag,className,text){
const node=document.createElement(tag);
if(className) node.className=className;
if(text!==undefined) node.textContent=text;
return node;
}

function currentMode(){
try{return typeof timeMode==='string'&&timeMode==='UTC'?'UTC':'KST';}catch{return 'KST';}
}

// 시각 앞의 상태: ○ 시작 전 → 스피너 → ✓ 완료.
function stateIcon(run){
if(run.state==='done') return element('span','schedule-icon is-done','✓');
if(['live','due','late'].includes(run.state)) return element('span','schedule-spinner is-'+run.state);
return element('span','schedule-icon is-next');
}

// 늦은 모델도 기다리는 중이라 스피너를 그대로 두고, '대기'·'지연'은 시각 오른쪽에 붙인다.
function flag(run){
return ['due','late'].includes(run.state)?[element('span','schedule-flag is-'+run.state,STATE_LABEL[run.state])]:[];
}

// 시각: 실제는 남색 굵게, 예상은 회색.
function timeNode(run,mode){
const node=element('span','schedule-time');
const [start,end]=runTimes(run,mode);
if(start===end){node.append(element('span',run.realEnd?'':'is-est',end));return node;}
node.append(element('span',run.realStart?'':'is-est',start),document.createTextNode('–'),element('span',run.realEnd?'':'is-est',end));
return node;
}

// 한 칸(표)·한 줄(시간축). 자세한 시각은 마우스를 올리면 나온다.
function cellNode(className,runs,mode){
const node=element('div',className);
node.title=runs.map(run=>runText(run,mode)).join('\n');
return node;
}

// "12-23 21KST". UTC에서는 시각이 앞의 시간대 이름과 같으므로 날짜만 적는다.
function cycleDate(cycleMs,mode){
const local=new Date(cycleMs+offsetFor(mode)*MINUTE);
return `${pad(local.getUTCMonth()+1)}-${pad(local.getUTCDate())}`+(mode==='UTC'?'':` ${pad(local.getUTCHours())}KST`);
}

function cycleCount(states,rows,cycleMs){
const cells=rows.map(entry=>cellRuns(states,entry,cycleMs)).filter(parts=>parts.length);
return [cells.filter(parts=>parts.every(part=>part.run.state==='done')).length,cells.length];
}

function countText(view,rows,cycleMs){
if(view.checking) return '';
const [done,total]=cycleCount(view.states,rows,cycleMs);
return done===total?'✓ 모두 완료':`${done}/${total} 완료`;
}

// 표: 모델 × 세 시간대. 막대 길이는 예측시간(0~360 h)이다.
const LEAD_MAX=360;
const percent=(value,total)=>(value/total*100)+'%';
function leadBar(parts){
const bar=element('span','schedule-lead');
bar.append(...parts.map(({run,from,to,fill})=>{
const segment=element('span',`schedule-seg is-${run.source} is-${run.state}`);
segment.style.left=percent(from,LEAD_MAX);
segment.style.width=percent(to-from,LEAD_MAX);
const reached=element('i');
reached.style.width=(fill*100)+'%';
segment.append(element('b'),reached);
return segment;
}));
return bar;
}

// 표의 모델명 위 빈칸: 두 시간대의 지금 시각. 고른 쪽이 남색이다.
function clockText(now,mode){
const local=new Date(now+offsetFor(mode)*MINUTE);
return [local.getUTCHours(),local.getUTCMinutes(),local.getUTCSeconds()].map(pad).join(':')+' '+mode;
}

function clockNode(mode){
const node=element('div','schedule-clock');
node.append(...['KST','UTC'].map(zone=>{
const line=element('span',zone===mode?'is-on':'',clockText(nowMs(),zone));
line.dataset.zone=zone;
return line;
}));
return node;
}

function renderGrid(container,view,mode){
const rows=visibleRows();
const table=element('table','schedule-grid');
const head=element('tr');
const corner=element('td','schedule-corner');
corner.append(clockNode(mode));
head.append(corner);
for(const cycleMs of view.cycles){
const th=element('th','c'+pad(new Date(cycleMs).getUTCHours()));
th.scope='col';
const scale=element('span','schedule-scale');
for(const hour of [0,120,240,360]){
const tick=element('i','',hour===LEAD_MAX?hour+'h':String(hour));
tick.style.left=percent(hour,LEAD_MAX);
scale.append(tick);
}
th.append(element('span','schedule-count',countText(view,rows,cycleMs)),element('strong','',pad(new Date(cycleMs).getUTCHours())+'UTC'),scale);
head.append(th);
}
const thead=element('thead');
thead.append(head);
const body=element('tbody');
for(const entry of rows){
const tr=element('tr');
const name=element('th','schedule-model');
name.scope='row';
name.setAttribute('aria-label',rowName(entry));
// 좁은 화면에서는 'KIM_' 뒤에서 줄을 바꾼다.
name.append(...rowName(entry).split(/(?<=_)/).flatMap((text,part)=>part?[element('wbr'),text]:[text]));
tr.append(name);
for(const cycleMs of view.cycles){
const td=element('td','c'+pad(new Date(cycleMs).getUTCHours()));
const parts=cellRuns(view.states,entry,cycleMs);
if(parts.length){
const cell=cellNode('schedule-cell',parts.map(part=>part.run),mode);
cell.append(leadBar(parts));
for(const part of parts){
const line=element('span','schedule-line is-'+part.run.state);
const time=element('span','schedule-when');
const icon=view.checking?null:stateIcon(part.run);
if(icon) time.append(icon);
time.append(timeNode(part.run,mode));
line.append(time,...(view.checking?[]:flag(part.run)),element('span','schedule-reach',leadText(part)));
cell.append(line);
}
td.append(cell);
}
tr.append(td);
}
body.append(tr);
}
table.append(thead,body);
container.replaceChildren(table);
}

// 시간축: 세 시간대를 이어진 한 시간축에 층으로 쌓는다. 막대 길이는 나오는 데 걸리는 시간이다.
function axisRange(states,cycles){
const shown=states.filter(run=>cycles.includes(run.cycleMs));
const hour=ms=>Math.floor(ms/HOUR_MS)*HOUR_MS;
return [hour(Math.min(...shown.map(run=>run.showStart))),hour(Math.max(...shown.map(run=>run.showEnd)))+HOUR_MS];
}

// 지금까지는 진하게, 그 뒤(예상)는 흐리게. 늦어지는 런은 끝을 모르므로 지금까지만 그린다.
// 아직 아무것도 안 나온 런은 늦어도 흐리게 둔다.
function axisSegments(run,now){
const end=Math.max(run.showEnd,run.showStart+MINUTE);
if(run.state==='done') return [{from:run.showStart,to:end,real:true}];
if(run.pending) return [{from:run.showStart,to:Math.max(now,end),real:false}];
if(run.state==='late') return [{from:run.showStart,to:Math.max(now,end),real:true}];
if(run.state==='live'){
const split=Math.min(Math.max(now,run.showStart),end);
return [{from:run.showStart,to:split,real:true},{from:split,to:end,real:false}].filter(part=>part.to>part.from);
}
return [{from:run.showStart,to:end,real:false}];
}

function renderAxis(container,view,mode,now){
const rows=visibleRows();
const [from,to]=axisRange(view.states,view.cycles);
const at=ms=>percent(ms-from,to-from);
const scroller=container.querySelector('.schedule-axis-scroll')||element('div','schedule-axis-scroll');
const inner=element('div','schedule-axis-inner');
const axis=element('div','schedule-ticks');
const offset=offsetFor(mode)*MINUTE;
for(let ms=Math.ceil(from/(3*HOUR_MS))*3*HOUR_MS;ms<=to;ms+=3*HOUR_MS){
// '지금' 표시와 겹치는 시각은 뺀다.
if(Math.abs(ms-now)<HOUR_MS) continue;
const tick=element('span','',clock(dayMinute(ms+offset)).slice(0,2)+'시');
tick.style.left=at(ms);
axis.append(tick);
}
inner.append(axis);
for(const cycleMs of view.cycles){
const hour=pad(new Date(cycleMs).getUTCHours());
const band=element('section','schedule-band c'+hour);
const title=element('h3'),name=element('span','',hour+'UTC');
name.append(element('span','schedule-date',cycleDate(cycleMs,mode)),element('span','schedule-count',countText(view,rows,cycleMs)));
title.append(name);band.append(title);
const lines=rows.map(entry=>({entry,parts:cellRuns(view.states,entry,cycleMs)})).filter(line=>line.parts.length)
.sort((a,b)=>a.parts[0].run.showStart-b.parts[0].run.showStart);
for(const {entry,parts} of lines){
const runs=parts.map(part=>part.run);
const row=cellNode('schedule-row',runs,mode);
const track=element('span','schedule-track');
let end=0;
for(const run of runs){
for(const segment of axisSegments(run,now)){
const bar=element('span',`schedule-span is-${run.source}${segment.real&&!view.checking?'':' is-ahead'}`);
bar.style.left=at(segment.from);
bar.style.width=percent(segment.to-segment.from,to-from);
track.append(bar);
end=Math.max(end,segment.to);
}
}
const label=element('span','schedule-label');
label.style.left=at(end);
// 두 구간이면 진행 중인 쪽, 없으면 마지막 구간의 진행도를 적는다.
const current=parts.find(part=>['live','due','late'].includes(part.run.state))||parts[parts.length-1];
const icon=view.checking?null:stateIcon(current.run);
if(icon) label.append(icon);
label.append(element('strong','',rowName(entry)),timeNode({...runs[runs.length-1],showStart:runs[0].showStart,realStart:runs[0].realStart},mode),
...(view.checking?[]:flag(current.run)),element('span','schedule-reach',leadText(current)));
track.append(label);
row.append(track);
band.append(row);
}
inner.append(band);
}
if(now>=from&&now<=to){
const line=element('div','schedule-now');
const mark=element('span','',clock(dayMinute(now+offset)));
const holder=element('div','schedule-now-track');
line.style.left=at(now);
line.append(mark);holder.append(line);inner.append(holder);
}
scroller.replaceChildren(inner);
if(scroller.parentNode!==container){
container.replaceChildren(scroller);
// 화면보다 넓으면(휴대폰) 지금이 왼쪽 3분의 1쯤에 오도록 밀어 둔다.
const mark=inner.querySelector('.schedule-now');
if(mark) scroller.scrollLeft=mark.offsetLeft-scroller.clientWidth/3;
}
}

function open(){
const dialog=element('dialog','schedule-dialog');
dialog.setAttribute('aria-labelledby','scheduleTitle');
let mode=currentMode();
let tab='grid';
try{if(localStorage.getItem(TAB_STORE)==='axis') tab='axis';}catch{}
let states=null,cycles=null;

const header=element('header','schedule-header');
const title=element('h2','schedule-title','모델 표출 시간표');
title.id='scheduleTitle';
// 처음 열었을 때만: 실제 자료를 얼마나 확인했는지. 그동안은 예상 시각을 보여 준다.
const checking=element('span','schedule-checking');
checking.setAttribute('role','status');
const checkingText=element('span','','실제 자료 확인 중');
checking.append(element('span','schedule-spinner'),checkingText);
const progress=element('i','schedule-progress');
const group=(label,values,onPick)=>{
const box=element('div','schedule-mode');
box.setAttribute('role','group');box.setAttribute('aria-label',label);
const buttons=values.map(([value,text])=>{
const node=element('button','',text);node.type='button';
node.onclick=()=>{onPick(value);render();};
box.append(node);return [value,node];
});
return {box,press:value=>buttons.forEach(([own,node])=>node.setAttribute('aria-pressed',String(own===value)))};
};
const tabs=group('보기',[['grid','표'],['axis','시간축']],value=>{tab=value;try{localStorage.setItem(TAB_STORE,tab);}catch{}});
const modes=group('시간 기준',[['KST','KST'],['UTC','UTC']],value=>{mode=value;});
const close=element('button','schedule-close','×');
close.type='button';close.setAttribute('aria-label','시간표 닫기');close.title='닫기';
close.onclick=()=>dialog.close();
header.append(title,checking,tabs.box,modes.box,close,progress);

const panel=element('div','schedule-panel');

const legend=element('footer','schedule-legend');
const key=(className,text)=>{const node=element('span','schedule-legend-group');node.append(element('i','schedule-key '+className),document.createTextNode(text));return node;};
const hourly=SCHEDULE.find(entry=>entry.hourly);
const keys=element('span','schedule-keys');
keys.append(key('is-kma','기상청'),key('is-self','자체생산'));
const note=element('span');
note.append(element('strong','',hourly.model),` 매시 ${hourly.hourly.start}~${hourly.hourly.end}분, +${hourly.hourly.leads}h`);
legend.append(note,keys);

dialog.append(header,panel,legend);

function render(){
const now=nowMs();
if(!states) cycles=columnCycles(now);
const view={cycles,checking:!states,states:states||occurrences(now,cycles).map(run=>({...run,showStart:run.startMs,showEnd:run.endMs,state:'next',unchecked:true}))};
tabs.press(tab);modes.press(mode);
dialog.classList.toggle('is-checking',view.checking);
checking.hidden=progress.hidden=!view.checking;
if(tab==='grid') renderGrid(panel,view,mode);
else renderAxis(panel,view,mode,now);
}

let busy=false;
async function refresh(){
if(busy) return;
busy=true;
try{
const now=nowMs();
const result=await resolveStates(now,(done,total)=>{progress.style.width=percent(done,total);});
states=result.states;cycles=result.cycles;
if(dialog.open) render();
// 먼저 기록대로 보여 주고, 기상청에 직접 물어본 것을 이어서 더한다.
if(dialog.open && await checkKma(now,result.ctx.releases)){
const again=await resolveStates(nowMs(),()=>{},result.ctx);
states=again.states;cycles=again.cycles;
if(dialog.open) render();
}
}
finally{busy=false;}
}

// 일기도 목록이 새 그림을 확인하는 간격과 같다(12-29: 1분마다 확인해 그림보다 늦게 떴다).
const timer=setInterval(()=>{if(dialog.open){render();refresh();}},REFRESH_MS);
// 시계는 초가 바뀌는 순간에 맞춰 글자만 바꾼다.
let clockTimer=0;
const tick=()=>{
const now=nowMs();
for(const line of panel.querySelectorAll('.schedule-clock [data-zone]')) line.textContent=clockText(now,line.dataset.zone);
clockTimer=setTimeout(tick,1000-now%1000);
};
tick();
dialog.addEventListener('close',()=>{clearInterval(timer);clearTimeout(clockTimer);dialog.remove();});
dialog.addEventListener('click',event=>{if(event.target===dialog) dialog.close();});
document.body.append(dialog);
dialog.showModal();
render();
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

global.CDSModelSchedule={button,open,windows,occurrences,resolveStates,checkKma,furthestLead,followKma,columnCycles,cellRuns,leadText,runText,axisSegments,visibleRows,clockText,SCHEDULE,setMeasured,measuredActive};
})(window);
