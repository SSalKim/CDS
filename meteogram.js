/* Meteogram 단독 페이지: 지점(사이드 패널 지점 묶음) 또는 사용자 위경도(격자 파일 Range 읽기)의
   모델별 시계열을 SVG로 그린다. 계산 규칙은 meteogram-core.js에 있다.
   주소 인자: stn=47108 | lat=..&lon=..[&elev=..], cycle=YYYYMMDDHH, off=aifs,cmc, days=15, pbin=6|0,
   prev=1, sample=1(샘플 자료), base=https://.../(자료 주소 바꾸기) */
(function(){
'use strict';

const C=window.MeteogramCore;
const R2_BASE='https://cds.uzo1o1.party/';
const INDEX_KEY='meteogram/index.json';
const STATIONS_KEY='meteogram/stations.json';
const HOUR=C.HOUR_MS;
const KST=9*HOUR;
const MODEL_ORDER=['ecmwf','aifs','gfs','aigfs','cmc','ukmo','icon','kim'];
const MODEL_INFO={
ecmwf:{name:'ECMWF',color:'#e11d2e'},
aifs:{name:'AIFS',color:'#f472b6'},
gfs:{name:'GFS',color:'#16a34a'},
aigfs:{name:'AIGFS',color:'#84cc16',estimatedDew:true},
cmc:{name:'CMC',color:'#0891b2'},
ukmo:{name:'UKMO',color:'#ca8a04'},
icon:{name:'ICON',color:'#9333ea'},
kim:{name:'KIM',color:'#f97316'}
};
const RULE_TEXT={
land_min_elevation_diff:'육지, 고도차 최소',
land_nearest:'육지, 가장 가까움(고도 없음)',
all_sea_nearest:'모두 바다, 가장 가까움'
};
const WEEKDAYS=['일','월','화','수','목','금','토'];
const DAY_OPTIONS=[3,5,7,10,15];
const PANELS=[
{id:'t2m',title:'2 m 기온',unit:'°C',minSpan:6,extremes:true,value:(s,k)=>pairAt(s,k).t},
{id:'rh',title:'2 m 상대습도',unit:'%',fixed:[0,100],value:(s,k)=>s.rh[k]},
{id:'wind',title:'10 m 풍속',unit:'m/s',minSpan:6,zero:true,barbs:true,value:(s,k)=>s.speed[k]},
{id:'precip',title:'강수',unit:'mm',bars:true,zero:true,minSpan:2},
{id:'mslp',title:'해면기압',unit:'hPa',minSpan:10,value:(s,k)=>s.values.mslp[k]}
];

const params=new URLSearchParams(location.search);
function defaultDays(){
return window.matchMedia && window.matchMedia('(max-width:640px)').matches?7:15;
}
const state={
store:null,index:null,stations:[],stationById:new Map(),models:[],
off:new Set((params.get('off')||'').split(',').filter(Boolean)),
target:params.get('cycle')||'',
days:DAY_OPTIONS.includes(Number(params.get('days')))?Number(params.get('days')):defaultDays(),
precipBin:params.get('pbin')==='0'?0:6,
prev:params.get('prev')==='1',
// 기온 고도 보정은 항상 켠다(12-18 사용자).
corr:true,
ext:params.get('ext')!=='0',
zoom:null,
location:null,
series:[],
errors:[],
loadSeq:0,
dem:null,
caches:{json:new Map(),grid:new Map(),point:new Map()}
};
const ui={};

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
async range(key,start,end){
if(whole.has(key)) return (await whole.get(key)).slice(start,end+1);
const response=await fetch(base+key,{headers:{Range:`bytes=${start}-${end}`}});
if(response.status===206) return response.arrayBuffer();
if(response.status===200){
// Range를 무시하는 서버: 한 번 통째로 받아 두고 잘라 쓴다.
const body=response.arrayBuffer();
whole.set(key,body);
return (await body).slice(start,end+1);
}
throw new Error(`${key}: HTTP ${response.status}`);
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

async function readHeader(key,parse,first){
let prefix=await state.store.range(key,0,first-1);
let parsed=parse(prefix);
if(parsed.need){
prefix=await state.store.range(key,0,parsed.need-1);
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

async function loadSeries(model,cycle,location,role){
const entry=state.index.models[model].cycles[cycle];
const base={model,cycle,role,info:MODEL_INFO[model]||{name:model.toUpperCase(),color:'#475569'}};
if(location.type==='station'){
const pack=await loadJson(entry.stations);
const station=pack && pack.stations && pack.stations[location.id];
if(!station) return {...base,missing:'이 지점 자료 없음'};
const values={};
C.FIELDS.forEach(field=>{values[field.name]=station[field.name]||[];});
return finish({...base,leads:pack.leads,values,extremeStart:pack.extreme_start||null,grid:station.grid,attribution:pack.attribution});
}
const {header,dataOffset}=await gridHeader(entry.grid);
if(!C.insideGrid(header,location.lat,location.lon)) return {...base,missing:'격자 영역 밖'};
const chosen=C.selectPoint(header,location.lat,location.lon,location.elevation);
const range=C.pointRange(header,dataOffset,chosen.j,chosen.i);
const key=`${entry.grid}#${chosen.j},${chosen.i}`;
const buffer=await cached(state.caches.point,key,()=>state.store.range(entry.grid,range.start,range.end));
const {candidates,...grid}=chosen;
return finish({...base,leads:header.leads,values:C.decodePoint(buffer,header),extremeStart:header.extreme_start||null,grid,
attribution:header.attribution,note:header.grid_note});
}

function finish(series){
const start=C.cycleTime(series.cycle);
series.times=series.leads.map(lead=>start+lead*HOUR);
series.speed=series.leads.map((lead,k)=>C.windSpeed(series.values.u10[k],series.values.v10[k]));
series.direction=series.leads.map((lead,k)=>C.windDirection(series.values.u10[k],series.values.v10[k]));
// 상대습도는 모델 격자의 기온·이슬점 그대로로 계산한다(고도 보정은 기온에만 하므로 습도에 섞지 않는다).
series.rh=series.leads.map((lead,k)=>C.relativeHumidity(series.values.t2m[k],series.values.td2m[k]));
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

function correctionOf(series){
return C.heightCorrection(series.grid&&series.grid.terrain_m,locationElevation());
}

/* 최고·최저기온 구간(고도 보정이 켜져 있으면 같은 값만큼 옮김). 자료가 없으면 빈 목록. */
function extremesOf(series){
const shift=state.corr?correctionOf(series):null;
const key=String(shift);
if(!series.extremeCache || series.extremeCache.key!==key){
const items=C.extremeWindows(series.cycle,series.leads,series.extremeStart,
series.values.tmax,series.values.tmin,series.values.t2m,shift);
series.extremeCache={key,items,days:C.dailyExtremes(items)};
}
return series.extremeCache.items;
}

/* 하루(KST) 최고·최저 목록 */
function dailyOf(series){
extremesOf(series);
return series.extremeCache.days;
}

function pairAt(series,k){
const correction=state.corr?correctionOf(series):null;
return C.correctedPair(series.values.t2m[k],series.values.td2m[k],correction);
}

/* ---------- 형식 ---------- */

function pad(value){return String(value).padStart(2,'0');}

function kstParts(time){
const d=new Date(time+KST);
return {y:d.getUTCFullYear(),m:d.getUTCMonth()+1,d:d.getUTCDate(),h:d.getUTCHours(),w:d.getUTCDay()};
}

function formatKst(time){
const p=kstParts(time);
return `${p.m}/${p.d}(${WEEKDAYS[p.w]}) ${pad(p.h)}시`;
}

function formatCycle(cycle){
return `${cycle.slice(4,6)}/${cycle.slice(6,8)} ${cycle.slice(8,10)}UTC`;
}

function fixed(value,digits){
return value===null || value===undefined || !Number.isFinite(value)?'-':value.toFixed(digits);
}

/* 해발고도: 메타정보 값을 소수 둘째 자리까지 그대로(772.43m, 85.8m) */
function meters(value){
if(value===null || value===undefined || !Number.isFinite(Number(value))) return '-';
return `${Number(Number(value).toFixed(2))}m`;
}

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

function labelled(text,control){
return el('label',{className:'mg-field'},[el('span',{text}),control]);
}

function buildShell(){
const root=document.getElementById('meteogramApp');
ui.station=el('select',{id:'mgStation','aria-label':'지점',onchange:()=>{
if(ui.station.value) setLocation({type:'station',id:ui.station.value});
}});
ui.lat=el('input',{type:'number',step:'0.0001',min:C.BOX.south,max:C.BOX.north,placeholder:'위도',inputmode:'decimal','aria-label':'위도',oninput:clearAutoElevation});
ui.lon=el('input',{type:'number',step:'0.0001',min:C.BOX.west,max:C.BOX.east,placeholder:'경도',inputmode:'decimal','aria-label':'경도',oninput:clearAutoElevation});
ui.elev=el('input',{type:'number',step:'1',placeholder:'자동',inputmode:'decimal','aria-label':'해발고도(m)',oninput:()=>{ui.elev.dataset.auto='';}});
const pointForm=el('form',{className:'mg-point',onsubmit:event=>{event.preventDefault();submitPoint();}},[
labelled('위도',ui.lat),labelled('경도',ui.lon),labelled('고도(m)',ui.elev),
el('button',{type:'submit',className:'mg-button primary',text:'보기'}),
navigator.geolocation?el('button',{type:'button',className:'mg-button',text:'내 위치',onclick:useMyLocation}):null
]);
ui.cycle=el('select',{'aria-label':'기준 사이클',onchange:()=>{state.target=ui.cycle.value;reload();}});
ui.days=el('select',{'aria-label':'표시 기간',onchange:()=>{state.days=Number(ui.days.value);state.zoom=null;syncUrl();renderCharts();}},
DAY_OPTIONS.map(day=>el('option',{value:day,text:day===15?'15일(전체)':`${day}일`,selected:day===state.days})));
ui.pbin=el('select',{'aria-label':'강수 구간',onchange:()=>{state.precipBin=Number(ui.pbin.value);syncUrl();renderCharts();}},[
el('option',{value:6,text:'6시간 합',selected:state.precipBin===6}),
el('option',{value:0,text:'모델 원래 간격',selected:state.precipBin===0})
]);
ui.prev=el('input',{type:'checkbox',checked:state.prev,onchange:()=>{state.prev=ui.prev.checked;reload();}});
ui.ext=el('input',{type:'checkbox',checked:state.ext,onchange:()=>{state.ext=ui.ext.checked;syncUrl();renderAll();}});
ui.zoomReset=el('button',{type:'button',className:'mg-button',text:'전체 보기',hidden:true,onclick:()=>{state.zoom=null;renderCharts();}});
ui.gridCards=el('div',{className:'mg-grid-cards'});
ui.gridMenu=el('details',{className:'mg-grid-menu'},[
el('summary',{className:'mg-button',text:'모델별 선택 격자'}),
el('div',{className:'mg-grid-pop'},[ui.gridCards])
]);
document.addEventListener('pointerdown',event=>{
if(ui.gridMenu.open && !ui.gridMenu.contains(event.target)) ui.gridMenu.open=false;
});
document.addEventListener('keydown',event=>{if(event.key==='Escape') ui.gridMenu.open=false;});
ui.models=el('div',{className:'mg-models',role:'group','aria-label':'모델'});
ui.title=el('h2',{className:'mg-place'});
ui.status=el('div',{className:'mg-status',role:'status'});
ui.axis=el('div',{className:'mg-axis'});
ui.charts=el('div',{className:'mg-charts'});
ui.tooltip=el('div',{className:'mg-tooltip',hidden:true});
ui.footer=el('footer',{className:'mg-footer'});
ui.notice=el('div',{className:'mg-notice',hidden:true});
const header=el('header',{className:'mg-header'},[
el('div',{className:'mg-brand'},[el('h1',{text:'지점 예보 그래프'}),el('span',{className:'mg-sub',text:'Meteogram · 시각은 KST'})]),
el('a',{className:'mg-home',href:'index.html',text:'일기도로'})
]);
const controls=el('section',{className:'mg-controls'},[
el('div',{className:'mg-row'},[labelled('지점',ui.station),pointForm]),
el('div',{className:'mg-row'},[
labelled('기준 사이클',ui.cycle),labelled('기간',ui.days),labelled('강수',ui.pbin),
el('label',{className:'mg-check'},[ui.prev,el('span',{text:'직전 사이클 겹쳐 보기'})]),
el('label',{className:'mg-check',title:'하루(KST) 최고기온을 ▲, 최저기온을 ▼로 기온 그래프에 찍습니다. 모델이 낸 구간 최고·최저에서 고릅니다. AIFS·AIGFS는 자료가 없습니다.'},[ui.ext,el('span',{text:'최고·최저기온'})]),
ui.gridMenu,ui.zoomReset
]),
ui.models
]);
root.replaceChildren(header,ui.notice,controls,ui.title,ui.status,
el('div',{className:'mg-chart-wrap'},[ui.axis,ui.charts,ui.tooltip]),
el('p',{className:'mg-hint',text:'그래프 위에서 휠(휴대폰은 두 손가락)로 확대·축소, 끌어서 옮기기, 두 번 눌러 전체 보기.'}),ui.footer);
bindZoom(ui.charts);
let resizeTimer=null;
window.addEventListener('resize',()=>{clearTimeout(resizeTimer);resizeTimer=setTimeout(renderCharts,120);});
}

function clearAutoElevation(){
if(ui.elev.dataset.auto){
ui.elev.value='';
ui.elev.dataset.auto='';
}
}

function fillStations(){
ui.station.replaceChildren(el('option',{value:'',text:state.stations.length?'지점 선택':'지점 목록 없음'}));
const groups=new Map();
state.stations.forEach(station=>{
const key=station.group||station.id;
if(!groups.has(key)) groups.set(key,[]);
groups.get(key).push(station);
});
groups.forEach((list,key)=>{
const head=state.stationById.get(key);
const group=el('optgroup',{label:head?head.name:key});
list.forEach(station=>group.appendChild(el('option',{value:station.id,text:`${pad(station.stn).padStart(3,'0')} ${station.name}`})));
ui.station.appendChild(group);
});
}

function fillCycles(){
const cycles=new Set();
state.models.forEach(model=>Object.entries(state.index.models[model].cycles||{}).forEach(([cycle,entry])=>{
if(Number(entry.filled)>0) cycles.add(cycle);
}));
const sorted=[...cycles].sort().reverse();
if(state.target && !cycles.has(state.target)) state.target='';
ui.cycle.replaceChildren(el('option',{value:'',text:'최신(모델별)'}),
...sorted.map(cycle=>el('option',{value:cycle,text:`${cycle.slice(0,4)}-${formatCycle(cycle)}`,selected:cycle===state.target})));
}

function fillModels(){
ui.models.replaceChildren(...state.models.map(model=>{
const info=MODEL_INFO[model]||{name:model,color:'#475569'};
const button=el('button',{type:'button',className:'mg-chip','aria-pressed':String(!state.off.has(model)),onclick:()=>{
if(state.off.has(model)) state.off.delete(model); else state.off.add(model);
button.setAttribute('aria-pressed',String(!state.off.has(model)));
syncUrl();
renderAll();
}},[el('i',{style:`background:${info.color}`}),el('span',{text:info.name})]);
button.dataset.model=model;
return button;
}));
}

/* ---------- 위치 ---------- */

function setLocation(location){
state.location=location;
if(location.type==='station'){
ui.station.value=location.id;
ui.lat.value='';
ui.lon.value='';
ui.elev.value='';
ui.elev.dataset.auto='';
}
else{
ui.station.value='';
ui.lat.value=location.lat;
ui.lon.value=location.lon;
ui.elev.value=location.elevation===null?'':location.elevation;
ui.elev.dataset.auto=location.elevationSource==='dem'?'1':'';
}
reload();
}

async function submitPoint(){
const lat=Number(ui.lat.value),lon=Number(ui.lon.value);
if(ui.lat.value==='' || ui.lon.value==='' || !C.insideBox(lat,lon,state.index&&state.index.box)){
const box=(state.index&&state.index.box)||C.BOX;
showStatus(`위경도는 북위 ${box.south}~${box.north}°, 동경 ${box.west}~${box.east}° 안이어야 합니다.`,true);
return;
}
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
setLocation({type:'point',lat:Math.round(lat*10000)/10000,lon:Math.round(lon*10000)/10000,elevation,elevationSource:source});
}

function useMyLocation(){
navigator.geolocation.getCurrentPosition(position=>{
ui.lat.value=position.coords.latitude.toFixed(4);
ui.lon.value=position.coords.longitude.toFixed(4);
ui.elev.value='';
ui.elev.dataset.auto='';
submitPoint();
},error=>showStatus(`위치를 가져오지 못했습니다: ${error.message}`,true),{timeout:10000,maximumAge:600000});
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
if(state.off.size) next.set('off',[...state.off].join(','));
if(state.days!==defaultDays()) next.set('days',state.days);
if(state.precipBin===0) next.set('pbin','0');
if(state.prev) next.set('prev','1');
if(!state.ext) next.set('ext','0');
const query=next.toString();
history.replaceState(null,'',location.pathname+(query?'?'+query:''));
}

/* ---------- 읽기와 그리기 ---------- */

function showStatus(text,error){
ui.status.textContent=text||'';
ui.status.classList.toggle('error',Boolean(error));
}

async function reload(){
syncUrl();
renderTitle();
const loc=state.location;
if(!loc){
state.series=[];
renderAll();
return;
}
const seq=++state.loadSeq;
showStatus('자료를 읽는 중…');
const jobs=[];
state.models.forEach(model=>{
const choice=C.chooseCycle(state.index.models[model],state.target);
if(!choice.cycle) return;
jobs.push(loadSeries(model,choice.cycle,loc,'current'));
if(state.prev && choice.previous) jobs.push(loadSeries(model,choice.previous,loc,'previous'));
});
const results=await Promise.allSettled(jobs);
if(seq!==state.loadSeq) return;
state.series=[];
state.errors=[];
results.forEach(result=>{
if(result.status==='fulfilled') state.series.push(result.value);
else state.errors.push(result.reason&&result.reason.message||String(result.reason));
});
const failed=state.errors.length?`읽기 실패 ${state.errors.length}건: ${state.errors[0]}`:'';
showStatus(failed,Boolean(failed));
renderAll();
}

function renderAll(){
renderTitle();
renderCharts();
renderGridCards();
renderFooter();
}

function renderTitle(){
const loc=state.location;
if(!loc){
ui.title.textContent='지점을 고르거나 위경도를 입력하세요';
return;
}
if(loc.type==='station'){
const station=state.stationById.get(loc.id);
ui.title.innerHTML=station?`${String(station.stn).padStart(3,'0')} ${escapeHtml(station.name)} <small>${station.lat.toFixed(4)}N ${station.lon.toFixed(4)}E ${meters(station.elevation_m)}</small>`:escapeHtml(loc.id);
return;
}
const source={dem:'지형자료',user:'직접 입력',none:'고도 없음'}[loc.elevationSource]||'';
ui.title.innerHTML=`사용자 지점 <small>${loc.lat.toFixed(4)}N ${loc.lon.toFixed(4)}E ${loc.elevation===null?'고도 없음':meters(loc.elevation)}${source?` (${source})`:''}</small>`;
}

function visibleSeries(){
return state.series.filter(series=>!series.missing && !state.off.has(series.model));
}

function orderSeries(list){
return list.sort((a,b)=>MODEL_ORDER.indexOf(a.model)-MODEL_ORDER.indexOf(b.model) || (a.role==='current'?-1:1));
}

function timeDomain(list){
const current=list.filter(series=>series.role==='current');
if(!current.length) return null;
const start=Math.min(...current.map(series=>series.times[0]));
const latest=Math.max(...current.map(series=>series.times[series.times.length-1]));
return {start,end:Math.min(latest,start+state.days*24*HOUR)};
}

function renderCharts(){
const list=orderSeries(visibleSeries());
hideTooltip();
const domain=timeDomain(list);
if(!domain){
ui.axis.replaceChildren();
ui.charts.replaceChildren(el('div',{className:'mg-empty',text:state.location?'표시할 자료가 없습니다.':''}));
return;
}
const width=Math.max(320,ui.charts.clientWidth||document.documentElement.clientWidth-24);
const compact=width<640;
state.full=domain;
if(state.zoom) state.zoom=C.panWindow(state.zoom,domain,0);
if(state.zoom && state.zoom.start<=domain.start && state.zoom.end>=domain.end) state.zoom=null;
const view=state.zoom||domain;
ui.zoomReset.hidden=!state.zoom;
const frame={width,left:compact?36:46,right:compact?8:14,start:view.start,end:view.end};
frame.x=time=>frame.left+(time-frame.start)/(frame.end-frame.start)*(frame.width-frame.left-frame.right);
frame.time=x=>frame.start+(x-frame.left)/(frame.width-frame.left-frame.right)*(frame.end-frame.start);
state.frame=frame;
state.visible=list;
ui.axis.innerHTML=axisSvg(frame,compact);
ui.charts.innerHTML=PANELS.map(panel=>panelSvg(panel,list,frame,compact)).join('');
ui.charts.querySelectorAll('svg').forEach(svg=>{
svg.addEventListener('pointermove',onPointer);
svg.addEventListener('pointerdown',onPointer);
svg.addEventListener('pointerleave',event=>{if(event.pointerType==='mouse') hideTooltip();});
});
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

function panelGeometry(panel,compact){
const top=18;
const rows=panel.barbs?barbModels().length:0;
const rowHeight=compact?20:22;
const barbBand=rows?rows*rowHeight+4:0;
const plot=compact?92:118;
return {top:top+barbBand,barbY:top+rowHeight/2+2,rowHeight,height:top+barbBand+plot+6,plot};
}

/* 바람깃을 그릴 모델: 켜진 모델의 현재 사이클 전부(모델 순서대로 한 줄씩) */
function barbModels(){
return (state.visible||[]).filter(s=>s.role==='current');
}

function precipFor(series){
return C.precipBars(series.cycle,series.leads,series.values.precip,state.precipBin||null);
}

function panelSvg(panel,list,frame,compact){
const geometry=panelGeometry(panel,compact);
const series=panel.bars?list.filter(s=>s.role==='current'):list;
let min=Infinity,max=-Infinity;
const bars=new Map();
series.forEach(s=>{
if(panel.bars){
const items=precipFor(s);
bars.set(s,items);
items.forEach(item=>{if(item.value!==null && item.end>frame.start && item.start<frame.end){max=Math.max(max,item.value);min=Math.min(min,item.value);}});
}
else{
s.times.forEach((time,k)=>{
const value=panel.value(s,k);
if(value===null || value===undefined || time<frame.start || time>frame.end) return;
min=Math.min(min,value);
max=Math.max(max,value);
});
if(panel.extremes && state.ext && s.role==='current'){
dailyOf(s).forEach(day=>{
[day.max,day.min].forEach(mark=>{
if(mark.time<frame.start || mark.time>frame.end) return;
min=Math.min(min,mark.value);
max=Math.max(max,mark.value);
});
});
}
}
});
const scale=panel.fixed?fixedScale(panel.fixed,compact?3:5):C.niceScale(min,max,compact?3:4,{zero:panel.zero,minSpan:panel.minSpan,fallbackMin:0,fallbackMax:panel.minSpan});
const y=value=>geometry.top+geometry.plot-(value-scale.min)/(scale.max-scale.min)*geometry.plot;
const right=frame.width-frame.right;
const unit=panel.bars?(state.precipBin?`mm/${state.precipBin}h`:'mm/구간'):panel.unit;
let out=`<svg class="mg-panel" data-panel="${panel.id}" width="${frame.width}" height="${geometry.height}" role="img" aria-label="${panel.title}">`;
out+=`<defs><clipPath id="mgClip-${panel.id}"><rect x="${frame.left}" y="0" width="${right-frame.left}" height="${geometry.height}"/></clipPath></defs>`;
const corrected=state.corr&&panel.id==='t2m';
out+=`<text class="mg-panel-title" x="${frame.left}" y="12">${panel.title} <tspan class="mg-unit">(${unit})</tspan>${corrected?' <tspan class="mg-corr">고도 보정</tspan>':''}</text>`;
const {ticks}=timeTicks(frame);
ticks.forEach(time=>{
const x=frame.x(time).toFixed(1);
const day=kstParts(time).h===0;
out+=`<line class="${day?'mg-grid-day':'mg-grid'}" x1="${x}" x2="${x}" y1="${geometry.top}" y2="${geometry.top+geometry.plot}"/>`;
});
scale.ticks.forEach(value=>{
const py=y(value).toFixed(1);
out+=`<line class="mg-grid${value===0&&!panel.zero?' mg-zero':''}" x1="${frame.left}" x2="${right}" y1="${py}" y2="${py}"/>`;
out+=`<text class="mg-ytick" x="${frame.left-4}" y="${(Number(py)+3.5).toFixed(1)}" text-anchor="end">${formatTick(value,scale.step)}</text>`;
});
out+=`<g clip-path="url(#mgClip-${panel.id})">`;
if(panel.bars){
const n=series.length||1;
series.forEach((s,slot)=>{
bars.get(s).forEach(item=>{
if(item.value===null || item.value<=0 || item.end<=frame.start || item.start>=frame.end) return;
const x0=frame.x(item.start),x1=frame.x(item.end);
const w=(x1-x0)/n;
const top=y(item.value);
out+=`<rect x="${(x0+slot*w+0.4).toFixed(1)}" y="${top.toFixed(1)}" width="${Math.max(0.8,w-0.8).toFixed(1)}" height="${(y(0)-top).toFixed(1)}" fill="${s.info.color}"/>`;
});
});
}
else{
series.slice().reverse().forEach(s=>{
const dashed=s.role==='previous' || (panel.id==='rh' && s.info.estimatedDew);
let path='';
let dots='';
let open=false;
let lastDot=-Infinity;
const r=compact?1.5:1.8;
s.times.forEach((time,k)=>{
const value=panel.value(s,k);
if(value===null || value===undefined){open=false;return;}
const px=frame.x(time),py=y(value);
path+=`${open?'L':'M'}${px.toFixed(1)} ${py.toFixed(1)}`;
open=true;
// 점은 리드마다 찍되 서로 4 px보다 가까우면 건너뛴다(15일 1시간 간격에서 선이 점으로 덮이지 않게).
if(s.role==='current' && px>=frame.left-r && px<=right+r && px-lastDot>=4){
dots+=`M${(px-r).toFixed(1)} ${py.toFixed(1)}a${r} ${r} 0 1 0 ${2*r} 0a${r} ${r} 0 1 0 ${-2*r} 0`;
lastDot=px;
}
});
if(path) out+=`<path class="mg-line${s.role==='previous'?' prev':''}" d="${path}" stroke="${s.info.color}"${dashed?' stroke-dasharray="5 3"':''}/>`;
if(dots) out+=`<path class="mg-dot" d="${dots}" fill="${s.info.color}"/>`;
});
if(panel.extremes && state.ext){
// 하루(KST) 최고 ▲·최저 ▼: 그 값이 나온 구간 가운데에 모델 색으로. 직전 사이클은 그리지 않는다.
const r=compact?3.6:4.2;
series.filter(s=>s.role==='current').slice().reverse().forEach(s=>{
let up='',down='';
dailyOf(s).forEach(day=>{
if(day.max.time>=frame.start && day.max.time<=frame.end){
const x=frame.x(day.max.time),py=y(day.max.value);
up+=`M${x.toFixed(1)} ${(py-r).toFixed(1)}L${(x+r).toFixed(1)} ${(py+r*0.8).toFixed(1)}L${(x-r).toFixed(1)} ${(py+r*0.8).toFixed(1)}Z`;
}
if(day.min.time>=frame.start && day.min.time<=frame.end){
const x=frame.x(day.min.time),py=y(day.min.value);
down+=`M${x.toFixed(1)} ${(py+r).toFixed(1)}L${(x+r).toFixed(1)} ${(py-r*0.8).toFixed(1)}L${(x-r).toFixed(1)} ${(py-r*0.8).toFixed(1)}Z`;
}
});
if(up||down) out+=`<path class="mg-extreme" d="${up}${down}" fill="${s.info.color}"/>`;
});
}
}
if(panel.barbs){
const spacing=compact?15:17;
barbModels().forEach((s,row)=>{
const rowY=geometry.barbY+row*geometry.rowHeight;
let lastX=-Infinity;
s.times.forEach((time,k)=>{
if(time<frame.start || time>frame.end || s.speed[k]===null) return;
const x=frame.x(time);
if(x-lastX<spacing) return;
lastX=x;
out+=barbSvg(x,rowY,s.speed[k]*1.943844,s.direction[k],s.info.color);
});
});
}
out+='</g>';
if(panel.barbs){
// 줄마다 모델 이름(왼쪽 여백)
barbModels().forEach((s,row)=>{
const rowY=geometry.barbY+row*geometry.rowHeight;
out+=`<text class="mg-barb-name" x="${frame.left-4}" y="${(rowY+3.5).toFixed(1)}" text-anchor="end" fill="${s.info.color}">${escapeHtml(s.info.name.slice(0,compact?3:5))}</text>`;
});
}
out+=`<line class="mg-cross" x1="0" x2="0" y1="${geometry.top}" y2="${geometry.top+geometry.plot}" visibility="hidden"/>`;
out+=`<rect class="mg-hit" x="${frame.left}" y="0" width="${right-frame.left}" height="${geometry.height}"/>`;
return out+'</svg>';
}

function fixedScale([min,max],count){
const step=(max-min)/(count-1);
return {min,max,step,ticks:Array.from({length:count},(_,k)=>min+k*step)};
}

function formatTick(value,step){
const digits=step<1?(step<0.1?2:1):0;
return value.toFixed(digits);
}

/* 북반구 바람깃: 깃대는 바람이 불어오는 쪽, 깃은 깃대의 시계 방향 쪽. 단위 kt(반깃 5, 깃 10, 삼각기 50). */
function barbSvg(x,y,knots,direction,color){
const kt=Math.round(knots/5)*5;
if(kt<5) return `<circle cx="${x.toFixed(1)}" cy="${y}" r="2.6" fill="none" stroke="${color}" stroke-width="1.2"/>`;
const length=13;
const rad=direction*Math.PI/180;
const dx=Math.sin(rad),dy=-Math.cos(rad);
const px=-dy,py=dx;
const baseX=x-dx*length/2,baseY=y-dy*length/2;
const tipX=baseX+dx*length,tipY=baseY+dy*length;
let out=`<g class="mg-barb" stroke="${color}" fill="${color}"><line x1="${baseX.toFixed(1)}" y1="${baseY.toFixed(1)}" x2="${tipX.toFixed(1)}" y2="${tipY.toFixed(1)}"/>`;
let rest=kt;
let pos=0;
const feather=6;
const at=offset=>({x:tipX-dx*offset,y:tipY-dy*offset});
while(rest>=50){
const a=at(pos),b=at(pos+3.5);
out+=`<polygon points="${a.x.toFixed(1)},${a.y.toFixed(1)} ${(a.x+px*feather).toFixed(1)},${(a.y+py*feather).toFixed(1)} ${b.x.toFixed(1)},${b.y.toFixed(1)}" stroke-width="0.5"/>`;
pos+=4.5;
rest-=50;
}
while(rest>=10){
const a=at(pos);
out+=`<line x1="${a.x.toFixed(1)}" y1="${a.y.toFixed(1)}" x2="${(a.x+px*feather+dx*1.5).toFixed(1)}" y2="${(a.y+py*feather+dy*1.5).toFixed(1)}"/>`;
pos+=2.6;
rest-=10;
}
if(rest>=5){
if(pos===0) pos=2.6;
const a=at(pos);
out+=`<line x1="${a.x.toFixed(1)}" y1="${a.y.toFixed(1)}" x2="${(a.x+px*feather/2+dx*0.75).toFixed(1)}" y2="${(a.y+py*feather/2+dy*0.75).toFixed(1)}"/>`;
}
return out+'</g>';
}

/* ---------- 확대·축소(휠, 두 손가락)와 끌어 옮기기 ---------- */

const drag={active:false,pointers:new Map(),startX:0,startView:null,pinch:null};
const MIN_ZOOM_SPAN=12*HOUR;

function currentView(){
return state.zoom||state.full;
}

function setView(view){
state.zoom=view;
renderCharts();
}

function plotX(clientX){
const box=ui.charts.getBoundingClientRect();
return clientX-box.left;
}

function bindZoom(target){
target.addEventListener('wheel',event=>{
const frame=state.frame;
if(!frame || !state.full) return;
const x=plotX(event.clientX);
if(x<frame.left || x>frame.width-frame.right) return;
const view=currentView();
const zoomingOut=event.deltaY>0;
// 이미 전체 보기에서 더 줄이면 페이지가 그대로 내려가게 둔다.
if(zoomingOut && !state.zoom) return;
event.preventDefault();
const factor=Math.pow(1.0015,Math.max(-300,Math.min(300,event.deltaY*(event.deltaMode===1?33:1))));
setView(C.zoomWindow(view,state.full,frame.time(x),factor,MIN_ZOOM_SPAN));
},{passive:false});
target.addEventListener('pointerdown',event=>{
if(!state.frame || (event.pointerType==='mouse' && event.button!==0)) return;
drag.pointers.set(event.pointerId,event.clientX);
if(drag.pointers.size===2){
const [a,b]=[...drag.pointers.values()];
drag.pinch={distance:Math.abs(a-b)||1,center:state.frame.time(plotX((a+b)/2)),view:currentView()};
drag.active=true;
}
else if(drag.pointers.size===1){
drag.startX=event.clientX;
drag.startView=currentView();
drag.moved=false;
}
});
target.addEventListener('pointermove',event=>{
if(!drag.pointers.has(event.pointerId) || !state.frame) return;
drag.pointers.set(event.pointerId,event.clientX);
const frame=state.frame;
const msPerPx=(frame.end-frame.start)/(frame.width-frame.left-frame.right);
if(drag.pinch && drag.pointers.size===2){
const [a,b]=[...drag.pointers.values()];
const factor=drag.pinch.distance/(Math.abs(a-b)||1);
setView(C.zoomWindow(drag.pinch.view,state.full,drag.pinch.center,factor,MIN_ZOOM_SPAN));
return;
}
// 확대한 상태에서만 옆으로 끌어 옮긴다(세로 끌기는 브라우저가 페이지 스크롤로 가져간다).
if(!state.zoom || !drag.startView) return;
const dx=event.clientX-drag.startX;
if(!drag.moved && Math.abs(dx)<4) return;
drag.moved=true;
drag.active=true;
target.setPointerCapture && target.setPointerCapture(event.pointerId);
setView(C.panWindow(drag.startView,state.full,-dx*msPerPx));
});
const end=event=>{
drag.pointers.delete(event.pointerId);
if(drag.pointers.size<2) drag.pinch=null;
if(!drag.pointers.size){
drag.startView=null;
setTimeout(()=>{drag.active=false;},0);
}
};
target.addEventListener('pointerup',end);
target.addEventListener('pointercancel',end);
target.addEventListener('dblclick',()=>{if(state.zoom){state.zoom=null;renderCharts();}});
}

/* ---------- 값 읽기(마우스·터치) ---------- */

function onPointer(event){
const frame=state.frame;
if(!frame) return;
const svg=event.currentTarget;
const box=svg.getBoundingClientRect();
const x=event.clientX-box.left;
if(x<frame.left || x>frame.width-frame.right){hideTooltip();return;}
if(drag.active){hideTooltip();return;}
const raw=frame.time(x);
// 확대해서 1시간 칸이 8 px 이상이면 1시간, 아니면 3시간 단위로 맞춘다.
const pxPerHour=(frame.width-frame.left-frame.right)/((frame.end-frame.start)/HOUR);
const snap=(pxPerHour>=8?1:3)*HOUR;
const time=Math.round(raw/snap)*snap;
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

function showTooltip(time,event,svg){
const rows=state.visible.filter(s=>s.role==='current').map(s=>{
const k=valueAt(s,time);
const bar=precipFor(s).find(item=>item.start<time && time<=item.end);
const get=name=>k<0?null:s.values[name][k];
const pair=k<0?{t:null,td:null}:pairAt(s,k);
const speed=k<0?null:s.speed[k];
const direction=k<0?null:s.direction[k];
const lead=(time-C.cycleTime(s.cycle))/HOUR;
const day=dailyOf(s).find(item=>item.start<=time && time<item.end);
const extreme=state.ext?`<td class="mg-ext">${day?day.min.value.toFixed(1):'-'}</td><td class="mg-ext">${day?day.max.value.toFixed(1):'-'}</td>`:'';
return `<tr><th><i style="background:${s.info.color}"></i>${escapeHtml(s.info.name)}<small>+${lead}h</small></th>`+
`<td>${fixed(pair.t,1)}</td><td>${k<0?'-':fixed(s.rh[k],0)}</td>`+
`<td>${speed===null?'-':`${compass(direction)} ${speed.toFixed(1)}`}</td>`+
`<td>${bar&&bar.value!==null?bar.value.toFixed(1):'-'}</td><td>${fixed(get('mslp'),1)}</td>${extreme}</tr>`;
}).join('');
ui.tooltip.innerHTML=`<div class="mg-tip-time">${formatKst(time)} KST</div><table><thead><tr><th></th><th>기온</th><th>습도 %</th><th>바람 m/s</th><th>강수</th><th>기압</th>${state.ext?'<th>일 최저</th><th>일 최고</th>':''}</tr></thead><tbody>${rows}</tbody></table>`;
ui.tooltip.hidden=false;
const wrap=ui.tooltip.parentElement.getBoundingClientRect();
const box=svg.getBoundingClientRect();
const tipWidth=ui.tooltip.offsetWidth;
const tipHeight=ui.tooltip.offsetHeight;
const x=state.frame.x(time);
let left=x+14;
if(left+tipWidth>wrap.width) left=Math.max(0,x-14-tipWidth);
let top=box.top-wrap.top+4;
if(event.clientY-box.top>box.height/2) top=box.top-wrap.top+box.height-tipHeight;
top=Math.min(Math.max(0,top),Math.max(0,wrap.height-tipHeight));
ui.tooltip.style.left=`${left}px`;
ui.tooltip.style.top=`${top}px`;
}

function hideTooltip(){
if(ui.tooltip) ui.tooltip.hidden=true;
if(ui.charts) ui.charts.querySelectorAll('.mg-cross').forEach(line=>line.setAttribute('visibility','hidden'));
}

/* ---------- 표와 출처 ---------- */

/* 모델별 선택 격자: 드롭다운 안의 모델마다 카드 하나 */
function renderGridCards(){
const current=orderSeries(state.series.filter(s=>s.role==='current'));
ui.gridMenu.hidden=!current.length;
if(!current.length){
ui.gridCards.replaceChildren();
return;
}
const elevation=locationElevation();
ui.gridCards.innerHTML=current.map(s=>{
const off=state.off.has(s.model)?' off':'';
const head=`<div class="mg-card-name"><i style="background:${s.info.color}"></i>${escapeHtml(s.info.name)}</div>`;
const lastPlanned=s.leads&&s.leads.length?s.leads[s.leads.length-1]:null;
const leadText=lead=>lead===null||lead===undefined?'-':String(lead).padStart(3,'0');
const cycle=`<div>${formatCycle(s.cycle)} (+${leadText(s.lastLead)}/${leadText(lastPlanned)}h)</div>`;
if(s.missing) return `<div class="mg-card${off}">${head}${cycle}<div class="mg-card-note">${escapeHtml(s.missing)}</div></div>`;
const g=s.grid||{};
const diff=Number.isFinite(elevation)&&Number.isFinite(g.terrain_m)?g.terrain_m-elevation:null;
const lines=[
`<div class="mg-card-main">${fixed(g.lat,3)}N ${fixed(g.lon,3)}E ${Number.isFinite(g.terrain_m)?Math.round(g.terrain_m)+'m':'-'}</div>`,
`<div>고도차 ${diff===null?'-':`${diff>=0?'+':''}${diff.toFixed(0)} m`} · 기온 보정 ${correctionText(correctionOf(s))}</div>`,
`<div>거리 ${fixed(g.distance_km,1)} km · ${escapeHtml(RULE_TEXT[g.rule]||g.rule||'-')}${g.land===false?' (바다 격자)':''}</div>`
];
if(s.note) lines.push(`<div class="mg-card-note">${escapeHtml(s.note)}</div>`);
if(s.info.estimatedDew) lines.push('<div class="mg-card-note">습도는 등압면 습도로 추정(점선)</div>');
return `<div class="mg-card${off}">${head}${cycle}${lines.join('')}</div>`;
}).join('');
}

function correctionText(value){
if(value===null) return '-';
return `${value>=0?'+':''}${value.toFixed(1)} °C`;
}

function renderFooter(){
const notes=new Set();
state.series.forEach(s=>{if(s.attribution) notes.add(s.attribution);});
if(state.location&&state.location.type==='point'&&state.location.elevationSource==='dem'&&state.demAttribution) notes.add(state.demAttribution);
ui.footer.innerHTML=`<p>격자 선택: 둘러싼 4개 격자 중 육지 격자에서 지점 고도와 차이가 가장 작은 격자(차이 ${C.DEFAULT_TIE_M} m 이내는 같다고 보고 가까운 격자), 모두 바다면 가장 가까운 격자. 기온 고도 보정: (격자 고도 − 지점 고도) × ${C.LAPSE_RATE*100} °C/100 m를 더함. 상대습도는 모델 격자의 기온·이슬점으로 계산(보정 없음). 바람·강수·기압은 보정하지 않음. 강수는 직전 리드부터의 구간값.${state.ext?' ▲▼는 하루(KST) 최고·최저기온: 모델이 낸 구간 최고·최저(ECMWF 3시간·144시간 뒤 6시간, GFS 6시간 묶음, UKMO 1·3·6시간, CMC·ICON·KIM은 원자료 구간) 중 그 날 가장 높은·낮은 값을 그 구간 가운데에 표시. 구간이 날 경계를 걸치면 가운데 시각이 든 날로 세고, 구간이 하루를 다 채운 날만 표시. 모델 진단 방식 차이로 구간 끝 기온보다 조금 낮게 나온 최고는 그 기온으로 올림. AIFS·AIGFS는 자료 없음.':''}</p>`+
[...notes].map(note=>`<p>${escapeHtml(note)}</p>`).join('');
}

/* ---------- 시작 ---------- */

async function init(){
buildShell();
state.store=params.get('sample')==='1'?sampleStore():httpStore(dataBase());
if(state.store.sample){
ui.notice.hidden=false;
ui.notice.innerHTML='<b>샘플 자료</b> 화면 확인용으로 만든 가짜 예보입니다. 실제 자료는 <a href="meteogram.html">여기</a>.';
}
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
state.models=models.sort((a,b)=>(MODEL_ORDER.indexOf(a)+1||99)-(MODEL_ORDER.indexOf(b)+1||99));
try{
const stations=await state.store.json(index.stations||STATIONS_KEY,true);
// panel:false는 검증용으로 더한 ASOS 지점(목록에는 사이드 패널 지점만 보인다).
state.stations=(stations&&stations.stations||[]).filter(station=>station.panel!==false && C.insideBox(station.lat,station.lon,index.box));
}
catch(error){
state.stations=[];
}
state.stations.forEach(station=>state.stationById.set(station.id,station));
fillStations();
fillCycles();
fillModels();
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
