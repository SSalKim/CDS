/* 주간예보가이던스(Meteogram) 단독 페이지: 지점(사이드 패널 지점 묶음) 또는 사용자 위경도(격자 파일 Range 읽기)의
   모델별 시계열과 지상·방재 관측을 SVG로 그린다. 계산 규칙은 meteogram-core.js에 있다.
   주소 인자: stn=47108 | lat=..&lon=..[&elev=..], cycle=YYYYMMDDHH, off=aifs,cmc,obs, days=15, order=t2m,rh,...(그래프 순서),
   show=t2m,rh,...(표출 요소), corr=0, prev=1, past=1(지난 3일), ext=0, sample=1(샘플 자료), base=https://.../(자료 주소 바꾸기) */
(function(){
'use strict';

const C=window.MeteogramCore;
const R2_BASE='https://cds.uzo1o1.party/';
const INDEX_KEY='meteogram/index.json';
const STATIONS_KEY='meteogram/stations.json';
const HOUR=C.HOUR_MS;
const KST=9*HOUR;
// 카드·그래프·말풍선의 모델 순서(12-19 사용자 고정): 관측, KIM_GDAPS, UKUM, ECMWF, AIFS, GFS, AIGFS, CMC, ICON. WeatherNext 3은 맨 뒤(12-22)
const MODEL_ORDER=['obs','kim','ukmo','ecmwf','aifs','gfs','aigfs','cmc','icon','weathernext'];
const MODEL_INFO={
obs:{name:'OBS',short:'OBS',color:'#111827'},
kim:{name:'KIM_GDAPS',short:'KIM',color:'#f97316'},
ukmo:{name:'UKUM',short:'UKUM',color:'#2563eb'},
ecmwf:{name:'ECMWF',short:'ECMWF',color:'#e11d2e'},
aifs:{name:'AIFS',short:'AIFS',color:'#f472b6'},
gfs:{name:'GFS',short:'GFS',color:'#16a34a'},
aigfs:{name:'AIGFS',short:'AIGFS',color:'#84cc16',estimatedDew:true},
cmc:{name:'CMC',short:'CMC',color:'#0891b2'},
icon:{name:'ICON',short:'ICON',color:'#9333ea'},
weathernext:{name:'WeatherNext 3',short:'WN3',color:'#92400e'}
};
function infoOf(model){
return MODEL_INFO[model]||{name:model.toUpperCase(),short:model.toUpperCase().slice(0,5),color:'#475569'};
}
// 구글 버킷에서 모은 WeatherNext 3(12-23 사용자: 로그인한 사람에게만, 나머지에게는 있는 줄도 모르게). private-access.js가 로그인을 확인하고 읽는다.
const WN3='weathernext';
const WN3_NOTE='WeatherNext 3: 원자료 Google WeatherNext 3(앙상블 64개 평균), © 2024-6 Google LLC, 이용 조건. 실험용 AI 예보이며 공식 예보가 아님. 기온·이슬점은 관측소 값으로 학습한 0.05° 예보라 고도 보정을 하지 않음. 습도·습구온도·6시간 강수·적설·누적은 CDS가 계산. 고층과 적설은 00·12Z만 +240 h까지 있음. 고층 원자료는 6시간 간격이며, 2026년 12월 29일 12UTC 자료부터 +84 h까지는 그 사이 시각을 일기도와 같은 기계학습 값으로 채움. 강수는 평균이라 약한 비가 넓고 강한 비가 약하게 나올 수 있음.';
const OBS_KEY=day=>`verify/obs/asos/${day}.json.gz`;
const FIT_KEY='verify/stations.json';
const FIT_WN3_KEY='verify/stations-weathernext.json';
// 전 지점 정시 관측(12-31 사용자). 지금 파일과 지점 목록을 적은 색인이라 잠시 뒤에는 다시 읽는다.
const STATION_OBS_KEY='meteogram/obs.json';
const STATION_OBS_FRESH_MS=5*60000;
const TASTAT_KEY=day=>`verify/obs/tastat/${day}.json.gz`;
// 고층관측 9곳(생산 meteogram/sondes.py). 들어오는 대로 새로 쓰이는 작은 파일 하나다.
const SONDES_KEY='meteogram/sondes.json.gz';
const PRECIP_HOURS=6;
// 모델 선은 리드가 이보다 넓게 비면 끊는다. 값 표의 사이 값도 같은 기준이다.
const LINE_GAP=12*HOUR;
// 바람깃을 1시간마다 그리는 가장 좁은 1시간 폭(px)
const BARB_HOUR_MIN=11;
// 적설 막대 색에 섞는 흰색 비율
const SNOW_WHITE=0.5;
// 처음에 켜 두는 요소가 바뀌어(12-22 사용자) 새 이름을 쓴다. 예전에 저장된 선택은 읽지 않는다.
const SHOW_STORE='cdsMeteogramShow2';
const ORDER_STORE='cdsMeteogramOrder';
const RULE_TEXT={
land_min_elevation_diff:'육지, 고도차 최소',
land_nearest:'육지, 가장 가까움(고도 없음)',
all_sea_nearest:'모두 바다, 가장 가까움'
};
// 지점별 최근 예측력이 높은 모델(생산 저장소 verify/station_scores.py): 1~3일 예보만, 그래프 요소 → 점수 요소.
const FIT_GROUP='d1_3';
const FIT_ELEMENTS={t2m:'t2m',wind10:'wind',precip:'rain'};
const WEEKDAYS=['일','월','화','수','목','금','토'];
const DAY_OPTIONS=[5,10,15];
const DAY_NAMES={5:'5일(단기)',10:'10일(중기)',15:'15일(중장기)'};
// 표출 요소. 이 배열의 순서가 설정 줄과 그래프의 처음 순서이고, on:true가 처음에 보이는 것(기온, 습도, 바람, 강수, 500 고도. 12-22 사용자).
// 등압면은 수집기가 낸 모델만 그려진다.
const ELEMENTS=[
{id:'t2m',title:'지상기온',short:'기온',tip:'℃',unit:'°C',on:true,minSpan:6,extremes:true,value:(s,k)=>pairAt(s,k).t},
{id:'rh',title:'지상습도',short:'습도',tip:'%',unit:'%',on:true,fixed:[0,100],estimated:true,digits:0,value:(s,k)=>s.rh[k]},
{id:'td2m',title:'지상 이슬점온도',short:'이슬점',tip:'℃',unit:'°C',minSpan:6,estimated:true,value:(s,k)=>pairAt(s,k).td},
// 습구온도(12-21 사용자): 기온·이슬점과 지점 기압(해면기압을 격자·지점 고도로 환산)으로 계산.
{id:'tw',title:'지상 습구온도',short:'습구',tip:'℃',unit:'°C',minSpan:6,estimated:true,value:(s,k)=>s.tw?s.tw[k]:null},
{id:'wind10',title:'지상바람',short:'바람',tip:'m/s',unit:'',on:true,barbsOnly:true,u:'u10',v:'v10'},
{id:'mslp',title:'해면기압',short:'기압',tip:'hPa',unit:'hPa',minSpan:10,field:'mslp'},
{id:'precip',title:'강수(6H·누적)',short:'6H강수',accShort:'누적강수',tip:'mm',unit:'mm',on:true,bars:'rain',acc:true,zero:true,minSpan:2},
// 적설(12-21 사용자): 일기도와 같은 매뉴얼 SR 식과 구간으로 강수·기온·습도·850 hPa 기온에서 계산(meteogram-core snowWindows). OBS는 매시 적설 깊이가 늘어난 양(12-30 사용자).
{id:'snow',title:'적설(6H·누적)',short:'6H적설',accShort:'누적적설',tip:'cm',unit:'cm',bars:'snow',acc:true,zero:true,minSpan:1},
{id:'z500',title:'500hPa 고도',sonde:true,short:'Z500',tip:'gpm',unit:'gpm',on:true,minSpan:60,digits:0,field:'z500'},
{id:'t700',title:'700hPa 기온',sonde:true,short:'T700',tip:'℃',unit:'°C',minSpan:6,field:'t700'},
{id:'t850',title:'850hPa 기온',sonde:true,short:'T850',tip:'℃',unit:'°C',minSpan:6,field:'t850'},
{id:'wind850',title:'850hPa 바람',short:'U850',tip:'knots',knots:true,unit:'',barbsOnly:true,u:'u850',v:'v850'},
{id:'t925',title:'925hPa 기온',sonde:true,short:'T925',tip:'℃',unit:'°C',minSpan:6,field:'t925'},
{id:'wind925',title:'925hPa 바람',short:'U925',tip:'knots',knots:true,unit:'',barbsOnly:true,u:'u925',v:'v925'}
];

// 값 표(툴팁) 열 순서(12-19 사용자): 지상 요소, 6H강수, 등압면 요소.
const TIP_ORDER=['t2m','rh','td2m','tw','wind10','mslp','precip','snow','t925','wind925','t850','wind850','t700','z500'];

function initialShow(){
const known=new Set(ELEMENTS.map(element=>element.id));
let list=params.has('show')?params.get('show').split(','):null;
if(!list){
try{list=JSON.parse(localStorage.getItem(SHOW_STORE)||'null');}catch(error){list=null;}
}
const chosen=Array.isArray(list)?list.filter(id=>known.has(id)):null;
return new Set(chosen&&chosen.length?chosen:ELEMENTS.filter(element=>element.on).map(element=>element.id));
}

function initialOrder(){
const defaults=ELEMENTS.map(element=>element.id);
let list=params.has('order')?params.get('order').split(','):null;
if(!list){
try{list=JSON.parse(localStorage.getItem(ORDER_STORE)||'null');}catch(error){list=null;}
}
return C.normalizeOrder(list,defaults);
}

function orderChanged(){
return state.order.some((id,n)=>id!==ELEMENTS[n].id);
}

function valueOf(element,s,k){
const value=element.value?element.value(s,k):(s.values[element.field]||[])[k];
return value===undefined || value===null || !Number.isFinite(value)?null:value;
}

function windAt(s,element,k){
const u=(s.values[element.u]||[])[k],v=(s.values[element.v]||[])[k];
if(u===undefined || v===undefined || u===null || v===null) return {speed:null,direction:null};
return {speed:C.windSpeed(u,v),direction:C.windDirection(u,v)};
}

const params=new URLSearchParams(location.search);

function defaultDays(){
return 10;
}
// 예보 시작 전에 관측만 보이는 시간(12-22 사용자: 12시간에서 3시간으로)
const PAST_HOURS=3;
// 「지난 3일」을 켰을 때 관측과 초기장을 보이는 시간(12-30 사용자)
const LONG_PAST_HOURS=72;
const PREV_CYCLES=4;
// 자료생산시각 목록에서 모델마다 다르게 고른 상태
const MIXED='mixed';
const PREV_OPACITY=[0.6,0.42,0.3,0.2];
const state={
store:null,index:null,stations:[],stationById:new Map(),models:[],
off:new Set((params.get('off')||'').split(',').filter(Boolean)),
target:params.get('cycle')||'',
// 모델 카드에서 따로 고른 생산시각(모델 -> 사이클 또는 latest). 없는 모델은 target을 따른다(12-30 사용자).
picks:C.parsePicks(params.get('cycles')),
past:params.get('past')==='1',
days:DAY_OPTIONS.includes(Number(params.get('days')))?Number(params.get('days')):defaultDays(),
prev:params.get('prev')==='1',
// 기온 고도 보정: 기본 꺼짐(원본 격자 값, 기상청 연직시계열과 같은 첫 화면. 12-22 사용자).
corr:params.get('corr')==='1',
show:null,
order:[],
yView:{},
scales:{},
ext:params.get('ext')!=='0',
// 극값 표시: ens(모델 종합 최고·평균·최저, 12-21 사용자), all(전체 값 없이) 또는 모델 하나. 옛 주소의 auto는 ens로.
extModel:!params.get('extm')||params.get('extm')==='auto'?'ens':params.get('extm'),
// 종합 값 글자 배치(12-21 사용자: 세 줄 쌓기). extl=line이면 「최고 / 평균 / 최저」 한 줄.
extLayout:params.get('extl')==='line'?'line':'stack',
zoom:null,
location:null,
series:[],
fit:null,
fitFile:null,
errors:[],
loadSeq:0,
pointSeq:0,
dem:null,
caches:{json:new Map(),grid:new Map(),point:new Map(),obs:new Map()}
};
const ui={};
state.show=initialShow();
state.order=initialOrder();

/* ---------- 자료 읽기 ---------- */

function dataBase(){
const base=params.get('base');
if(base){
try{
const url=new URL(base,location.href);
if(url.protocol==='https:' || url.origin===location.origin) return url.href.endsWith('/')?url.href:url.href+'/';
}
catch(error){}
}
return R2_BASE;
}

const WHOLE_FILE_MAX=64*1024*1024;
function httpStore(base){
const whole=new Map();
return {
sample:false,
async json(key,fresh){
const response=await fetch(base+key,{cache:fresh?'no-cache':'default'});
if(response.status===404 || response.status===403) return null;
if(!response.ok) throw new Error(`${key}: HTTP ${response.status}`);
return response.json();
},
async gzJson(key){
const response=await fetch(base+key,{cache:'no-cache'});
if(response.status===404 || response.status===403) return null;
if(!response.ok) throw new Error(`${key}: HTTP ${response.status}`);
const buffer=await response.arrayBuffer();
const bytes=new Uint8Array(buffer);
// 서버가 Content-Encoding으로 이미 풀어 준 경우도 있다.
if(bytes[0]!==0x1f || bytes[1]!==0x8b) return JSON.parse(new TextDecoder().decode(bytes));
const stream=new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
return JSON.parse(await new Response(stream).text());
},
async range(key,start,end){
if(whole.has(key)) return (await whole.get(key)).slice(start,end+1);
for(let tries=1;;tries++){
const control=new AbortController();
const response=await fetch(base+key,{headers:{Range:`bytes=${start}-${end}`},signal:control.signal});
if(response.status===206) return response.arrayBuffer();
if(response.status!==200) throw new Error(`${key}: HTTP ${response.status}`);
// 가끔 Range를 무시하고 파일 전체를 보낸다(12-22: 1.1 GB 지형자료가 열두 번에 한 번쯤). 큰 파일이면 바로 끊고 다시 묻는다.
if(Number(response.headers.get('content-length'))>WHOLE_FILE_MAX){
control.abort();
if(tries<3) continue;
throw new Error(`${key}: 부분 읽기 실패`);
}
// Range를 모르는 서버: 한 번 통째로 받아 두고 잘라 쓴다.
const body=response.arrayBuffer();
whole.set(key,body);
return (await body).slice(start,end+1);
}
}
};
}

function sampleStore(){
const objects=C.buildSample(Date.now());
return {
sample:true,
async json(key){
const value=objects.get(key);
return value===undefined?null:JSON.parse(JSON.stringify(value));
},
async gzJson(key){
const value=objects.get(key);
return value===undefined?null:JSON.parse(JSON.stringify(value));
},
async range(key,start,end){
const blob=objects.get(key);
if(!(blob instanceof ArrayBuffer)) throw new Error(`${key}: 없음`);
return blob.slice(start,end+1);
}
};
}

function cached(map,key,load){
if(!map.has(key)){
const promise=load().catch(error=>{map.delete(key);throw error;});
map.set(key,promise);
}
return map.get(key);
}

function loadJson(key){
return cached(state.caches.json,key,()=>state.store.json(key));
}

async function readHeader(key,parse,first,read){
const range=read||((start,end)=>state.store.range(key,start,end));
let prefix=await range(0,first-1);
let parsed=parse(prefix);
if(parsed.need){
prefix=await range(0,parsed.need-1);
parsed=parse(prefix);
}
if(!parsed.header) throw new Error(`${key}: 헤더를 읽지 못했습니다`);
return parsed;
}

function gridHeader(key){
return cached(state.caches.grid,key,()=>readHeader(key,C.parseGridHeader,65536));
}

async function demElevation(lat,lon){
const entry=state.index && state.index.dem;
if(!entry || !entry.key) return null;
if(!state.dem) state.dem=readHeader(entry.key,C.parseDemHeader,4096).catch(error=>{state.dem=null;throw error;});
const {header,dataOffset}=await state.dem;
const offset=C.demOffset(header,dataOffset,lat,lon);
if(offset===null) return null;
return {elevation:C.readInt16(await state.store.range(entry.key,offset,offset+1)),attribution:header.attribution||header.source||''};
}

/* 모아 둔 WeatherNext 3 사이클. 로그인이 확인되지 않으면 null이라 이 모델이 화면에 없다. */
async function wn3Cycles(){
try{
const {cycles}=await CDSPrivate.request('index.json',{timeout:5000});
return Object.fromEntries(Object.entries(cycles||{}).map(([cycle,entry])=>[cycle,{filled:360,grid:Boolean(entry.grid)}]));
}
catch(error){
state.wn3Login=Boolean(error.login) && CDSPrivate.isMember();
return null;
}
}

/* 로그인해서 읽는 한 지점. 기온·이슬점은 관측소 값으로 학습한 0.05° 예보라 고도 보정을 하지 않는다(격자 고도를 비워 둔다). */
async function wn3Point(cycle,location){
const entry=state.index.models[WN3].cycles[cycle];
if(hasPack(location)){
const pack=await cached(state.caches.json,`${WN3}/${cycle}`,()=>CDSPrivate.request(`${cycle}.json`));
const station=pack.stations && pack.stations[location.id];
if(station){
const values={};
C.FIELDS.forEach(field=>{values[field.name]=station[field.name]||[];});
return {...C.fromHourZero(pack.leads,values),grid:station.grid,coarse:station.grid_0p1};
}
}
location=placeOf(location);
if(!location) return {missing:'이 지점 자료 없음'};
if(!entry.grid) return {missing:'격자 보관 기간 지남'};
const read=(first,last)=>CDSPrivate.request(`${cycle}.bin`,{range:[first,last],read:'arrayBuffer'});
const {header,dataOffset}=await cached(state.caches.grid,`${WN3}/${cycle}`,()=>readHeader(cycle,C.parseGridHeader,65536,read));
if(!C.insideGrid(header,location.lat,location.lon)) return {missing:'격자 영역 밖'};
const chosen=C.selectPoint(header,location.lat,location.lon,location.elevation);
const range=C.pointRange(header,dataOffset,chosen.j,chosen.i);
const head=C.stationHeadPoint(header,dataOffset,location.lat,location.lon);
const point=(first,last)=>cached(state.caches.point,`${WN3}/${cycle}#${first}`,()=>read(first,last));
const [buffer,fine]=await Promise.all([point(range.start,range.end),head && point(head.start,head.end)]);
const values={...C.decodePoint(buffer,header),...(head?C.decodePoint(fine,head.header):{})};
const at=head||chosen;
return {...C.fromHourZero(header.leads,values),grid:{lat:at.lat,lon:at.lon,terrain_m:null},coarse:head?chosen:null};
}

async function readWeatherNext(base,location){
const point=await wn3Point(base.cycle,location);
if(point.missing) return {...base,...point};
return finish({...base,elevationHint:locationElevation(),attribution:WN3_NOTE,...point});
}

/* WeatherNext 3 한 지점. 읽지 못해도 다른 모델은 그대로 그린다. */
async function loadWeatherNext(cycle,location,role){
const base={model:WN3,cycle,role,info:infoOf(WN3)};
try{return await readWeatherNext(base,location);}
catch(error){return {...base,missing:error.login?'다시 로그인 필요':'자료를 읽지 못함'};}
}

/* 생산시각 앞을 그 모델의 앞선 초기장(+0h)으로 채운다(12-30 사용자). 하루 네 번(CMC는 두 번)의 값이라 강수·적설과
   아침최저·낮최고에는 넣지 않는다: 그 계산은 finish가 원래 리드로 해 둔 것(rain, snow, periodCache)을 쓴다. */
async function withAnalyses(series){
const entry=state.index.models[series.model].analysis;
if(!pastOn() || series.missing || series.role!=='current' || !entry || !series.grid) return series;
try{
const {header,dataOffset}=await cached(state.caches.grid,entry.key,()=>readHeader(entry.key,C.parseAnalysisHeader,8192));
const range=C.analysisRange(header,dataOffset,series.grid.lat,series.grid.lon);
if(!range) return series;
const buffer=await cached(state.caches.point,`${entry.key}#${range.start}`,()=>state.store.range(entry.key,range.start,range.end));
const {leads,values}=C.analysesBefore(buffer,header,series.cycle,LONG_PAST_HOURS+24);
const blank=leads.map(()=>null);
const past=derive({cycle:series.cycle,grid:series.grid,leads,values:Object.fromEntries(Object.keys(series.values).map(name=>[name,values[name]||blank]))});
['leads','times','speed','direction','rh','tw'].forEach(name=>{series[name]=[...past[name],...series[name]];});
// 이 모델에 없는 요소는 빈 목록 그대로 둔다.
Object.entries(series.values).forEach(([name,list])=>{if(list.length) series.values[name]=[...past.values[name],...list];});
}
catch(error){series.pastLost=error.message;}
return series;
}

/* 초기장 파일이 아직 없는 자료(샘플 등)에서는 고를 수 없다. */
function pastOn(){
return state.past && hasAnalyses();
}

function hasAnalyses(){
return state.models.some(model=>state.index.models[model].analysis);
}

/* 모델 값을 미리 뽑아 둔 지점 파일에 있는 지점인지. 방재(AWS) 지점은 없어서 위경도로 고른 곳처럼 격자에서 읽는다(12-31 사용자). */
function hasPack(location){
const station=location.type==='station'?state.stationById.get(location.id):null;
return Boolean(station) && !station.aws;
}

function placeOf(location){
if(location.type!=='station') return location;
const station=state.stationById.get(location.id);
return station?{type:'point',lat:station.lat,lon:station.lon,elevation:station.elevation_m}:null;
}

async function loadSeries(model,cycle,location,role){
if(model===WN3) return loadWeatherNext(cycle,location,role);
const entry=state.index.models[model].cycles[cycle];
const base={model,cycle,role,info:infoOf(model)};
if(hasPack(location)){
const pack=await loadJson(entry.stations);
if(!pack) throw new Error(`${entry.stations}: HTTP 404`);
const station=pack.stations && pack.stations[location.id];
if(station){
const values={};
C.FIELDS.forEach(field=>{values[field.name]=station[field.name]||[];});
return withAnalyses(finish({...base,leads:pack.leads,values,extremeStart:pack.extreme_start||null,grid:station.grid,attribution:pack.attribution}));
}
}
location=placeOf(location);
if(!location) return {...base,missing:'이 지점 자료 없음'};
const {header,dataOffset}=await gridHeader(entry.grid);
if(!C.insideGrid(header,location.lat,location.lon)) return {...base,missing:'격자 영역 밖'};
const chosen=C.selectPoint(header,location.lat,location.lon,location.elevation);
const range=C.pointRange(header,dataOffset,chosen.j,chosen.i);
const key=`${entry.grid}#${chosen.j},${chosen.i}`;
const buffer=await cached(state.caches.point,key,()=>state.store.range(entry.grid,range.start,range.end));
const {candidates,...grid}=chosen;
return withAnalyses(finish({...base,leads:header.leads,values:C.decodePoint(buffer,header),extremeStart:header.extreme_start||null,grid,
attribution:header.attribution,note:header.grid_note}));
}

/* 전 지점 관측 파일의 색인. 아직 없으면 null. */
function stationObsIndex(again){
const old=state.obsIndex;
if(old && !again && Date.now()-old.at<STATION_OBS_FRESH_MS) return old.read;
const read=state.store.json(STATION_OBS_KEY,true).catch(()=>{state.obsIndex=null;return null;});
state.obsIndex={at:Date.now(),read};
return read;
}

/* 한 지점의 정시 관측(지상·방재, 12-31 사용자). 파일이 없거나 이 지점이 없으면 null. */
async function hourlyObs(station,start,again){
const index=await stationObsIndex(again);
if(!index || !index.key) return null;
try{
const {header,dataOffset}=await cached(state.caches.obs,index.key,()=>readHeader(index.key,C.parseObsHeader,8192));
const range=C.obsRange(header,dataOffset,station.stn);
if(!range) return null;
return C.decodeObs(await cached(state.caches.obs,`${index.key}#${range.start}`,()=>state.store.range(index.key,range.start,range.end)),header,start);
}
catch(error){
// 매시 새 파일로 바뀌고 앞의 파일은 한 시간 뒤에 지워진다.
if(!again && /HTTP 404$/.test(error.message)) return hourlyObs(station,start,true);
throw error;
}
}

/* 지상 지점의 옛 관측 파일(ASOS 시간자료): 전 지점 파일을 읽지 못할 때만 쓴다. */
async function dailyObs(station,start){
const days=[];
for(let day=Math.floor(start/(24*HOUR))*24*HOUR;day<=Date.now();day+=24*HOUR) days.push(C.cycleKey(day).slice(0,8));
return C.obsSeries(await Promise.all(days.map(day=>cached(state.caches.obs,day,()=>state.store.gzJson(OBS_KEY(day)).catch(()=>null)))),station.stn);
}

/* 표시 기간(가장 이른 모델 사이클 ~ 지금)의 관측 */
async function loadObs(location,start){
const base={model:'obs',role:'current',obs:true,info:infoOf('obs')};
const station=location.type==='station'?state.stationById.get(location.id):null;
if(!station) return {...base,missing:'지점 관측만 표시'};
const sondes=C.SONDES[Number(station.stn)]?state.store.gzJson(SONDES_KEY).catch(()=>null):null;
let obs=await hourlyObs(station,start).catch(error=>{if(station.aws) throw error;return null;}) || (station.aws?null:await dailyObs(station,start));
if(!obs || !obs.times.length) return {...base,missing:'관측 자료 없음'};
obs=C.withSondes(obs,await sondes,station.stn,start);
const series={...base,times:obs.times,rn:obs.rn,rnd:obs.rnd,sdt:obs.sdt,snowKnown:obs.snowKnown,from:start,values:{t2m:obs.t2m,td2m:obs.td2m,mslp:obs.mslp,u10:obs.u10,v10:obs.v10,...obs.aloft}};
series.rh=obs.rh||series.times.map((time,k)=>C.relativeHumidity(obs.t2m[k],obs.td2m[k]));
const z=Number(station.elevation_m);
series.tw=series.times.map((time,k)=>C.wetBulb(obs.t2m[k],obs.td2m[k],C.stationPressure(obs.mslp[k],obs.t2m[k],Number.isFinite(z)?z:null)));
series.lastTime=obs.times[obs.times.length-1];
series.obsPeriods=await loadObsPeriods(station,start);
return series;
}

/* 관측 아침최저·낮최고(12-21 사용자): 기상청 일 기온 통계(sts_ta, KST 날짜 파일)의 MRNG_TMN·DYTM_TMX와 발생 시각.
   끝난 날만 있다. periodExtremes와 같은 모양 [{start,min:{value,time},max:{value,time}}]. */
async function loadObsPeriods(station,start){
const days=[];
for(let day=Math.floor((start+KST)/(24*HOUR))*24*HOUR;day<=Date.now()+KST;day+=24*HOUR) days.push(C.cycleKey(day).slice(0,8));
const files=await Promise.all(days.map(day=>cached(state.caches.obs,'tastat'+day,()=>state.store.gzJson(TASTAT_KEY(day)).catch(()=>null))));
const key=String(Number(station.stn));
const periods=[];
files.forEach((record,n)=>{
const row=record&&record.stations&&record.stations[key];
if(!row) return;
const columns=record.columns||[];
const get=name=>row[columns.indexOf(name)];
const dayStart=Date.UTC(Number(days[n].slice(0,4)),Number(days[n].slice(4,6))-1,Number(days[n].slice(6,8)))-KST;
const at=hhmm=>typeof hhmm==='string'&&/^\d{4}$/.test(hhmm)?dayStart+(Number(hhmm.slice(0,2))*60+Number(hhmm.slice(2)))*60000:null;
const mark=(value,time)=>Number.isFinite(value)&&time!==null?{value,time}:null;
const entry={start:dayStart,min:mark(get('mrng_tmn'),at(get('mrng_time'))),max:mark(get('dytm_tmx'),at(get('dytm_time')))};
if(entry.min||entry.max) periods.push(entry);
});
return periods;
}

/* 시각과, 원래 값에서 계산하는 풍속·풍향·습도·습구온도 */
function derive(series){
const start=C.cycleTime(series.cycle);
series.times=series.leads.map(lead=>start+lead*HOUR);
series.speed=series.leads.map((lead,k)=>C.windSpeed(series.values.u10[k],series.values.v10[k]));
series.direction=series.leads.map((lead,k)=>C.windDirection(series.values.u10[k],series.values.v10[k]));
// 상대습도는 모델 격자의 기온·이슬점 그대로로 계산한다(고도 보정은 기온에만 하므로 습도에 섞지 않는다).
series.rh=series.leads.map((lead,k)=>C.relativeHumidity(series.values.t2m[k],series.values.td2m[k]));
// 격자 고도를 모르는 모델(WeatherNext 3)은 기압 환산에만 지점 고도를 쓴다.
const hint=series.elevationHint===null || series.elevationHint===undefined || series.elevationHint===''?NaN:Number(series.elevationHint);
const z=series.grid&&Number.isFinite(series.grid.terrain_m)?series.grid.terrain_m:Number.isFinite(hint)?hint:null;
series.tw=series.leads.map((lead,k)=>{
const t=series.values.t2m[k];
return C.wetBulb(t,series.values.td2m[k],C.stationPressure(series.values.mslp[k],t,z));
});
return series;
}

function finish(series){
derive(series);
// 초기장을 앞에 붙여도 바뀌지 않는 것: 예보 시작 시각, 강수·적설과 ▲▼의 재료
series.begin=series.times[0];
series.rain={leads:series.leads,values:series.values.precip};
series.periodCache=C.periodExtremes(series.cycle,series.leads,series.extremeStart,
series.values.tmax,series.values.tmin,series.values.t2m);
series.snow=C.snowWindows(series.cycle,series.leads,series.values.precip,series.values.t2m,series.values.td2m,series.values.t850);
let last=null;
series.leads.forEach((lead,k)=>{if(series.values.t2m[k]!==null && series.values.t2m[k]!==undefined) last=lead;});
series.lastLead=last;
return series;
}

/* ---------- 고도 보정 ---------- */

function locationElevation(){
const loc=state.location;
if(!loc) return null;
if(loc.type==='station'){
const station=state.stationById.get(loc.id);
return station?station.elevation_m:null;
}
return loc.elevation;
}

/* 체크박스를 켰을 때 이 모델의 지상기온에 더할 값(°C). 끄거나 관측이거나 고도를 모르면 0. */
function correctionOf(series){
if(!state.corr || series.obs) return 0;
return C.heightCorrection(series.grid&&series.grid.terrain_m,locationElevation())||0;
}

/* ---------- 아침 최저·낮 최고 ---------- */

/* KST 하루마다 아침 최저(03:01~09:00)·낮 최고(09:01~18:00). 자료가 없으면 빈 목록. */
function periodsOf(series){
if(series.obs) return series.obsPeriods||[];
return C.shiftPeriods(series.periodCache,correctionOf(series));
}

function pairAt(series,k){
return C.correctedPair(series.values.t2m[k],series.values.td2m[k],correctionOf(series));
}

/* ---------- 형식 ---------- */

function pad(value){return String(value).padStart(2,'0');}

function kstParts(time){
const d=new Date(time+KST);
return {y:d.getUTCFullYear(),m:d.getUTCMonth()+1,d:d.getUTCDate(),h:d.getUTCHours(),w:d.getUTCDay()};
}

/* 2026.12.27. 15KST */
function formatKst(time){
const p=kstParts(time);
return `${p.y}.${pad(p.m)}.${pad(p.d)}. ${pad(p.h)}KST`;
}

/* 2026.12.07. 00UTC */
function formatCycle(cycle){
return `${cycle.slice(0,4)}.${cycle.slice(4,6)}.${cycle.slice(6,8)}. ${cycle.slice(8,10)}UTC`;
}

/* 반올림해 -0.0이 되는 값은 0.0으로(12-19 사용자) */
function noNegativeZero(text){
return /^-0(\.0+)?$/.test(text)?text.slice(1):text;
}

function fixed(value,digits){
return value===null || value===undefined || !Number.isFinite(value)?'-':noNegativeZero(value.toFixed(digits));
}

/* 해발고도: 메타정보 값을 소수 둘째 자리까지 그대로(772.43m, 85.8m) */
function escapeHtml(text){
return String(text).replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
}

function compass(direction){
if(direction===null) return '';
const names=['북','북북동','북동','동북동','동','동남동','남동','남남동','남','남남서','남서','서남서','서','서북서','북서','북북서'];
return names[Math.round(direction/22.5)%16];
}

/* ---------- 화면 골격 ---------- */

function el(tag,attrs,children){
const node=document.createElement(tag);
Object.entries(attrs||{}).forEach(([key,value])=>{
if(value===undefined || value===null || value===false) return;
if(key==='text') node.textContent=value;
else if(key==='className') node.className=value;
else if(key.startsWith('on')) node.addEventListener(key.slice(2),value);
else node.setAttribute(key,value===true?'':value);
});
(children||[]).forEach(child=>child && node.appendChild(child));
return node;
}

/* 겉은 글자, 누르면 기기의 원래 선택창이 뜬다. 값을 코드로 바꾼 뒤에는 syncPicks()로 글자를 맞춘다. */
const picks=[];
function pick(select,format){
const value=el('span',{className:'mg-pick-value'});
const sync=()=>{const option=select.options[select.selectedIndex];value.textContent=option?(format?format(option):option.textContent):'';};
select.addEventListener('change',()=>setTimeout(sync));
picks.push(sync);
return el('label',{className:'mg-pick'},[value,select]);
}

function syncPicks(){
picks.forEach(sync=>sync());
}

function cell(label,child,name){
return el('div',{className:`mg-cell ${name}`},[el('span',{className:'mg-label',text:label}),child]);
}

// 설정 줄에서만 쓰는 짧은 이름. 그래프 제목은 그대로 둔다.
const SHORT_TITLES={t2m:'기온',rh:'습도',td2m:'이슬점',tw:'습구온도',wind10:'바람',precip:'강수',snow:'적설'};
const ELEMENT_ROWS=[['지상',['t2m','rh','td2m','tw','wind10','mslp','precip','snow']],['고층',['z500','t700','t850','wind850','t925','wind925']]];

function optionGroup(name,children){
return el('div',{className:'mg-group'},[el('span',{className:'mg-group-name',text:name}),el('div',{className:'mg-group-list'},children)]);
}

/* 휴대폰에서만 보이는 단추. 접으면 지점·예보기간·모델만, 펼치면 설정이 화면을 채운다. */
function foldButton(){
const button=el('button',{type:'button',className:'mg-fold','aria-expanded':'false',text:'설정',onclick:()=>{
const open=button.closest('.mg-sheet').classList.toggle('open');
button.setAttribute('aria-expanded',String(open));
button.textContent=open?'닫기':'설정';
if(!open) window.dispatchEvent(new Event('resize'));
}});
return button;
}

function buildShell(){
const root=document.getElementById('meteogramApp');
ui.station=window.MeteogramStations.create({stations:()=>state.stations,current:()=>state.location,
office:group=>{const head=state.stationById.get(group);return head?C.officeName(head.name):'기타';},
onStation:id=>setLocation({type:'station',id})});
// 「보기」 단추 없이 Enter를 누르거나 세 칸을 벗어나면 적용한다(12-22 사용자).
const pointInput=(label,attrs,oninput)=>el('input',{type:'number',step:'any',inputmode:'decimal','aria-label':label,title:'Enter를 누르거나 칸 밖을 누르면 적용',...attrs,
oninput:()=>{oninput();state.pointSeq++;ui.triedPoint=null;}});
ui.lat=pointInput('위도',{min:C.BOX.south,max:C.BOX.north,placeholder:'위도'},clearAutoElevation);
ui.lon=pointInput('경도',{min:C.BOX.west,max:C.BOX.east,placeholder:'경도'},clearAutoElevation);
ui.elev=pointInput('해발고도(m)',{placeholder:'자동'},()=>{ui.elev.dataset.auto='';});
const pointForm=el('div',{className:'mg-point',role:'group','aria-label':'위경도로 보기',
onkeydown:event=>{if(event.key==='Enter'){event.preventDefault();applyPoint();}},
// 세 칸 사이를 옮겨 다니거나 다른 창에 다녀오는 동안에는 아직 적용하지 않는다(초점은 칸에 남아 있다).
onfocusout:()=>setTimeout(()=>{if(!pointForm.contains(document.activeElement)) applyPoint();})},[
cell('위도(°N)',ui.lat,'mg-coord'),cell('경도(°E)',ui.lon,'mg-coord'),cell('해발고도(m)',ui.elev,'mg-elev')]);
ui.cycle=el('select',{'aria-label':'자료생산시각',onchange:()=>{
if(ui.cycle.value===MIXED) return;
state.target=ui.cycle.value;
state.picks.clear();
fillCycles();
reload();
}});
// 예보기간(시간축 길이). 12-22 사용자: 라디오 버튼에서 드롭다운으로.
ui.days=el('select',{'aria-label':'예보기간',onchange:()=>{
state.days=Number(ui.days.value);
syncUrl();
renderCharts();
}},DAY_OPTIONS.map(day=>el('option',{value:day,text:DAY_NAMES[day],selected:day===state.days})));
const elementBox=id=>{
const element=ELEMENTS.find(item=>item.id===id);
const box=el('input',{type:'checkbox',checked:state.show.has(id),onchange:()=>{
if(box.checked) state.show.add(id); else state.show.delete(id);
try{localStorage.setItem(SHOW_STORE,JSON.stringify([...state.show]));}catch(error){}
syncUrl();
renderCharts();
}});
return el('label',{className:'mg-check'},[box,el('span',{text:SHORT_TITLES[id]||element.title.replace('hPa','')})]);
};
ui.prev=el('input',{type:'checkbox',checked:state.prev,onchange:()=>{state.prev=ui.prev.checked;reload();}});
ui.prevLabel=el('label',{className:'mg-check',title:'모델을 하나만 켠 상태에서 그 모델의 앞선 사이클 예보를 겹쳐 보입니다. 오래된 사이클일수록 연하게 그립니다.'},[ui.prev,el('span',{text:'직전 사이클 겹쳐 보기'})]);
ui.past=el('input',{type:'checkbox',checked:state.past,onchange:()=>{state.past=ui.past.checked;reload();}});
ui.pastLabel=el('label',{className:'mg-check',hidden:true,title:'생산시각 앞 3일을 관측과 각 모델의 앞선 초기장(+0h)으로 채웁니다. 초기장은 6시간(CMC는 12시간) 간격이라 강수·적설과 아침최저·낮최고에는 쓰지 않습니다. 관측은 6시간 강수·적설도 보이고, 누적은 예보 시작부터 쌓습니다.'},[ui.past,el('span',{text:'지난 3일'})]);
ui.corr=el('input',{type:'checkbox',checked:state.corr,onchange:()=>{state.corr=ui.corr.checked;syncUrl();renderAll();}});
ui.ext=el('input',{type:'checkbox',checked:state.ext,onchange:()=>{state.ext=ui.ext.checked;syncUrl();renderAll();}});
ui.extModel=el('select',{'aria-label':'극값 표시 모델',onchange:()=>{state.extModel=ui.extModel.value;syncUrl();renderCharts();}});
ui.extModelField=pick(ui.extModel);
ui.orderReset=el('button',{type:'button',className:'mg-button',text:'순서 처음대로',hidden:true,onclick:()=>setOrder(ELEMENTS.map(element=>element.id))});
ui.zoomReset=el('button',{type:'button',className:'mg-button',text:'세로 확대 해제',hidden:true,onclick:resetZoom});
// 모델 카드: 모델 켜고 끄기 버튼이면서 그 모델의 사이클·선택 격자를 보여 준다.
ui.gridCards=el('div',{className:'mg-grid-cards',role:'group','aria-label':'모델',onchange:event=>{
const model=event.target.dataset.cycleOf;
if(model) pickCycle(model,event.target.value);
},onclick:event=>{
const all=event.target.closest('[data-all]');
if(all){
if(all.dataset.all==='on') state.off.clear(); else cardModels().forEach(model=>state.off.add(model));
modelsChanged();
return;
}
const card=event.target.closest('[data-model]');
if(!card) return;
const model=card.dataset.model;
if(state.off.has(model)) state.off.delete(model); else state.off.add(model);
modelsChanged();
}});
ui.status=el('div',{className:'mg-status',role:'status'});
// PC는 오른쪽 위 링크 앞에 글자와 함께, 휴대폰은 「설정」 옆에 아이콘만(12-31 사용자).
ui.refresh=['mg-link mg-refresh','mg-refresh mg-phone'].map((className,phone)=>{
const button=el('button',{type:'button',className,'aria-label':'새로고침',title:'새 자료 읽기',onclick:refresh});
button.innerHTML='<svg viewBox="0 0 18 18" width="18" height="18" aria-hidden="true"><path d="M14.6 7.2A6 6 0 1 0 15 9.6M14.9 3.4v3.9H11"/></svg>'+(phone?'':'<span>새로고침</span>');
return button;
});
ui.axis=el('div',{className:'mg-axis'});
ui.charts=el('div',{className:'mg-charts'});
ui.tooltip=el('div',{className:'mg-tooltip',hidden:true});
ui.footer=el('footer',{className:'mg-footer'});
ui.notice=el('div',{className:'mg-notice',hidden:true});
const corrLabel=el('label',{className:'mg-check',title:'모델 격자 고도와 지점 고도의 차이만큼 100 m에 0.65 °C로 지상기온과 아침최저·낮최고를 보정합니다. 끄면 모델 격자 값 그대로입니다.'},[ui.corr,el('span',{text:'기온 고도 보정'})]);
const extLabel=el('label',{className:'mg-check',title:'하루(KST)마다 아침 최저기온(03:01~09:00)을 ▼, 낮 최고기온(09:01~18:00)을 ▲로 기온 그래프에 찍습니다. 모델을 하나만 켜면 값도 적습니다. AIFS·AIGFS는 구간 극값이 없어 시간별 값에서만 고릅니다.'},[ui.ext,el('span',{text:'아침최저·낮최고'})]);
// 작은 지도: 지점을 누르면 그 지점, 빈 곳을 누르면 그 위경도(고도는 지형자료에서)로.
ui.map=window.MeteogramMap.create({box:()=>(state.index&&state.index.box)||C.BOX,stations:()=>state.stations,current:()=>state.location,
anchor:ui.station.button,onOpen:()=>ui.station.hide(),
onStation:id=>setLocation({type:'station',id}),
onPoint:(lat,lon)=>{
ui.lat.value=lat;
ui.lon.value=lon;
ui.elev.value='';
ui.elev.dataset.auto='';
ui.triedPoint=pointValues().join();
submitPoint();
}});
ui.station.addTool(ui.map.button);
ui.scroller=el('div',{className:'mg-scroll'},[ui.axis,ui.charts,ui.tooltip,
el('details',{className:'mg-help'},[el('summary',{text:'도움말 · 자료 출처'}),ui.footer])]);
root.replaceChildren(
el('div',{className:'mg-sheet'},[
el('div',{className:'mg-head'},[
el('div',{className:'mg-cell mg-title'},[
el('div',{},[el('h1',{text:'주간예보가이던스'}),el('span',{className:'mg-sub',text:'Forecast Meteogram'})]),
el('a',{className:'mg-link mg-phone',href:'index.html',text:'일기도'}),el('a',{className:'mg-link mg-phone',href:'verify.html',text:'종합검증'}),ui.refresh[1],foldButton()]),
cell('자료생산시각',pick(ui.cycle),'mg-cyc'),cell('예보기간',pick(ui.days),'mg-days'),
cell('지점',ui.station.button,'mg-stn'),pointForm,
el('nav',{className:'mg-links'},[ui.refresh[0],...[['./','일기도'],['verify.html','종합검증']].map(([href,text])=>
el('a',{className:'mg-link',href,target:'_blank',rel:'noopener',title:'새 창으로 열기'},[el('span',{text}),el('i',{'aria-hidden':'true',text:'↗'})]))])]),
ui.gridCards,
el('div',{className:'mg-opts'},[
...ELEMENT_ROWS.map(([name,ids])=>optionGroup(name,ids.map(elementBox))),
optionGroup('표시',[extLabel,ui.extModelField,corrLabel,ui.pastLabel,ui.prevLabel,ui.orderReset,ui.zoomReset]),
el('span',{className:'mg-wheel-note',text:'Y축 조절: Shift + 휠'})])
]),
ui.notice,ui.status,
el('section',{className:'mg-chart-wrap'},[ui.scroller]),ui.map.panel,ui.station.panel);
bindZoom(ui.charts);
ui.charts.addEventListener('click',event=>{
const button=event.target.closest('[data-move]');
if(button) movePanel(button);
});
// 창 크기뿐 아니라 세로 스크롤바가 생겨 폭이 줄 때도 다시 그린다(그래프가 가로로 넘치지 않게).
let resizeTimer=null;
let lastWidth=0;
const redraw=()=>{clearTimeout(resizeTimer);resizeTimer=setTimeout(()=>{
const width=ui.charts.clientWidth;
if(width && width!==lastWidth){lastWidth=width;renderCharts();}
},120);};
if(window.ResizeObserver) new ResizeObserver(redraw).observe(ui.charts);
else window.addEventListener('resize',redraw);
}

/* 모델을 켜거나 끈 뒤: 직전 사이클 겹침은 모델 하나일 때만 쓰므로 켜져 있으면 다시 읽는다. */
function modelsChanged(){
syncUrl();
if(state.prev) reload(); else renderAll();
}

function clearAutoElevation(){
if(ui.elev.dataset.auto){
ui.elev.value='';
ui.elev.dataset.auto='';
}
}

/* 지점 칸의 글자. 작은 제목에 지상, 방재, 항공 가운데 무엇인지 적는다(12-31 사용자). */
function showPlace(){
ui.station.refresh();
const now=state.location,station=now && now.type==='station'?state.stationById.get(now.id):null;
ui.station.button.closest('.mg-cell').querySelector('.mg-label').textContent=station?`지점(${window.MeteogramStations.kindOf(station)})`:'지점';
}

/* 지상(SFC)과 방재(AWS) 지점(12-31 사용자). 방재 지점 목록은 관측 색인이 가리키며, 읽지 못하면 지상 지점만 보인다. */
function setStations(surface,every){
state.stations=window.MeteogramStations.mergeStations(surface,every).filter(station=>C.insideBox(station.lat,station.lon,state.index.box))
.map(station=>C.SONDES[Number(station.stn)]?{...station,aloft:true}:station);
state.stationById=new Map(state.stations.map(station=>[station.id,station]));
showPlace();
ui.map.refresh();
}

async function everyStation(){
const index=await stationObsIndex(),file=index&&index.stations?await state.store.json(index.stations).catch(()=>null):null;
return file&&file.stations||[];
}

function fillCycles(){
const cycles=new Set();
state.models.forEach(model=>Object.entries(state.index.models[model].cycles||{}).forEach(([cycle,entry])=>{
if(Number(entry.filled)>0) cycles.add(cycle);
}));
const sorted=[...cycles].sort().reverse();
if(state.target && !cycles.has(state.target)) state.target='';
// 보관 기간이 지나 없어진 사이클을 고른 모델은 위의 자료생산시각을 따르게 한다.
[...state.picks].forEach(([model,cycle])=>{
const record=state.index.models[model];
if(record && cycle!=='latest' && !C.chooseCycle(record,cycle).cycle) state.picks.delete(model);
});
const mixed=state.models.some(model=>state.picks.has(model));
ui.pastLabel.hidden=!hasAnalyses();
ui.cycle.replaceChildren(...(mixed?[el('option',{value:MIXED,text:'모델별 지정',selected:true})]:[]),el('option',{value:'',text:'최신(모델별)'}),
...sorted.map(cycle=>el('option',{value:cycle,text:formatCycle(cycle),selected:!mixed && cycle===state.target})));
}

/* 그 모델에 쓸 생산시각. 빈 글자는 최신. */
function targetOf(model){
const own=state.picks.get(model);
return own===undefined?state.target:own==='latest'?'':own;
}

/* 모델 카드에서 그 모델의 생산시각만 바꾼다. 나머지 모델은 그대로 둔다. */
function pickCycle(model,value){
if(value===(state.target||'latest')) state.picks.delete(model); else state.picks.set(model,value);
fillCycles();
reload();
}

/* ---------- 위치 ---------- */

function setLocation(location){
state.pointSeq++;
state.location=location;
showPlace();
fillPoint();
ui.map.refresh();
reload();
}

/* 위도·경도·고도 칸에 지금 위치의 값을 채운다(12-19 사용자). 위경도를 고치면 고도는 비워 지형자료로 다시 읽는다. */
function fillPoint(){
const location=state.location;
if(location.type==='station'){
const station=state.stationById.get(location.id);
ui.lat.value=station?station.lat.toFixed(5):'';
ui.lon.value=station?station.lon.toFixed(5):'';
ui.elev.value=station&&Number.isFinite(Number(station.elevation_m))?Number(Number(station.elevation_m).toFixed(2)):'';
ui.elev.dataset.auto=ui.elev.value===''?'':'1';
}
else{
ui.lat.value=location.lat;
ui.lon.value=location.lon;
ui.elev.value=location.elevation===null?'':location.elevation;
ui.elev.dataset.auto=location.elevationSource==='dem'?'1':'';
}
ui.shownPoint=pointValues();
ui.triedPoint=ui.shownPoint.join();
}

function pointValues(){
return [ui.lat,ui.lon,ui.elev].map(input=>input.value===''?'':Number(input.value));
}

/* 칸의 값이 바뀐 때만 그 위치로 옮긴다. 고쳤다가 원래대로 돌려놓으면 지금 위치(지점)를 그대로 둔다. */
function applyPoint(){
const values=pointValues(),shown=ui.shownPoint||[];
if(values.join()===ui.triedPoint) return;
const samePlace=state.location && values[0]===shown[0] && values[1]===shown[1];
if(samePlace && (values[2]===shown[2] || (values[2]==='' && state.location.elevationSource!=='user'))){
fillPoint();
showStatus('');
return;
}
ui.triedPoint=values.join();
submitPoint();
}

async function submitPoint(){
const lat=Number(ui.lat.value),lon=Number(ui.lon.value);
if(ui.lat.value==='' || ui.lon.value==='' || !C.insideBox(lat,lon,state.index&&state.index.box)){
const box=(state.index&&state.index.box)||C.BOX;
showStatus(`위경도는 북위 ${box.south}~${box.north}°, 동경 ${box.west}~${box.east}° 안이어야 합니다.`,true);
return;
}
const seq=++state.pointSeq;
let elevation=ui.elev.value===''?null:Number(ui.elev.value);
let source=elevation===null?'none':(ui.elev.dataset.auto?'dem':'user');
if(elevation===null){
try{
showStatus('지형 고도를 읽는 중…');
const dem=await demElevation(lat,lon);
if(dem){
elevation=dem.elevation;
source='dem';
state.demAttribution=dem.attribution;
}
}
catch(error){
showStatus(`지형 고도를 읽지 못했습니다(${error.message}). 고도 없이 육지 최근접 격자를 씁니다.`,true);
}
}
// 고도를 읽는 사이에 다른 지점을 고르거나 칸을 다시 고쳤으면 그만둔다.
if(seq!==state.pointSeq) return;
setLocation({type:'point',lat:Math.round(lat*1e5)/1e5,lon:Math.round(lon*1e5)/1e5,elevation,elevationSource:source});
}

function syncUrl(){
const next=new URLSearchParams();
['sample','base'].forEach(key=>{if(params.has(key)) next.set(key,params.get(key));});
const loc=state.location;
if(loc && loc.type==='station') next.set('stn',loc.id);
if(loc && loc.type==='point'){
next.set('lat',loc.lat);
next.set('lon',loc.lon);
if(loc.elevationSource==='user') next.set('elev',loc.elevation);
}
if(state.target) next.set('cycle',state.target);
if(state.picks.size) next.set('cycles',C.formatPicks(state.picks));
if(state.off.size) next.set('off',[...state.off].join(','));
if(state.days!==defaultDays()) next.set('days',state.days);
const defaults=ELEMENTS.filter(element=>element.on).map(element=>element.id).join(',');
const shown=ELEMENTS.filter(element=>state.show.has(element.id)).map(element=>element.id).join(',');
if(shown!==defaults) next.set('show',shown);
if(orderChanged()) next.set('order',state.order.join(','));
if(state.prev) next.set('prev','1');
if(state.past) next.set('past','1');
if(state.corr) next.set('corr','1');
if(!state.ext) next.set('ext','0');
if(state.extModel!=='ens') next.set('extm',state.extModel);
if(state.extLayout!=='stack') next.set('extl',state.extLayout);
const query=next.toString();
history.replaceState(null,'',location.pathname+(query?'?'+query:''));
}

/* ---------- 읽기와 그리기 ---------- */

function showStatus(text,error){
ui.status.textContent=text||'';
ui.status.classList.toggle('error',Boolean(error));
}

/* 페이지를 연 뒤 생산이 이어져 색인의 파일이 새 파일로 바뀌었을 때(HTTP 404) 색인을 다시 읽는다. */
async function refreshIndex(){
const index=await state.store.json(INDEX_KEY,true);
if(!index || !index.models) return false;
if(state.index.models[WN3]) index.models[WN3]=state.index.models[WN3];
state.index=index;
fillCycles();
return true;
}

/* 새로고침 단추(12-31 사용자): 화면 설정은 그대로 두고 새 자료만 읽는다. 다 읽은 뒤 한 번에 바꿔 그려 깜빡이지 않는다. */
async function refresh(){
if(!state.index){location.reload();return;}
if(state.refreshing) return;
const busy=on=>{state.refreshing=on;ui.refresh.forEach(button=>button.classList.toggle('busy',on));};
busy(true);
const turned=new Promise(resolve=>setTimeout(resolve,700));   // 금방 끝나도 한 바퀴는 돈다
try{
const [read,own]=await Promise.all([refreshIndex(),state.index.models[WN3]?wn3Cycles():null]);
if(!read) throw new Error('자료 색인이 없습니다');
if(own){
state.index.models[WN3]={cycles:own};
fillCycles();
}
state.obsIndex=null;
state.caches.obs.clear();
state.fit=null;
await reload(false,true);
}
catch(error){
showStatus(`새로고침하지 못했습니다: ${error.message}`,true);
}
await turned;
busy(false);
}

async function reload(retried,quiet){
syncUrl();
syncPicks();
const loc=state.location;
if(!loc){
state.series=[];
renderAll();
state.fitFile=null;
renderFit();
return;
}
const seq=++state.loadSeq;
if(!quiet) showStatus('자료를 읽는 중…');
const jobs=[];
const missingCycle=[];
const active=state.models.filter(model=>!state.off.has(model));
state.models.forEach(model=>{
const record=state.index.models[model];
const target=targetOf(model),choice=C.chooseCycle(record,target);
if(!choice.cycle){
// 자료생산시각을 정했는데 이 모델에 그 사이클이 없으면 옛 사이클로 대신하지 않는다.
if(target) missingCycle.push({model,role:'current',info:infoOf(model),missing:`${formatCycle(target)} 없음`});
else if(model===WN3) missingCycle.push({model,role:'current',info:infoOf(model),missing:'자료 없음'});
return;
}
jobs.push(loadSeries(model,choice.cycle,loc,'current'));
// 직전 사이클 겹쳐 보기는 모델 하나만 켠 상태에서(오래된 사이클일수록 연하게).
if(state.prev && active.length===1 && active[0]===model){
C.previousCycles(record,choice.cycle,PREV_CYCLES).forEach((cycle,index)=>{
jobs.push(loadSeries(model,cycle,loc,'previous').then(series=>({...series,age:index+1})));
});
}
});
const results=await Promise.allSettled(jobs);
if(seq!==state.loadSeq) return;
if(retried!==true && results.some(result=>/HTTP 404$/.test(result.status==='rejected'?result.reason&&result.reason.message:result.value.pastLost))
&& await refreshIndex().catch(()=>false)){
if(seq===state.loadSeq) return reload(true,quiet);
return;
}
state.series=[...missingCycle];
state.errors=[];
results.forEach(result=>{
if(result.status==='fulfilled') state.series.push(result.value);
else state.errors.push(result.reason&&result.reason.message||String(result.reason));
});
// 관측은 모델이 그려진 뒤 이어 붙인다(관측 파일이 늦어도 예보가 먼저 보이게).
const starts=state.series.filter(s=>!s.missing&&s.times&&s.times.length&&s.role==='current').map(s=>s.begin);
if(starts.length){
if(!quiet){
renderAll();
trackView(loc);
}
try{
const obs=await loadObs(loc,Math.min(...starts)-pastHours()*HOUR);
if(seq!==state.loadSeq) return;
state.series.push(obs);
}
catch(error){
state.series.push({model:'obs',role:'current',obs:true,info:infoOf('obs'),missing:'관측을 읽지 못함'});
}
}
const failed=state.errors.length?`읽기 실패 ${state.errors.length}건: ${state.errors[0]}`:'';
showStatus(failed,Boolean(failed));
renderAll();
loadFit();
}

/* 이용 통계(통계 페이지의 「주간예보가이던스」): 지점이나 자료생산시각이 바뀌어 그래프가 그려질 때 한 번.
   모델 켜고 끄기, 예보기간, 요소는 세지 않는다. 사용자 지점의 위경도는 연속 중복을 거르는 데만 쓰고 보내지 않는다. */
function trackView(loc){
if(state.store.sample || dataBase()!==R2_BASE || !window.CDSAnalytics) return;
const cycle=state.series.filter(s=>s.role==='current' && !s.obs && !s.missing && s.model!==WN3).map(s=>s.cycle).sort().pop();
if(!cycle) return;
const station=loc.type==='station'?state.stationById.get(loc.id):null;
try{
window.CDSAnalytics.trackGuidanceView({
analytics_key:station?station.id:`${loc.lat},${loc.lon}`,
station_id:station?station.id:'',
station_label:station?`${pad(station.stn).padStart(3,'0')} ${station.name}`:'',
run_utc:new Date(C.cycleTime(cycle)).toISOString()
});
}
catch(error){}
}

/* ---------- 이 지점에서 최근 예측력이 높은 모델(12-22 사용자) ---------- */

/* 그래프를 다 그린 뒤 한 번만 읽는다(첫 화면을 늦추지 않게). 읽지 못하면 비워 둔다.
   WeatherNext 3을 켠 브라우저에서만 이 모델까지 넣은 순위를 쓴다(12-22 사용자). 다른 화면에는 없는 모델 이름이라 나오지 않는다. */
async function loadFit(){
if(!state.fit){
const read=key=>state.store.json(key,true).catch(()=>null);
state.fit=Promise.all([read(FIT_KEY),state.index.models[WN3]?read(FIT_WN3_KEY):null]).then(([file,guest])=>C.fitWithGuest(file,guest));
}
const file=await state.fit;
if(!file) state.fit=null;
state.fitFile=file;
renderFit();
}

/* 그래프 제목 줄 오른쪽 끝의 「최근 예측력 높음 ━ ICON  ━ ECMWF」(12-22 사용자). 1~3일 예보 기준이라는 설명은 마우스를 올리면 나온다. 1위 하나만 적고, 2위와 차이가
   뚜렷하지 않을 때만 둘을 적는다. 순위가 없는 요소는 비우고, 모으는 동안에는 지상기온에만 시작 날짜를 적는다.
   제목과 겹치지 않게 남은 폭(room)에 맞는 가장 긴 문구를 고른다. */
function fitText(element,room,compact){
const key=FIT_ELEMENTS[element.id];
const loc=state.location;
if(!key || !loc || !hasPack(loc)) return '';   // 방재(AWS) 지점은 검증하지 않는다
const group=(C.stationFit(state.fitFile,loc.id,state.corr)||[]).find(item=>item.key===FIT_GROUP);
if(!group) return '';
const fits=text=>textWidth(text)<=room;
if(!group.ready){
if(element.id!=='t2m' || !group.readyOn) return '';
const date=`${Number(group.readyOn.slice(4,6))}월 ${Number(group.readyOn.slice(6,8))}일쯤부터`;
const text=[`최근 예측력 높은 모델은 ${date}`,`최근 예측력 ${date}`].find(fits);
return text?`<tspan class="mg-unit">${text}</tspan>`:'';
}
const item=group.elements[key];
if(!item || !item.best) return '';
const models=[item.best,item.second].filter(Boolean).map(infoOf).map(info=>({color:info.color,name:compact?info.short:info.name}));
const names=models.map(model=>`   ━ ${model.name}`).join('');
const label=['최근 예측력 높음','예측력 높음'].find(text=>fits(text+names))||'';
return `<title>1~3일 예보를 최근 30일 관측과 비교한 결과</title>${label}`+
models.map(model=>` <tspan dx="6" style="fill:${model.color}">━</tspan> ${escapeHtml(model.name)}`).join('');
}

/* 11px 글자의 대략적인 폭(px): 한글·기호 10.5, 빈칸·구두점 3.5, 그 밖은 7 */
function textWidth(text){
return [...text].reduce((sum,ch)=>sum+(ch.charCodeAt(0)>0x2000?10.5:' ()/,·'.includes(ch)?3.5:7),0);
}

/* 순위 파일은 그래프보다 늦게 오므로 제목 줄만 채운다. */
function renderFit(){
ui.charts.querySelectorAll('.mg-fit').forEach(node=>{
const element=ELEMENTS.find(item=>item.id===node.dataset.fit);
node.innerHTML=fitText(element,Number(node.dataset.room),node.dataset.compact==='1');
});
}

/* 극값(▲▼ 와 값)을 보일 모델. 하나만 켜면 그 모델, 여러 개면 「모델 종합」(켜진 모델들의 날별 최고·평균·최저,
   12-21 사용자)이 기본이고, 「전체」는 모두 값 없이, 모델을 고르면 그 모델만. */
function extremeTarget(list){
const models=list.filter(s=>!s.obs && s.role==='current');
if(models.length===1) return {models:new Set([models[0].model]),labels:true};
if(state.extModel==='all') return {models:new Set(models.map(s=>s.model)),labels:false};
if(state.extModel==='ens'){
return {models:new Set(),labels:true,ensemble:C.ensembleExtremes(models.map(s=>periodsOf(s)))};
}
const chosen=models.find(s=>s.model===state.extModel);
return {models:new Set(chosen?[chosen.model]:[]),labels:true};
}

function fillExtModel(){
const models=orderSeries(visibleSeries()).filter(s=>!s.obs && s.role==='current').map(s=>s.model);
ui.extModelField.hidden=models.length<2;
const options=[['ens','모델 종합(최고·평균·최저)'],['all','전체(값 없이)'],...models.map(model=>[model,infoOf(model).name])];
if(state.extModel!=='ens' && state.extModel!=='all' && !models.includes(state.extModel)) state.extModel='ens';
ui.extModel.replaceChildren(...options.map(([value,text])=>el('option',{value,text,selected:value===state.extModel})));
}

function renderAll(){
const one=state.models.filter(model=>!state.off.has(model)).length===1;
ui.prev.disabled=!one;
ui.prevLabel.classList.toggle('disabled',!one);
fillExtModel();
syncPicks();
renderCharts();
renderGridCards();
renderFooter();
}

function visibleSeries(){
return state.series.filter(series=>!series.missing && !state.off.has(series.model));
}

function orderSeries(list){
const rank=model=>{const n=MODEL_ORDER.indexOf(model);return n<0?99:n;};
return list.sort((a,b)=>rank(a.model)-rank(b.model) || (a.age||0)-(b.age||0));
}

function pastHours(){
return pastOn()?LONG_PAST_HOURS:PAST_HOURS;
}

function timeDomain(list){
const current=list.filter(series=>series.role==='current' && !series.obs);
if(!current.length){
// OBS만 켠 경우(12-21 사용자): 마지막 관측에서 「예보기간」만큼 거슬러 올라가 보인다.
const obs=list.find(series=>series.obs && series.times && series.times.length);
if(!obs) return null;
const end=obs.times[obs.times.length-1];
const start=end-state.days*24*HOUR,size=PRECIP_HOURS*HOUR;
const sumStart=Math.ceil(start/size)*size;
return {start,end,sumStart,barStart:sumStart,obsOnly:true};
}
const start=Math.min(...current.map(series=>series.begin));
const latest=Math.max(...current.map(series=>series.times[series.times.length-1]));
// 관측이 있거나 「지난 3일」을 켰으면 예보 시작 전 pastHours만큼을 함께 보인다. 관측 강수·적설은 예보 시작부터 센다(sumStart).
// 「지난 3일」에서는 6시간 막대만 그 앞에도 그린다(barStart, 12-30 사용자: 누적은 기간이 애매해 그대로 둔다).
const past=pastOn() || list.some(series=>series.obs && series.times && series.times.length)?pastHours()*HOUR:0;
return {start:start-past,end:Math.min(latest,start+state.days*24*HOUR),sumStart:start,barStart:pastOn()?start-past:start};
}

/* OBS만 켠 경우 「예보기간」만큼의 관측이 없으면 더 앞의 관측 파일을 읽어 다시 그린다(12-21 사용자). */
function widenObs(){
if(state.widening || !state.location || state.off.has('obs')) return;
if(visibleSeries().some(s=>!s.obs && s.role==='current')) return;
const obs=state.series.find(s=>s.obs && !s.missing);
const want=Date.now()-state.days*24*HOUR-HOUR;
if(!obs || obs.from<=want) return;
state.widening=true;
const seq=state.loadSeq;
loadObs(state.location,want).then(next=>{
if(seq!==state.loadSeq || next.missing) return;
state.series=state.series.map(s=>s===obs?next:s);
renderAll();
}).catch(()=>{}).finally(()=>{state.widening=false;});
}

function renderCharts(){
widenObs();
const list=orderSeries(visibleSeries());
hideTooltip();
const domain=timeDomain(list);
state.extTarget=extremeTarget(list);
const shown=state.order.filter(id=>state.show.has(id)).map(id=>ELEMENTS.find(element=>element.id===id));
ui.orderReset.hidden=!orderChanged();
if(!domain || !shown.length){
ui.axis.replaceChildren();
ui.charts.replaceChildren(el('div',{className:'mg-empty',text:!state.location?'':!shown.length?'표출할 요소를 하나 이상 고르세요.':'표시할 자료가 없습니다.'}));
return;
}
const width=Math.max(320,ui.charts.clientWidth||document.documentElement.clientWidth-24);
const compact=width<640;
state.full=domain;
state.sumStart=domain.sumStart;
state.barStart=domain.barStart;
const view=domain;
ui.zoomReset.hidden=!Object.keys(state.yView).length;
// 6시간 막대(강수·적설)의 오른쪽 세로축 자리. 왼쪽은 누적(12-30 사용자)
const rightAxis=shown.some(element=>element.acc);
const frame={width,left:compact?40:50,right:rightAxis?(compact?30:40):(compact?8:14),start:view.start,end:view.end,issued:forecastStart(list),issuedPanel:(shown.find(element=>!element.barbsOnly)||{}).id};
frame.x=time=>frame.left+(time-frame.start)/(frame.end-frame.start)*(frame.width-frame.left-frame.right);
frame.time=x=>frame.start+(x-frame.left)/(frame.width-frame.left-frame.right)*(frame.end-frame.start);
frame.plot=compact?92:plotHeight(shown,list,frame);
state.frame=frame;
state.visible=list;
state.scales={};
ui.axis.innerHTML=axisSvg(frame,compact);
ui.charts.innerHTML=shown.map((element,n)=>`<div class="mg-row${compact?' compact':''}">${moveButtons(element,n,shown.length)}${element.barbsOnly?barbPanelSvg(element,list,frame,compact):panelSvg(element,list,frame,compact)}</div>`).join('');
ui.charts.querySelectorAll('svg[data-panel]').forEach(svg=>{
svg.addEventListener('pointermove',onPointer);
svg.addEventListener('pointerdown',onPointer);
svg.addEventListener('pointerleave',event=>{if(event.pointerType==='mouse') hideTooltip();});
});
}

/* 위아래로 긴 화면(세로로 든 휴대폰·태블릿, 큰 모니터)은 아래가 비므로, 그래프가 화면을 채우는 높이까지 키운다. */
function plotHeight(shown,list,frame){
const plots=shown.filter(element=>!element.barbsOnly).length;
if(!plots) return 118;
const barbs=shown.filter(element=>element.barbsOnly)
.reduce((sum,element)=>sum+30+22*Math.max(1,list.filter(s=>s.role==='current' && hasData(element,s,frame)).length),0);
const extremes=state.ext && state.extLayout==='stack' && shown.some(element=>element.extremes)?56:0;
const room=window.innerHeight-ui.scroller.getBoundingClientRect().top-60-barbs-extremes;
return Math.max(118,Math.min(220,Math.floor(room/plots-26)));
}

/* 그래프마다 제목 왼쪽(세로축 글자 위 빈자리)의 작은 ↑↓ 단추(12-22 사용자) */
function moveButtons(element,n,count){
if(count<2) return '';
const button=(step,name,path,disabled)=>`<button type="button" class="mg-move ${step<0?'up':'down'}" data-move="${step}" data-element="${element.id}" aria-label="${element.title} 그래프를 ${name}로"${disabled?' disabled':''}><svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true"><path d="${path}"/></svg></button>`;
return button(-1,'위','M5 9V1.5M1.8 4.7L5 1.5l3.2 3.2',n===0)+button(1,'아래','M5 1v7.5M1.8 5.3L5 8.5l3.2-3.2',n===count-1);
}

/* 옮긴 뒤에도 누른 그래프가 화면의 같은 높이에 있게 스크롤을 맞춰, 같은 자리에서 이어 누를 수 있다. */
function movePanel(button){
const id=button.dataset.element,step=Number(button.dataset.move);
const top=button.getBoundingClientRect().top;
setOrder(C.moveInOrder(state.order,state.show,id,step));
const buttons=[...ui.charts.querySelectorAll(`[data-element="${id}"]`)];
const same=buttons.find(item=>Number(item.dataset.move)===step);
if(!same) return;
ui.scroller.scrollTop+=same.getBoundingClientRect().top-top;
(same.disabled?buttons.find(item=>!item.disabled):same).focus({preventScroll:true});
}

function setOrder(order){
state.order=order;
try{
if(orderChanged()) localStorage.setItem(ORDER_STORE,JSON.stringify(order)); else localStorage.removeItem(ORDER_STORE);
}
catch(error){}
syncUrl();
renderCharts();
}

function timeTicks(frame){
const ticks=[];
const pxPerHour=(frame.width-frame.left-frame.right)/((frame.end-frame.start)/HOUR);
const step=pxPerHour>=22?1:pxPerHour*3>=22?3:pxPerHour*6>=22?6:pxPerHour*12>=22?12:24;
let time=Math.ceil((frame.start+KST)/(step*HOUR))*step*HOUR-KST;
for(;time<=frame.end;time+=step*HOUR) ticks.push(time);
return {ticks,step};
}

function axisSvg(frame,compact){
const height=compact?34:36;
const {ticks,step}=timeTicks(frame);
let out=`<svg class="mg-axis-svg" width="${frame.width}" height="${height}" role="img" aria-label="시간 축(KST)">`;
const days=[];
for(let time=Math.floor((frame.start+KST)/(24*HOUR))*24*HOUR-KST;time<frame.end;time+=24*HOUR){
days.push(time);
}
days.forEach(time=>{
const x0=Math.max(frame.left,frame.x(time)),x1=Math.min(frame.width-frame.right,frame.x(time+24*HOUR));
if(x1-x0<18) return;
const p=kstParts(time);
const cls=p.w===0?'sun':p.w===6?'sat':'';
const label=x1-x0>64?`${p.m}/${p.d}(${WEEKDAYS[p.w]})`:x1-x0>34?`${p.d}(${WEEKDAYS[p.w]})`:`${p.d}`;
out+=`<text class="mg-day ${cls}" x="${((x0+x1)/2).toFixed(1)}" y="13" text-anchor="middle">${label}</text>`;
if(frame.x(time)>=frame.left) out+=`<line class="mg-day-line" x1="${frame.x(time).toFixed(1)}" x2="${frame.x(time).toFixed(1)}" y1="2" y2="${height}"/>`;
});
if(step<24){
ticks.forEach(time=>{
const h=kstParts(time).h;
if(h===0) return;
out+=`<text class="mg-hour" x="${frame.x(time).toFixed(1)}" y="${height-5}" text-anchor="middle">${pad(h)}</text>`;
});
}
return out+'</svg>';
}

/* 관측 막대를 세기 시작하는 시각이 모델을 켜고 끌 때 달라질 수 있어 그 시각까지 이름에 넣어 기억한다. */
function barKind(element,series){
return element.bars+(series.obs?`@${state.sumStart}@${state.barStart}`:'');
}

function obsSnowSteps(series){
return series.sdt?C.obsSnow(series.times,series.sdt,series.snowKnown?null:series.values.t2m):[];
}

/* 6시간 막대(강수 mm 또는 적설 cm). 관측은 예보와 같은 시각부터(12-22 사용자). 시리즈마다 한 번만 계산한다. */
function barsFor(element,series){
const kind=barKind(element,series);
series.barCache=series.barCache||{};
if(!series.barCache[kind]){
if(element.bars==='snow') series.barCache[kind]=series.obs?C.barsFrom(C.binBars(obsSnowSteps(series),PRECIP_HOURS),state.barStart)
:C.precipBars(series.cycle,series.snow.leads,series.snow.values,PRECIP_HOURS);
else series.barCache[kind]=series.obs?C.barsFrom(series.rnd?C.binBars(C.obsRain(series.times,series.rnd),PRECIP_HOURS):C.obsPrecipBins(series.times,series.rn,PRECIP_HOURS),state.barStart)
:C.precipBars(series.cycle,series.rain.leads,series.rain.values,PRECIP_HOURS);
}
return series.barCache[kind];
}

function obsSteps(element,series){
return element.bars==='snow'?obsSnowSteps(series)
:series.rnd?C.obsRain(series.times,series.rnd):C.obsPrecipBins(series.times,series.rn,C.obsRainStep(series.times,series.rn));
}

/* 누적에 쓰는 구간은 자료 간격 그대로다(12-30 사용자: 모델은 1·3·6시간, 관측은 1시간). 일강수량이 없는 옛 관측 파일은 1시간이나 3시간 강수량을 쓴다. */
function ownBars(element,series){
const kind=barKind(element,series)+'Own';
series.barCache=series.barCache||{};
if(!series.barCache[kind]){
let bars;
if(series.obs) bars=C.barsFrom(obsSteps(element,series),state.sumStart);
else if(element.bars==='snow') bars=C.precipBars(series.cycle,series.snow.own.leads,series.snow.own.values);
else bars=C.precipBars(series.cycle,series.rain.leads,series.rain.values);
series.barCache[kind]=bars;
}
return series.barCache[kind];
}

/* 누적 꺾은선 점. 모델은 그 모델의 예보 시작부터, 관측은 보이는 모델 가운데 가장 이른 예보 시작부터 쌓는다. */
function accFor(element,series){
const kind=barKind(element,series)+'Acc';
series.barCache=series.barCache||{};
if(!series.barCache[kind]) series.barCache[kind]=C.accumulate(ownBars(element,series));
return series.barCache[kind];
}

function hasData(element,s,frame){
if(element.bars) return barsFor(element,s).some(item=>item.value!==null && item.end>frame.start && item.start<frame.end);
if(element.barbsOnly) return s.times.some((time,k)=>time>=frame.start && time<=frame.end && windAt(s,element,k).speed!==null);
return s.times.some((time,k)=>time>=frame.start && time<=frame.end && valueOf(element,s,k)!==null);
}

/* 생산시각을 하나로 정했을 때 그 시각(12-30 사용자: 관측과 예측 구간 구분). 모델마다 시각이 다르면 경계가 하나가 아니라 null.
   「지난 3일」에서는 늘 가장 이른 예보 시작까지다. 그 앞은 어느 모델이든 관측이나 초기장뿐이다. */
function forecastStart(list){
if(pastOn()){
const starts=list.filter(s=>!s.obs && s.role==='current').map(s=>s.begin);
return starts.length?Math.min(...starts):null;
}
if(!state.target || !list.some(s=>!s.obs)) return null;
return list.every(s=>s.obs || s.role!=='current' || s.cycle===state.target)?C.cycleTime(state.target):null;
}

/* 생산시각 앞(관측 구간)의 옅은 음영과 경계선 */
function pastShade(frame,top,bottom){
if(frame.issued===null || frame.issued<=frame.start) return '';
const x=frame.x(Math.min(frame.issued,frame.end)),width=x-frame.left;
return `<rect class="mg-past" x="${frame.left}" y="${top}" width="${width.toFixed(1)}" height="${bottom-top}"/><line class="mg-issued" x1="${x.toFixed(1)}" x2="${x.toFixed(1)}" y1="${top}" y2="${bottom}"/>`;
}

/* 두 구간의 이름은 맨 위 그래프 안 아래쪽에 한 번만 적는다(12-30 사용자: 따로 한 줄을 쓰지 않게). 「관측」은 음영이 글자보다 넓을 때만. */
function issuedNames(element,frame,bottom){
if(element.id!==frame.issuedPanel || frame.issued===null || frame.issued<=frame.start) return '';
const x=frame.x(Math.min(frame.issued,frame.end)),y=bottom-5;
return `${x-frame.left>=25?`<text class="mg-issued-name" x="${(x-4).toFixed(1)}" y="${y}" text-anchor="end">${pastOn()?'관측·초기장':'관측'}</text>`:''}<text class="mg-issued-name" x="${(x+4).toFixed(1)}" y="${y}">예측</text>`;
}

function verticalGrid(frame,top,bottom){
let out=pastShade(frame,top,bottom);
timeTicks(frame).ticks.forEach(time=>{
const x=frame.x(time).toFixed(1);
out+=`<line class="${kstParts(time).h===0?'mg-grid-day':'mg-grid'}" x1="${x}" x2="${x}" y1="${top}" y2="${bottom}"/>`;
});
return out;
}

function panelTitle(element,frame,compact,extra){
const {unit,corrected}=titleParts(element,compact);
return `<text class="mg-panel-title" x="${frame.left}" y="12">${element.title}${unit?` <tspan class="mg-unit">(${unit})</tspan>`:''}${corrected?` <tspan class="mg-corr">${corrected}</tspan>`:''}${extra?` <tspan class="mg-unit">${extra}</tspan>`:''}</text>`;
}

/* 좁은 화면에서는 보정 표시를 줄여 오른쪽 문구 자리를 남긴다. */
function titleParts(element,compact){
return {unit:element.unit,corrected:state.corr&&element.id==='t2m'?(compact?'보정':'고도 보정'):''};
}

/* 제목 줄 오른쪽 끝의 예측력 문구. 설명이 뜨도록 마우스를 받는 사각형보다 나중에 그린다. */
function panelFit(element,frame,compact,extra){
if(!FIT_ELEMENTS[element.id]) return '';
const {unit,corrected}=titleParts(element,compact);
const right=frame.width-frame.right;
const room=Math.floor(right-frame.left-10-textWidth([element.title,unit&&`(${unit})`,corrected,extra].filter(Boolean).join(' '))*1.05);
return `<text class="mg-fit" data-fit="${element.id}" data-room="${room}" data-compact="${compact?1:0}" x="${right}" y="12" text-anchor="end">${fitText(element,room,compact)}</text>`;
}

/* 강수 막대는 모델 색, 적설 막대는 같은 색을 눈처럼 밝게(12-22 사용자). */
function barPaint(element,color){
return element.bars==='snow'?`fill="${pastel(color)}"`:`fill="${color}" fill-opacity="0.75"`;
}

/* 모델 색에 흰색을 섞은 파스텔 색 */
function pastel(color){
return '#'+[1,3,5].map(k=>Math.round(parseInt(color.slice(k,k+2),16)*(1-SNOW_WHITE)+255*SNOW_WHITE).toString(16).padStart(2,'0')).join('');
}

/* 바람(바람깃만): 켜진 모델(관측 포함)마다 한 줄 */
function barbPanelSvg(element,list,frame,compact){
const rows=list.filter(s=>s.role==='current' && hasData(element,s,frame));
const top=20,rowHeight=compact?20:22;
const height=top+Math.max(1,rows.length)*rowHeight+6;
const right=frame.width-frame.right;
let out=`<svg class="mg-panel" data-panel="${element.id}" width="${frame.width}" height="${height}" role="img" aria-label="${element.title}">`;
out+=`<defs><clipPath id="mgClip-${element.id}"><rect x="${frame.left}" y="0" width="${right-frame.left}" height="${height}"/></clipPath></defs>`;
out+=panelTitle(element,frame,compact,rows.length?'':'자료 없음');
out+=verticalGrid(frame,top,height-4);
out+=`<g clip-path="url(#mgClip-${element.id})">`;
// 바람깃 사이 최소 간격. 1시간 폭이 BARB_HOUR_MIN px 이상이면(5일 예보를 FHD 화면에서, 12-22 사용자) 깃을 그 폭에 맞춰 줄이고 1시간마다 그린다.
const gap=compact?15:17,hourWidth=frame.x(frame.start+HOUR)-frame.x(frame.start);
const hourly=hourWidth>=BARB_HOUR_MIN && hourWidth<gap;
const step=(hourly?1:C.barbStep(hourWidth,gap))*HOUR,size=hourly?hourWidth/gap:1;
rows.forEach((s,row)=>{
const rowY=top+rowHeight/2+row*rowHeight;
s.times.forEach((time,k)=>{
if(time<frame.start || time>frame.end || time%step) return;
const wind=windAt(s,element,k);
if(wind.speed===null) return;
const x=frame.x(time);
// 가장자리에서 바람깃이 잘리지 않게 양 끝 10 px 안쪽만 그린다.
if(x<frame.left+10 || x>right-10) return;
out+=barbSvg(x,rowY,wind.speed*1.943844,wind.direction,s.info.color,size);
});
});
out+='</g>';
rows.forEach((s,row)=>{
const rowY=top+rowHeight/2+row*rowHeight;
out+=`<text class="mg-barb-name" x="${frame.left-4}" y="${(rowY+3.5).toFixed(1)}" text-anchor="end" fill="${s.info.color}">${escapeHtml(s.info.short)}</text>`;
});
out+=`<line class="mg-cross" x1="0" x2="0" y1="${top}" y2="${height-4}" visibility="hidden"/>`;
out+=`<rect class="mg-hit" x="${frame.left}" y="0" width="${right-frame.left}" height="${height}"/>`;
out+=panelFit(element,frame,compact,rows.length?'':'자료 없음');
return out+'</svg>';
}

function panelSvg(element,list,frame,compact){
const top=18;
let plot=frame.plot;
const series=element.bars?list.filter(s=>s.role==='current'):list;
let min=Infinity,max=-Infinity;
const bars=new Map();
const labels=[];
series.forEach(s=>{
if(element.bars){
const items=barsFor(element,s);
bars.set(s,items);
items.forEach(item=>{if(item.value!==null && item.end>frame.start && item.start<frame.end){max=Math.max(max,item.value);min=Math.min(min,item.value);}});
return;
}
s.times.forEach((time,k)=>{
const value=valueOf(element,s,k);
if(value===null || time<frame.start || time>frame.end) return;
min=Math.min(min,value);
max=Math.max(max,value);
});
if(element.extremes && state.ext && s.role==='current' && (s.obs || state.extTarget.models.has(s.model))){
periodsOf(s).forEach(day=>{
[day.max,day.min].forEach(mark=>{
if(!mark || mark.time<frame.start || mark.time>frame.end) return;
min=Math.min(min,mark.value);
max=Math.max(max,mark.value);
});
});
}
});
if(element.extremes && state.ext && state.extTarget.ensemble){
state.extTarget.ensemble.forEach(day=>[day.max,day.min].forEach(mark=>{
if(!mark || mark.time<frame.start || mark.time>frame.end) return;
min=Math.min(min,mark.min);
max=Math.max(max,mark.max);
}));
}
const ensembleLabels=element.extremes && state.ext && state.extTarget.ensemble && state.extTarget.ensemble.length && max>min;
if(element.extremes && state.ext && max>min){
// ▲▼ 값 글자가 그래프 안에 들어오도록 글자 높이만큼 위아래 여백을 둔다(종합 세 줄이면 그래프도 키운다).
const stack=ensembleLabels && state.extLayout==='stack';
const room=stack?36:14;
plot+=stack?56:0;
const pad=(max-min)*room/(plot-2*room);
max+=pad;
min-=pad;
}
const height=top+plot+6;
const empty=min===Infinity;
// 그래프를 키운 경우(종합 값 세 줄) 눈금을 늘려 자료 범위에 더 가깝게 맞춘다.
const auto=element.fixed?fixedScale(element.fixed,compact?3:5):element.extremes&&!empty?tightScale(min,max,element.minSpan,compact?3:(plot>140?6:4))
:C.niceScale(min,max,compact?3:(plot>140?6:4),{zero:element.zero,minSpan:element.minSpan,fallbackMin:0,fallbackMax:element.minSpan||1});
// Shift+휠로 확대한 y 범위(자동 범위보다 넓어지면 자동으로 돌아간다)
let scale=auto,zoom=1;
const zoomed=state.yView[element.id];
if(zoomed){
if(zoomed.max-zoomed.min>=auto.max-auto.min) delete state.yView[element.id];
else{
zoom=(zoomed.max-zoomed.min)/(auto.max-auto.min);
scale=C.rangeTicks(zoomed.min,zoomed.max,compact?3:4);
}
}
state.scales[element.id]={min:scale.min,max:scale.max,top,plot,bars:Boolean(element.bars)};
const y=value=>top+plot-(value-scale.min)/(scale.max-scale.min)*plot;
const right=frame.width-frame.right;
let acc=null;
if(element.acc){
let accMax=0;
series.forEach(s=>accFor(element,s).forEach(point=>{
if(point.value!==null && point.time>=frame.start && point.time<=frame.end+6*HOUR) accMax=Math.max(accMax,point.value);
}));
let accScale=C.niceScale(0,accMax,compact?3:4,{zero:true,minSpan:element.minSpan*2,fallbackMin:0,fallbackMax:element.minSpan*2});
// 확대하면 두 축을 같은 배율로 줄인다.
if(zoom<1) accScale=C.rangeTicks(0,accScale.max*zoom,compact?3:4);
acc={scale:accScale,y:value=>top+plot-(value-accScale.min)/(accScale.max-accScale.min)*plot};
}
let out=`<svg class="mg-panel" data-panel="${element.id}" width="${frame.width}" height="${height}" role="img" aria-label="${element.title}">`;
out+=`<defs><clipPath id="mgClip-${element.id}"><rect x="${frame.left}" y="${top}" width="${right-frame.left}" height="${plot}"/></clipPath></defs>`;
out+=panelTitle(element,frame,compact,empty?'자료 없음':'');
out+=verticalGrid(frame,top,top+plot);
// 왼쪽 눈금과 가로선: 강수·적설은 누적, 나머지는 그 요소.
const left=acc||{scale,y};
left.scale.ticks.forEach(value=>{
if(value<left.scale.min-1e-9 || value>left.scale.max+1e-9) return;
const py=left.y(value).toFixed(1);
out+=`<line class="mg-grid" x1="${frame.left}" x2="${right}" y1="${py}" y2="${py}"/>`;
out+=`<text class="mg-ytick" x="${frame.left-4}" y="${(Number(py)+3.5).toFixed(1)}" text-anchor="end">${formatTick(value,left.scale.step)}</text>`;
});
if(acc) scale.ticks.forEach(value=>{
if(value<scale.min-1e-9 || value>scale.max+1e-9) return;
out+=`<text class="mg-ytick" x="${right+4}" y="${(y(value)+3.5).toFixed(1)}" text-anchor="start">${formatTick(value,scale.step)}</text>`;
});
out+=`<rect class="mg-frame" x="${frame.left}" y="${top}" width="${right-frame.left}" height="${plot}"/>`;
out+=`<g clip-path="url(#mgClip-${element.id})">`;
if(element.bars){
const n=series.length||1;
series.forEach((s,slot)=>{
bars.get(s).forEach(item=>{
if(item.value===null || item.value<=0 || item.end<=frame.start || item.start>=frame.end) return;
const x0=frame.x(item.start),x1=frame.x(item.end);
// 예보 시작 전에는 관측뿐이라 구간 가운데에 세운다. 굵기는 예보 구간의 막대만큼(12-30 사용자: 가늘게), 모델이 적어도 6px까지.
const alone=item.end<=state.sumStart,w=alone?Math.min(6,Math.max((x1-x0)/n,(x1-x0)*.2)):(x1-x0)/n;
const barTop=y(item.value);
out+=`<rect x="${(x0+(alone?(x1-x0-w)/2:slot*w)+0.4).toFixed(1)}" y="${barTop.toFixed(1)}" width="${Math.max(0.8,w-0.8).toFixed(1)}" height="${(y(0)-barTop).toFixed(1)}" ${barPaint(element,s.info.color)}/>`;
});
});
if(acc){
// 누적은 막대 위에 꺾은선으로(왼쪽 축). 관측이 맨 위.
series.slice().reverse().forEach(s=>{
let path='',open=false;
accFor(element,s).forEach(point=>{
if(point.value===null){open=false;return;}
path+=`${open?'L':'M'}${frame.x(point.time).toFixed(1)} ${acc.y(point.value).toFixed(1)}`;
open=true;
});
if(path) out+=`<path class="mg-line mg-acc${s.obs?' obs':''}" d="${path}" stroke="${s.info.color}"/>`;
});
}
}
else{
// 관측이 맨 위에 오도록 모델 순서의 거꾸로 그린다.
series.slice().reverse().forEach(s=>{
const dashed=element.estimated && s.info.estimatedDew;
const fade=s.role==='previous'?PREV_OPACITY[Math.min((s.age||1)-1,PREV_OPACITY.length-1)]:1;
let path='',dots='',open=false,lastDot=-Infinity,lastTime=null;
const small=compact?1.5:1.8;
s.times.forEach((time,k)=>{
const value=valueOf(element,s,k);
// 빈 리드는 건너뛰어 잇고(등압면은 CMC·ICON 6시간, KIM·UKUM 3시간 간격, 12-21), 관측은 3시간·모델은 12시간 넘게 비면 끊는다.
if(value===null) return;
if(lastTime!==null && time-lastTime>(s.obs?3*HOUR:LINE_GAP)) open=false;
const px=frame.x(time),py=y(value);
// 「지난 3일」의 초기장은 6·12시간 간격이라 잇지 않고 점만 찍는다(12-30 사용자: 직선이면 그 사이의 일변화가 잘려 보인다).
// 고층관측도 하루 2~4회라 점으로 찍는다(12-31 사용자).
const past=time<s.begin || Boolean(s.obs && element.sonde),r=past?small+.6:small;
if(!past){
path+=`${open?'L':'M'}${px.toFixed(1)} ${py.toFixed(1)}`;
open=true;
lastTime=time;
}
if((!s.obs || element.sonde) && s.role==='current' && px>=frame.left-r && px<=right+r && px-lastDot>=4){
dots+=`M${(px-r).toFixed(1)} ${py.toFixed(1)}a${r} ${r} 0 1 0 ${2*r} 0a${r} ${r} 0 1 0 ${-2*r} 0`;
lastDot=px;
}
});
if(path) out+=`<path class="mg-line${s.role==='previous'?' prev':''}${s.obs?' obs':''}" d="${path}" stroke="${s.info.color}"${fade<1?` stroke-opacity="${fade}"`:''}${dashed?' stroke-dasharray="5 3"':''}/>`;
if(dots) out+=`<path class="mg-dot" d="${dots}" fill="${s.info.color}"/>`;
});
if(element.extremes && state.ext){
// 아침 최저 ▼·낮 최고 ▲: 값이 나온 시각에 모델 색으로. 직전 사이클·관측은 그리지 않는다. 모델이 하나일 때는 값도 적는다.
const r=compact?3.6:4.2;
// 관측(OBS)도 기상청 일 기온 통계의 아침최저·낮최고를 ▲▼와 값으로 찍는다(12-21 사용자).
series.filter(s=>s.role==='current' && (s.obs || state.extTarget.models.has(s.model))).slice().reverse().forEach(s=>{
const withLabels=state.extTarget.labels || s.obs;
let up='',down='';
periodsOf(s).forEach(day=>{
if(day.max && day.max.time>=frame.start && day.max.time<=frame.end){
const x=frame.x(day.max.time),py=y(day.max.value);
up+=`M${x.toFixed(1)} ${(py-r).toFixed(1)}L${(x+r).toFixed(1)} ${(py+r*0.8).toFixed(1)}L${(x-r).toFixed(1)} ${(py+r*0.8).toFixed(1)}Z`;
if(withLabels) labels.push({x,y:py-r-3,text:fixed(day.max.value,1),color:s.info.color});
}
if(day.min && day.min.time>=frame.start && day.min.time<=frame.end){
const x=frame.x(day.min.time),py=y(day.min.value);
down+=`M${x.toFixed(1)} ${(py+r).toFixed(1)}L${(x+r).toFixed(1)} ${(py-r*0.8).toFixed(1)}L${(x-r).toFixed(1)} ${(py-r*0.8).toFixed(1)}Z`;
if(withLabels) labels.push({x,y:py+r+11,text:fixed(day.min.value,1),color:s.info.color});
}
});
if(up||down) out+=`<path class="mg-extreme" d="${up}${down}" fill="${s.info.color}"/>`;
});
if(state.extTarget.ensemble) out+=ensembleMarks(state.extTarget.ensemble,frame,y,r,labels);
}
}
out+='</g>';
// 값 글자는 그래프 안쪽 가장자리를 조금 넘어도 보이게 클립 밖에 그린다.
labels.filter(label=>label.backdrop).forEach(box=>{
if(box.x+box.width/2<frame.left+8 || box.x+box.width/2>right-8) return;
out+=`<rect class="mg-label-backdrop" x="${box.x.toFixed(1)}" y="${box.y.toFixed(1)}" width="${box.width.toFixed(1)}" height="${box.height.toFixed(1)}" rx="3"/>`;
});
labels.forEach(label=>{
if(label.backdrop) return;
if(label.x<frame.left+8 || label.x>right-8 || label.y<top+3 || label.y>top+plot+10) return;
out+=`<text class="mg-extreme-value" x="${label.x.toFixed(1)}" y="${label.y.toFixed(1)}" text-anchor="${label.anchor||'middle'}" fill="${label.color}"${label.weight?` font-weight="${label.weight}"`:''}${label.size?` style="font-size:${label.size}px"`:''}>${label.text}</text>`;
});
out+=issuedNames(element,frame,top+plot);
out+=`<line class="mg-cross" x1="0" x2="0" y1="${top}" y2="${top+plot}" visibility="hidden"/>`;
out+=`<rect class="mg-hit" x="${frame.left}" y="0" width="${right-frame.left}" height="${height}"/>`;
out+=panelFit(element,frame,compact,empty?'자료 없음':'');
return out+'</svg>';
}

/* 모델 종합 ▲▼: 모델 발생 시각의 평균 자리(아침최저 04~09시, 낮최고 10~18시)의 평균 높이에 표시, 세로 막대는 최저~최고. 값은 「최고 / 평균 / 최저」 한 줄 또는 세 줄(state.extLayout).
   ▲(낮최고)는 막대 위, ▼(아침최저)는 막대 아래에 적는다. */
function ensembleMarks(days,frame,y,r,labels){
let bands='',bars='',up='',down='';
// 휴대폰처럼 하루 폭이 40px보다 좁으면 세 줄(최고·평균·최저) 대신 평균만, 28px보다 좁으면 정수로 적는다. 퍼진 정도는 막대로 남는다.
const dayWidth=frame.x(frame.start+24*HOUR)-frame.x(frame.start);
// 뒤쪽 날은 먼저 끝나는 모델(UKUM 7일, ICON 7.5일, CMC 10일)이 빠지므로, 모델 수가 줄어든 첫 날에 「n개」를 적는다(12-22).
const members={max:0,min:0};
days.forEach(day=>{
[['max',day.max],['min',day.min]].forEach(([kind,mark])=>{
if(!mark || mark.time<frame.start || mark.time>frame.end) return;
const x=frame.x(mark.time),py=y(mark.mean),top=y(mark.max),bottom=y(mark.min);
// 최저~최고 퍼짐을 옅은 띠로 칠하고 가운데 막대를 긋는다(12-21 사용자: 퍼진 날이 바로 보이게).
bands+=`<rect class="mg-ens-band ${kind}" x="${(x-6).toFixed(1)}" y="${top.toFixed(1)}" width="12" height="${Math.max(1,bottom-top).toFixed(1)}" rx="2"/>`;
bars+=`M${x.toFixed(1)} ${top.toFixed(1)}V${bottom.toFixed(1)}M${(x-5).toFixed(1)} ${top.toFixed(1)}h10M${(x-5).toFixed(1)} ${bottom.toFixed(1)}h10`;
if(kind==='max') up+=`M${x.toFixed(1)} ${(py-r).toFixed(1)}L${(x+r).toFixed(1)} ${(py+r*0.8).toFixed(1)}L${(x-r).toFixed(1)} ${(py+r*0.8).toFixed(1)}Z`;
else down+=`M${x.toFixed(1)} ${(py+r).toFixed(1)}L${(x+r).toFixed(1)} ${(py-r*0.8).toFixed(1)}L${(x-r).toFixed(1)} ${(py-r*0.8).toFixed(1)}Z`;
const values=[fixed(mark.max,1),fixed(mark.mean,1),fixed(mark.min,1)];
if(kind==='max' && members.max && dayWidth>=40 && mark.count<members.max) labels.push({x,y:bottom+12,text:`${mark.count}개`,color:'#64748b',size:10});
members[kind]=mark.count;
// 낮최고는 붉은 계열, 아침최저는 푸른 계열. 평균은 진하고 굵게, 최고·최저는 같은 옅은 색, 세 줄 모두 11px(12-21 사용자).
const shades=kind==='max'?['#e88a8a','#a31515','#e88a8a']:['#82aef0','#1742b8','#82aef0'];
const color=shades[1];
if(dayWidth<40) labels.push({x,y:kind==='max'?top-5:bottom+12,text:fixed(mark.mean,dayWidth<28?0:1),color,weight:700,size:11});
else if(state.extLayout==='stack'){
// 표시 오른쪽에 위에서부터 최고·평균·최저(평균 줄이 ▲▼ 높이).
// 위에서부터 최고·평균·최저. 낮최고는 막대 위, 아침최저는 막대 아래.
const first=kind==='max'?top-4-2*11:bottom+11;
// 세 줄 뒤에 반투명 흰 바탕을 깔아 모델 선과 겹쳐도 읽히게 한다.
const wide=Math.max(...values.map(text=>text.length))*6.4+6;
labels.push({backdrop:true,x:x-wide/2,y:first-10,width:wide,height:3*11+3});
values.forEach((text,n)=>labels.push({x,y:first+n*11,text,color:shades[n],weight:n===1?800:600,size:11}));
}
else labels.push({x,y:kind==='max'?top-4:bottom+11,text:values.join(' / '),color});
});
});
let out=bands;
if(bars) out+=`<path class="mg-ens-bar" d="${bars}"/>`;
if(up) out+=`<path class="mg-extreme mg-ens" d="${up}" fill="#c81e1e"/>`;
if(down) out+=`<path class="mg-extreme mg-ens" d="${down}" fill="#2357d6"/>`;
return out;
}

/* 지상기온 세로축(12-21 사용자): 눈금 단위로 바깥까지 넓히지 않고 보이는 자료 범위(극값 글자 자리 포함)에 4%만 더한다. */
function tightScale(min,max,minSpan,count){
let lo=min,hi=max;
if(minSpan && hi-lo<minSpan){const mid=(lo+hi)/2;lo=mid-minSpan/2;hi=mid+minSpan/2;}
const pad=(hi-lo)*0.04;
return C.rangeTicks(lo-pad,hi+pad,count);
}

function fixedScale([min,max],count){
const step=(max-min)/(count-1);
return {min,max,step,ticks:Array.from({length:count},(_,k)=>min+k*step)};
}

function formatTick(value,step){
// 2.5나 0.25 간격도 반올림하지 않게 필요한 자리까지 적는다.
const digits=[0,1].find(n=>Math.abs(step*10**n-Math.round(step*10**n))<1e-6)??2;
return noNegativeZero(value.toFixed(digits));
}

/* 북반구 바람깃: 깃대는 바람이 불어오는 쪽, 깃은 깃대의 시계 방향 쪽. 단위 kt(반깃 5, 깃 10, 삼각기 50). */
function barbSvg(x,y,knots,direction,color,size){
const kt=Math.round(knots/5)*5;
if(kt<5) return `<circle cx="${x.toFixed(1)}" cy="${y}" r="${(2.6*size).toFixed(1)}" fill="none" stroke="${color}" stroke-width="1.2"/>`;
const length=13*size;
const rad=direction*Math.PI/180;
const dx=Math.sin(rad),dy=-Math.cos(rad);
const px=-dy,py=dx;
const baseX=x-dx*length/2,baseY=y-dy*length/2;
const tipX=baseX+dx*length,tipY=baseY+dy*length;
let out=`<g class="mg-barb" stroke="${color}" fill="${color}"><line x1="${baseX.toFixed(1)}" y1="${baseY.toFixed(1)}" x2="${tipX.toFixed(1)}" y2="${tipY.toFixed(1)}"/>`;
let rest=kt;
let pos=0;
const feather=6*size;
const at=offset=>({x:tipX-dx*offset,y:tipY-dy*offset});
while(rest>=50){
const a=at(pos),b=at(pos+3.5*size);
out+=`<polygon points="${a.x.toFixed(1)},${a.y.toFixed(1)} ${(a.x+px*feather).toFixed(1)},${(a.y+py*feather).toFixed(1)} ${b.x.toFixed(1)},${b.y.toFixed(1)}" stroke-width="0.5"/>`;
pos+=4.5*size;
rest-=50;
}
while(rest>=10){
const a=at(pos);
out+=`<line x1="${a.x.toFixed(1)}" y1="${a.y.toFixed(1)}" x2="${(a.x+px*feather+dx*1.5*size).toFixed(1)}" y2="${(a.y+py*feather+dy*1.5*size).toFixed(1)}"/>`;
pos+=2.6*size;
rest-=10;
}
if(rest>=5){
if(pos===0) pos=2.6*size;
const a=at(pos);
out+=`<line x1="${a.x.toFixed(1)}" y1="${a.y.toFixed(1)}" x2="${(a.x+px*feather/2+dx*0.75*size).toFixed(1)}" y2="${(a.y+py*feather/2+dy*0.75*size).toFixed(1)}"/>`;
}
return out+'</g>';
}

/* ---------- 세로축 확대 ----------
   시간축은 위의 예보기간으로 고른다(12-19 사용자: 휠 시간축 확대 삭제).
   Shift+휠: 마우스가 올라간 그래프의 세로축만 확대·축소. 두 번 누르기 또는 「세로 확대 해제」: 처음으로. 휠만 돌리면 그래프 창이 위아래로 움직인다. */

const drag={active:false};

function resetZoom(){
state.yView={};
renderCharts();
}

function plotX(clientX){
const box=ui.charts.getBoundingClientRect();
return clientX-box.left;
}

function wheelFactor(event){
const delta=event.deltaY||event.deltaX;
return Math.pow(1.0015,Math.max(-300,Math.min(300,delta*(event.deltaMode===1?33:1))));
}

/* Shift+휠: 마우스 아래 그래프의 세로축만 마우스 위치를 고정하고 확대·축소 */
function zoomPanelY(event){
const svg=event.target.closest && event.target.closest('svg[data-panel]');
const scale=svg && state.scales[svg.dataset.panel];
if(!scale) return false;
const box=svg.getBoundingClientRect();
const py=event.clientY-box.top;
if(py<scale.top || py>scale.top+scale.plot) return false;
const factor=wheelFactor(event);
const current=state.yView[svg.dataset.panel]||{min:scale.min,max:scale.max};
const center=scale.bars?0:current.max-(py-scale.top)/scale.plot*(current.max-current.min);
const next=C.zoomRange(current,center,factor);
if(next.max-next.min<1e-6) return true;
state.yView[svg.dataset.panel]=next;
renderCharts();
return true;
}

function bindZoom(target){
target.addEventListener('wheel',event=>{
const frame=state.frame;
if(!frame || !event.shiftKey) return;
const x=plotX(event.clientX);
if(x<frame.left || x>frame.width-frame.right) return;
if(zoomPanelY(event)) event.preventDefault();
},{passive:false});
target.addEventListener('dblclick',()=>{if(Object.keys(state.yView).length) resetZoom();});
}

/* ---------- 값 읽기(마우스·터치) ---------- */

function onPointer(event){
if(event.target.closest && event.target.closest('.mg-fit')){hideTooltip();return;}
const frame=state.frame;
if(!frame) return;
const svg=event.currentTarget;
const box=svg.getBoundingClientRect();
const x=event.clientX-box.left;
if(x<frame.left || x>frame.width-frame.right){hideTooltip();return;}
if(drag.active){hideTooltip();return;}
const raw=frame.time(x);
// 커서에서 가장 가까운 모델 리드 시각에 맞춘다(초반 1시간, 뒤로 3·6시간 간격이 섞여 있다).
let time=null;
let firstModel=Infinity;
state.visible.forEach(s=>{
if(s.obs || s.role!=='current') return;
firstModel=Math.min(firstModel,s.begin);
s.times.forEach(t=>{if(time===null || Math.abs(t-raw)<Math.abs(time-raw)) time=t;});
});
// 예보 시작 전은 관측 시각에 맞춘다. 「지난 3일」의 초기장 점 가까이(6px)에서는 그 초기장 시각에 맞춘다.
if(raw<firstModel && !(time<firstModel && Math.abs(frame.x(time)-x)<=6)){
time=null;
state.visible.forEach(s=>{
if(!s.obs && s.role!=='current') return;
s.times.forEach(t=>{if(t<=firstModel && (time===null || Math.abs(t-raw)<Math.abs(time-raw))) time=t;});
});
}
if(time===null) time=Math.round(raw/HOUR)*HOUR;
if(time<frame.start || time>frame.end){hideTooltip();return;}
const px=frame.x(time).toFixed(1);
ui.charts.querySelectorAll('.mg-cross').forEach(line=>{
line.setAttribute('x1',px);
line.setAttribute('x2',px);
line.setAttribute('visibility','visible');
});
showTooltip(time,event,svg);
}

function valueAt(series,time){
const k=series.times.indexOf(time);
return k<0?-1:k;
}

/* 값 표에서 자료가 없는 칸은 늘 빈칸이다. '-'는 정확히 0인 강수·적설과 정온의 풍향에만 쓴다(12-24 사용자). */

/* 관측이나 예보가 있는 처음과 마지막 시각. has(k)를 주면 모델은 값이 있는 리드만 본다. */
function rangeOf(s,has){
if(s.obs) return [s.times[0],s.lastTime];
const known=has?s.times.filter((time,k)=>has(k)):[];
return known.length?[Math.max(s.begin,known[0]),known[known.length-1]]:[s.begin,C.cycleTime(s.cycle)+s.lastLead*HOUR];
}

/* 아침최저·낮최고 칸 */
function extremeText(day,kind){
return day && day[kind]?fixed(day[kind].value,1):'';
}

/* 그 시각 자료가 없는 모델의 값(12-22 사용자): 그래프 선이 지나는 값, 곧 앞뒤 리드의 직선 보간. 관측은 채우지 않는다.
   바람은 풍속을 보간하고 풍향은 앞뒤 바람벡터를 보간해 얻는다(벡터만 쓰면 풍향이 바뀔 때 풍속이 약해진다). */
function starred(text){
return `<span class="mg-between">${text}<i class="mg-star">*</i></span>`;
}

function betweenText(element,s,time){
const has=element.barbsOnly?k=>windAt(s,element,k).speed!==null:k=>valueOf(element,s,k)!==null;
// 관측과 「지난 3일」의 초기장은 사이를 채우지 않는다.
if(s.obs || time<s.begin) return '';
const around=C.leadsAround(s.times,time,has,LINE_GAP);
if(!around) return '';
const {before,after,ratio}=around;
let text;
if(element.barbsOnly){
const part=name=>C.mix(s.values[name][before],s.values[name][after],ratio);
text=windText(element,C.mix(windAt(s,element,before).speed,windAt(s,element,after).speed,ratio),C.windDirection(part(element.u),part(element.v)));
}
else text=fixed(C.mix(valueOf(element,s,before),valueOf(element,s,after),ratio),element.digits??1);
return starred(text);
}

/* 풍향은 방위로 적고(상층도 12-24 사용자), 풍속은 지상 바람 m/s, 등압면 바람 knots(12-19 사용자).
   0.5 m/s 이하의 정온은 방향 대신 '-'(12-24 사용자). 표에 적는 0.1 자리로 견주어 0.5로 보이는 바람은 모두 정온이다. */
const CALM_SPEED=0.5;
function windText(element,speed,direction){
return `${Number(speed.toFixed(1))<=CALM_SPEED?'-':compass(direction)} ${element.knots?fixed(speed*1.943844,0):fixed(speed,1)}`;
}

/* 모델 이름 옆 생산시각과 리드. 예보가 있는 시각은 밝게, 모든 값이 내삽인 시각은 값과 같은 회색으로 적는다. 별표는 내삽한 값마다 붙인다(12-30 사용자).
   어느 요소든 값이 있는 리드만 예보로 본다(아직 안 나온 리드나 WeatherNext 3의 빈 +0h에는 리드를 적지 않는다). */
function leadText(s,k,time){
const has=n=>Object.values(s.values).some(list=>Number.isFinite(list[n]));
// 「지난 3일」의 초기장은 그 초기장의 생산시각을 적는다.
if(k>=0 && time<s.begin && has(k)) return `<small class="mg-lead-own">${C.leadLabel(C.cycleKey(time),time,[time,time])}</small>`;
return `<small${k>=0 && has(k)?' class="mg-lead-own"':''}>${C.leadLabel(s.cycle,time,rangeOf(s,has))}</small>`;
}

/* 강수와 적설 칸. 정확히 0이면 '-', 0보다 크고 0.05 미만이면 0.0(12-24 사용자). */
function amountText(value){
if(value===null) return '';
return value===0?'-':fixed(value,1);
}

/* 누적 칸(12-30 사용자): 그 시각까지 쌓인 값. 자료 사이 시각이면 모델 강수는 선이 지나는 내삽값, 내삽하지 않는 적설과 관측은 바로 앞 자료까지의 값. */
function totalText(element,s,time){
const total=C.totalAt(ownBars(element,s),time);
if(!total) return '';
if(total.value!==undefined) return amountText(total.value);
if(s.obs || element.bars==='snow' || total.before===total.after) return amountText(total.before);
return starred(amountText(C.mix(total.before,total.after,total.ratio)));
}

/* 6H 칸(12-31 사용자): 그 시각까지의 지난 6시간 합. 6시간 칸이 끝나는 시각에는 막대와 같은 값이다.
   관측은 예보 시작 뒤에는 누적처럼 시작부터 세고, 「지난 3일」의 그 앞에서는 6시간이 다 있을 때만 적는다. */
function lastText(element,s,time){
const bar=barsFor(element,s).find(item=>item.end===time);
if(bar) return amountText(bar.value);
let steps=ownBars(element,s);
if(s.obs && time<=state.sumStart){
if(time-PRECIP_HOURS*HOUR<state.barStart) return '';
steps=obsSteps(element,s);
}
const sum=C.lastSum(steps,time,PRECIP_HOURS,!s.obs && element.bars==='rain');
if(!sum) return '';
return sum.mixed?starred(amountText(sum.value)):amountText(sum.value);
}

function tooltipCell(element,s,k,time,part){
// 6시간 합과 누적은 칸을 나눠 적는다(12-21 사용자).
if(element.bars && part==='acc') return totalText(element,s,time);
if(element.bars) return lastText(element,s,time);
if(element.barbsOnly){
const wind=k<0?null:windAt(s,element,k);
return wind && wind.speed!==null?windText(element,wind.speed,wind.direction):betweenText(element,s,time);
}
const value=k<0?null:valueOf(element,s,k);
return value===null?betweenText(element,s,time):fixed(value,element.digits??1);
}

/* 값 표에 적을 지점: 「108 서울」, 지도나 위경도로 고른 곳은 「사용자 지점」 */
function placeName(){
const loc=state.location;
if(!loc) return '';
const station=loc.type==='station'?state.stationById.get(loc.id):null;
return station?`${String(station.stn).padStart(3,'0')} ${station.name}`:'사용자 지점';
}

/* 별표 안내의 밝기. 표에 별표가 없으면 흐리게 남긴다(12-30 사용자: 켜졌다 꺼졌다 하면 거슬림).
   표는 마우스를 옮길 때마다 새로 쓰므로, 지난 시간만큼 옮긴 밝기에서 이어서 서서히 바꾼다. */
const NOTE_DIM=0.3,NOTE_FADE_MS=200;
const noteShade={value:1,goal:1,at:0};
function shadeNote(goal,now,fresh){
const step=(now-noteShade.at)/NOTE_FADE_MS*(1-NOTE_DIM);
const way=noteShade.goal-noteShade.value;
noteShade.value=fresh?goal:noteShade.value+Math.sign(way)*Math.min(Math.abs(way),step);
noteShade.goal=goal;
noteShade.at=now;
return noteShade.value;
}

function showTooltip(time,event,svg){
const shown=TIP_ORDER.map(id=>ELEMENTS.find(element=>element.id===id)).filter(element=>state.show.has(element.id));
// 강수·적설은 6H와 누적을 따로 한 칸씩.
const columns=shown.flatMap(element=>element.acc?[{element,part:'bar',head:element.short},{element,part:'acc',head:element.accShort}]
:[{element,head:element.short}]);
const rows=state.visible.filter(s=>s.role==='current').map(s=>{
const k=valueAt(s,time);
const lead=s.obs?'':leadText(s,k,time);
const day=state.ext&&state.show.has('t2m')?periodsOf(s).find(item=>item.start<=time && time<item.start+24*HOUR):null;
const extreme=state.ext&&state.show.has('t2m')?`<td class="mg-ext mg-ext-min">${extremeText(day,'min')}</td><td class="mg-ext mg-ext-max">${extremeText(day,'max')}</td>`:'';
return `<tr><th><i style="background:${s.info.color}"></i>${escapeHtml(s.info.short)}${lead}</th>`+
columns.map(column=>`<td>${tooltipCell(column.element,s,k,time,column.part)}</td>`).join('')+extreme+'</tr>';
}).join('');
const extra=state.ext&&state.show.has('t2m');
const head=columns.map(column=>`<th>${column.head}</th>`).join('')+(extra?'<th class="mg-ext-min">아침최저</th><th class="mg-ext-max">낮최고</th>':'');
const units=columns.map(column=>`<th class="mg-tip-unit">${column.element.tip||''}</th>`).join('')+(extra?'<th class="mg-tip-unit mg-ext-min">℃</th><th class="mg-tip-unit mg-ext-max">℃</th>':'');
const bright=rows.includes('mg-star')?1:NOTE_DIM;
const shade=shadeNote(bright,performance.now(),ui.tooltip.hidden);
// 지점은 왼쪽에, 별표 안내는 윗줄 시각의 오른쪽 끝에 맞춘다(12-30 사용자).
// 시각과 별표 안내는 모델 이름 열 위의 빈 두 칸(항목 줄, 단위 줄)에 넣어 표를 한 줄 줄인다(12-24 사용자).
ui.tooltip.innerHTML=`<table><thead><tr><th class="mg-tip-time">${formatKst(time)}</th>${head}</tr><tr><th class="mg-tip-note"><span class="mg-tip-place" data-time="${formatKst(time)}"><b>${escapeHtml(placeName())}</b><span class="mg-tip-star" style="opacity:${shade}">*선형보간</span></span></th>${units}</tr></thead><tbody>${rows}</tbody></table>`;
ui.tooltip.hidden=false;
// 툴팁은 스크롤하는 그래프 창 안에 있으므로 스크롤한 만큼 더해 위치를 잡는다.
const scroller=ui.scroller;
const wrap=scroller.getBoundingClientRect();
const box=svg.getBoundingClientRect();
const tipWidth=ui.tooltip.offsetWidth;
const tipHeight=ui.tooltip.offsetHeight;
// 앞의 크기 읽기로 처음 밝기가 정해졌으니, 이제 목표 밝기를 주면 남은 만큼 서서히 바뀐다.
const note=ui.tooltip.querySelector('.mg-tip-star');
note.style.transition=`opacity ${Math.round(Math.abs(bright-shade)/(1-NOTE_DIM)*NOTE_FADE_MS)}ms linear`;
note.style.opacity=bright;
const x=state.frame.x(time);
let left=x+14;
if(left+tipWidth>scroller.clientWidth) left=Math.max(0,x-14-tipWidth);
let top=box.top-wrap.top+scroller.scrollTop+4;
if(event.clientY-box.top>box.height/2) top=box.top-wrap.top+scroller.scrollTop+box.height-tipHeight;
top=Math.min(Math.max(scroller.scrollTop,top),Math.max(scroller.scrollTop,scroller.scrollTop+scroller.clientHeight-tipHeight));
ui.tooltip.style.left=`${left}px`;
ui.tooltip.style.top=`${top}px`;
}

function hideTooltip(){
if(ui.tooltip) ui.tooltip.hidden=true;
if(ui.charts) ui.charts.querySelectorAll('.mg-cross').forEach(line=>line.setAttribute('visibility','hidden'));
}

/* ---------- 카드와 출처 ---------- */

/* 모델 카드(켜고 끄기 + 사이클·선택 격자): 관측(OBS)이 맨 앞, 순서는 MODEL_ORDER로 고정 */
function cardModels(){
return ['obs',...state.models];
}

/* 생산중: 그 모델의 가장 새 사이클이 아직 덜 찼고, 최근 6시간 안에 자료가 더 들어온 경우. 멈춘 옛 사이클은 뺀다. */
function isMaking(model,s){
if(!s || !s.cycle) return false;
const cycles=state.index.models[model].cycles||{},entry=cycles[s.cycle];
if(!entry || entry.complete!==false || Object.keys(cycles).some(cycle=>cycle>s.cycle && Number(cycles[cycle].filled)>0)) return false;
return Date.now()-Date.parse(entry.updated_at)<6*HOUR;
}

/* WeatherNext 3은 격자가 둘이다(12-30 사용자): 기온·이슬점은 0.05도(관측소 값으로 학습, 모델이 고도를 내지 않음),
   나머지 지상은 0.1도. 고층은 0.25도 격자를 0.1도로 보간해 둔 값이다. 고도 칸에는 0.1도 격자에 쓰는 ECMWF 지형을 적고 나머지는 풍선에 적는다. */
function coarseGrid(coarse,place){
if(!coarse || !Number.isFinite(coarse.lat)) return {};
const height=Number.isFinite(coarse.terrain_m)?`${Math.round(coarse.terrain_m)} m`:'-';
return {height:`${height} (0.1°)`,tip:`기온·이슬점: 0.05° 격자, 고도 정보 없음(고도 보정 안 함)\n바람·기압·강수: 0.1° 격자 ${place(coarse.lat,coarse.lon)}, ${height}(ECMWF 지형)\n고층: 0.25° 격자를 위 0.1° 격자로 보간`};
}

/* 모델마다 생산시각과 받은 예측시간·격자 위경도·격자 해발고도. 관측 지점 고도는 소수 둘째 자리까지, 모델 격자는 정수로 적는다(12-22 사용자). */
function cardOf(model,s,station){
const info=infoOf(model),card={model,info,loaded:Boolean(s),on:!state.off.has(model),making:isMaking(model,s)};
const place=(lat,lon)=>Number.isFinite(lat) && Number.isFinite(lon)?`${lat.toFixed(3)}N ${lon.toFixed(3)}E`:'-';
if(model==='obs'){
const missing=!station?'지점만':!s?'읽는 중':s.missing;
return {...card,missing,time:'매시',place:station?place(station.lat,station.lon):'-',height:station&&Number.isFinite(station.elevation_m)?`${station.elevation_m.toFixed(2)} m`:'-'};
}
const missing=!s?'읽는 중':s.missing||(s.cycle?'':'자료 없음');
if(missing) return {...card,cycle:s&&s.cycle,missing,place:'-',height:'-'};
const planned=s.leads&&s.leads.length?s.leads[s.leads.length-1]:null,grid=s.grid||{};
const late=planned!==null && s.lastLead!==null && s.lastLead<planned;
return {...card,cycle:s.cycle,missing:'',time:`<b${late?' class="late"':''}>${s.lastLead===null?'-':s.lastLead}</b> / ${planned===null?'-':planned}h`,
place:place(grid.lat,grid.lon),height:Number.isFinite(grid.terrain_m)?`${Math.round(grid.terrain_m)} m`:'-',...coarseGrid(s.coarse,place)};
}

/* 모델 카드의 생산시각(12-30 사용자: 모델마다 다르게 고르기). 겉은 글자, 누르면 그 모델의 사이클 목록이 뜬다. */
function cyclePick(model,text){
const cycles=Object.entries(state.index.models[model].cycles||{}).filter(([,entry])=>Number(entry.filled)>0).map(([cycle])=>cycle).sort().reverse();
const now=targetOf(model)||'latest',list=now==='latest'||cycles.includes(now)?cycles:[now,...cycles];
const option=(value,label)=>`<option value="${value}"${value===now?' selected':''}>${label}</option>`;
return `<label class="mg-pick mg-cycle-pick${state.picks.has(model)?' own':''}" title="이 모델의 생산시각 고르기"><span class="mg-pick-value">${escapeHtml(text)}</span><select data-cycle-of="${escapeHtml(model)}" aria-label="${escapeHtml(infoOf(model).name)} 생산시각">${option('latest','최신')}${list.map(cycle=>option(cycle,formatCycle(cycle))).join('')}</select></label>`;
}

/* PC는 모델이 열인 표, 휴대폰은 접었을 때 이름 한 줄(표 머리)·펼쳤을 때 모델이 행인 표(mg-rows). */
function renderGridCards(){
const by=new Map(state.series.filter(s=>s.role==='current').map(s=>[s.model,s]));
const station=state.location&&state.location.type==='station'?state.stationById.get(state.location.id):null;
const cards=cardModels().map(model=>cardOf(model,by.get(model),station));
const timeOf=card=>{
if(card.model==='obs' || !card.loaded) return escapeHtml(card.missing||'')||card.time;
return cyclePick(card.model,card.cycle?`${card.cycle.slice(6,8)}일 ${card.cycle.slice(8)}Z`:card.missing)+(card.cycle?` ${card.missing?escapeHtml(card.missing):card.time}`:'');
};
// 생산중 고리는 이름 바로 뒤에, 체크박스는 칸 오른쪽 끝에(12-22 사용자). 고리는 자리를 차지하지 않아 글자가 밀리지 않는다.
const ring=card=>card.making?'<em class="mg-making" role="img" aria-label="생산중" data-tip="생산중"></em>':'';
// 체크박스는 PC에서는 칸 오른쪽 끝, 휴대폰 표에서는 이름 앞(12-22 사용자).
const bar=card=>`<i style="background:${card.info.color}"></i>`;
const box=card=>`<em class="mg-box" style="color:${card.info.color}" aria-hidden="true"></em>`;
const button=(card,names)=>`<button type="button" class="mg-model" data-model="${escapeHtml(card.model)}" aria-pressed="${card.on}" title="${card.on?'끄기':'켜기'}">${names}</button>`;
const tipped=(card,text)=>card.tip?`<span data-tip="${escapeHtml(card.tip)}">${text}</span>`:text;
const off=card=>card.on?'':' class="off"';
const all='모델<button type="button" class="mg-all" data-all="on">전체</button><button type="button" class="mg-all" data-all="off">해제</button>';
const row=(name,value)=>`<tr><th>${name}</th>${cards.map(card=>`<td${off(card)}>${value(card)}</td>`).join('')}</tr>`;
// 표를 새로 그려도 키보드로 고르던 모델에 초점을 남긴다.
const focused=ui.gridCards.contains(document.activeElement)?document.activeElement:null;
const again=focused&&(focused.dataset.cycleOf?`[data-cycle-of="${focused.dataset.cycleOf}"]`:focused.dataset.model?`[data-model="${focused.dataset.model}"]`:`[data-all="${focused.dataset.all}"]`);
const table=focused&&(focused.closest('.mg-rows')?'.mg-rows ':'.mg-columns ');
ui.gridCards.innerHTML=`<table class="mg-columns"><thead><tr><th>${all}</th>${cards.map(card=>`<th${off(card)}>${button(card,`${bar(card)}<span class="mg-full">${escapeHtml(card.info.name)}${ring(card)}</span><span class="mg-brief">${escapeHtml(card.info.short)}</span>${box(card)}`)}</th>`).join('')}</tr></thead><tbody>${
row('모델 생산시각',timeOf)}${row('격자 위경도',card=>tipped(card,card.place))}${row('격자 해발고도',card=>tipped(card,card.height))}</tbody></table>
<table class="mg-rows"><thead><tr><th>${all}</th><th>모델 생산시각</th><th>격자 위경도</th><th>격자 해발고도</th></tr></thead><tbody>${
cards.map(card=>`<tr${off(card)}><th>${button(card,`${box(card)}<span>${escapeHtml(card.info.short)}${ring(card)}</span>`)}</th><td>${timeOf(card)}</td><td>${tipped(card,card.place)}</td><td>${tipped(card,card.height)}</td></tr>`).join('')}</tbody></table>`;
if(again) ui.gridCards.querySelector(table+again)?.focus();
}

function renderFooter(){
const sources=new Set(),extra=new Set();
state.series.forEach(s=>{
const text=s.attribution||'';
const match=text.match(/^Data sourced from (.+)$/i);
if(match) sources.add(match[1]); else if(text) extra.add(text);
});
if(state.location&&state.location.type==='point'&&state.location.elevationSource==='dem'&&state.demAttribution) extra.add(state.demAttribution);
const rows=[
['조작','휠은 위아래 이동, Shift+휠은 그래프 세로축 확대. 두 번 누르면 풀림. 그래프 이름 왼쪽 화살표로 순서 바꾸기. 모델 이름 아래 생산시각을 누르면 그 모델만 다른 생산시각으로 볼 수 있음(위의 자료생산시각을 고르면 모두 다시 맞춰짐). 위도·경도·해발고도는 Enter를 누르거나 칸 밖을 누르면 적용. 지점은 지상과 방재로 나뉘며 이름·번호·주소로 찾기. 지점 옆 지도에서는 지점이나 빈 곳을 눌러 고르기(휠이나 두 손가락으로 확대, 끌어서 이동). 방재 지점은 지도를 확대하면 작은 점으로 나옴.'],
['지난 3일',hasAnalyses()?'생산시각 앞 3일을 관측과 각 모델의 앞선 초기장(+0h)으로 채움. 초기장은 잇지 않고 점으로만 찍음. 6시간(CMC는 12시간) 간격이라 강수·적설과 ▲▼에는 쓰지 않음. 관측의 6시간 강수·적설은 이 기간에도 그리고, 누적은 예보 시작부터 쌓음.':''],
['격자','주변 4개 중 지점과 고도가 가장 비슷한 육지 격자.'],
['기온',state.corr?`격자와 지점의 고도차 100 m마다 ${C.LAPSE_RATE*100}°C 보정. 역전층이나 분지에서는 틀릴 수 있음.`:'모델 격자 값 그대로.'],
['습도','기온과 이슬점으로 계산. AIGFS는 고층 습도로 추정(점선). 영하에서도 관측과 같은 물 기준. 기상청 KIM 그림은 영하에서 얼음 기준이라 습도가 더 높게 적힘(−2°C에서 약 2%p, −13°C에서 약 9%p). 2026년 12월 29일 06UTC까지의 KIM 자료는 그 그림과 같은 얼음 기준.'],
['바람','반깃 5, 깃 10, 삼각기 50 kt.'],
['강수·적설','선은 자료 간격(1·3·6시간)대로 쌓은 누적(왼쪽 축), 막대는 6시간 합(오른쪽 축). 값 표의 6H는 그 시각까지의 지난 6시간 합이고, 예보 시작 뒤 6시간까지는 시작부터의 합. 적설은 밝은 색 막대. 관측은 가장 먼저 시작하는 모델과 같은 시각부터 쌓으며, 강수는 일강수량의 1시간 차, 적설은 1시간마다 적설 깊이가 늘어난 양을 더함(녹거나 가라앉아 줄어든 양은 빼지 않음). 모델 적설은 기상청 적설비 식을 일기도와 같은 구간(3·6·12시간)에 적용하고, 누적은 그 값을 구간 안의 강수 비율로 나눠 쌓음.'],
['▲▼','▲ 낮최고(10~18시), ▼ 아침최저(04~09시). 숫자는 위부터 최고·평균·최저, 「n개」는 남은 모델 수. 모델 하나와 관측은 값이 나온 시각에, 모델 종합은 그 시각들의 평균에 표시.'],
['3시간 값','AIFS·AIGFS의 원자료는 6시간 간격. 2026년 12월 29일 06UTC 자료부터 84시간까지, 12UTC 자료부터 240시간까지는 그 사이 시각을 일기도와 같은 기계학습 값으로 채우고 ▲▼에도 씀.'],
['별표(*)','그 시각 예보가 없는 모델은 앞뒤 예보를 선형보간한 값을 회색으로 적고, 그 값 뒤에 별표를 붙임. 최고·최저와 통계에는 쓰지 않음.'],
['예측력','이 지점의 최근 30일 관측과 1~3일 예보를 비교한 결과.'],
['관측','국내 지상(SFC)·방재(AWS) 지점의 매시 정시자료. 기상청이 품질관리(MQC)로 뺀 값은 비워 두고, 강수·적설은 그 앞뒤 값의 차로 셈. 아침최저·낮최고는 일 통계. 이슬점은 기온과 습도로 계산.'],
['고층관측','백령도, 북강릉, 추풍령, 포항, 창원, 흑산도, 한남(태풍센터), 덕적북리, 안마도에서 하루 2회(위험기상 때 4회) 띄우는 존데. 등압면 기온·고도는 점, 바람은 바람깃으로 OBS에 표시하며, 관측시각 뒤 10~70분에 지점마다 따로 들어옴.'],
['자료 출처',[...sources].join(', ')],
...[...extra].map(text=>['',text])
];
// 재배포 금지 안내는 가이던스에 띄우지 않는다(12-22 사용자: 나중에 일기도 페이지에서만).
const linked=text=>escapeHtml(text).replace('Google LLC, 이용 조건','Google LLC, <a href="https://storage.googleapis.com/weathernext-public/terms-of-use.pdf" target="_blank" rel="noopener">이용 조건</a>');
ui.footer.innerHTML='<dl>'+rows.filter(row=>row[1]).map(([name,text])=>`<dt>${escapeHtml(name)}</dt><dd>${linked(text)}</dd>`).join('')+'</dl>';
}

/* ---------- 시작 ---------- */

async function init(){
buildShell();
state.store=params.get('sample')==='1'?sampleStore():httpStore(dataBase());
if(state.store.sample){
ui.notice.hidden=false;
ui.notice.innerHTML='<b>샘플 자료</b> 화면 확인용으로 만든 가짜 예보입니다. 실제 자료는 <a href="meteogram.html">여기</a>.';
}
const wn3=!state.store.sample && CDSPrivate.base()?wn3Cycles():null;
showStatus('색인을 읽는 중…');
let index=null;
try{
index=await state.store.json(INDEX_KEY,true);
}
catch(error){
showStatus(`색인을 읽지 못했습니다: ${error.message}`,true);
}
const models=index&&index.models?Object.keys(index.models).filter(model=>Object.values(index.models[model].cycles||{}).some(entry=>Number(entry.filled)>0)):[];
if(!models.length){
ui.notice.hidden=false;
ui.notice.innerHTML='아직 Meteogram 자료가 없습니다. 수집이 시작되면 자동으로 보입니다. <a href="meteogram.html?sample=1">샘플 자료로 화면 보기</a>';
if(!ui.status.classList.contains('error')) showStatus('');
return;
}
state.index=index;
const own=await wn3;
if(own){
index.models[WN3]={cycles:own};
models.push(WN3);
}
if(state.wn3Login){
ui.notice.hidden=false;
ui.notice.innerHTML='WeatherNext 3 로그인이 끝났습니다. <a id="mg-wn3-login">다시 로그인</a>';
document.getElementById('mg-wn3-login').href=CDSPrivate.loginUrl(location.href);
}
state.models=models.sort((a,b)=>(MODEL_ORDER.indexOf(a)+1||99)-(MODEL_ORDER.indexOf(b)+1||99));
let surface=[];
try{
const stations=await state.store.json(index.stations||STATIONS_KEY,true);
surface=stations&&stations.stations||[];
}
catch(error){}
setStations(surface,[]);
// 방재 지점을 여는 주소가 아니면 그 목록을 기다리지 않고 먼저 그린다.
const every=everyStation().then(list=>setStations(surface,list));
if(params.get('stn') && !state.stationById.has(params.get('stn')) || !surface.length) await every;
fillCycles();
syncPicks();
renderGridCards();
showStatus('');
const lat=Number(params.get('lat')),lon=Number(params.get('lon'));
if(params.has('lat') && params.has('lon') && C.insideBox(lat,lon,index.box)){
ui.lat.value=lat;
ui.lon.value=lon;
if(params.has('elev')) ui.elev.value=params.get('elev');
submitPoint();
return;
}
const wanted=params.get('stn');
const id=state.stationById.has(wanted)?wanted:state.stationById.has('47108')?'47108':state.stations[0]&&state.stations[0].id;
if(id) setLocation({type:'station',id});
else{
ui.lat.value='37.5714';
ui.lon.value='126.9658';
submitPoint();
}
}

document.addEventListener('DOMContentLoaded',init);
})();
