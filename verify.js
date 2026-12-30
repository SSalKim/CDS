/* 수치모델종합검증 페이지: ASOS·레윈존데 기준 모델별 점수(모델 순위 범프 차트, 기간 누적 점수표, 리드타임 곡선).
   자료는 R2 verify/summary.json(전국)과, 지점을 고르면 verify/station/{지점}.json(지상)과 verify/sonde/{지점}.json(고층)(생산 저장소 public_charts/verify). 계산 규칙은 verify-core.js,
   축 눈금은 meteogram-core.js(niceScale)를 같이 쓴다.
   주소 인자: stn=47108(지점, 없으면 전국), v=t2m(요소, 지상인지 고층인지도 정한다, 없으면 지상 종합), s=mae, rs=csi(강수 지표), days=1|7|30|90, date=20261222(하루를 볼 때 초기일, 없으면 최신), corr=1(기온 고도 보정),
   sample=1(샘플 자료), base=https://.../(자료 주소 바꾸기) */
(function(){
'use strict';

const V=window.VerifyCore;
const M=window.MeteogramCore;
const R2_BASE='https://cds.uzo1o1.party/';
const SUMMARY_KEY='verify/summary.json';
const STATION_KEY=id=>`verify/station/${id}.json`;
const SONDE_KEY=id=>`verify/sonde/${id}.json`;
const GROUPS={surface:'지상',upper:'고층'};
const STATIONS_KEY='meteogram/stations.json'; // 가이던스의 지점 목록
const PERIODS=[1,7,30,90];
const SVG_NS='http://www.w3.org/2000/svg';
const params=new URLSearchParams(location.search);
function defaultDays(){
return window.matchMedia && window.matchMedia('(max-width:640px)').matches?7:30;
}
const DEFAULTS={surface:'all_surface',upper:'all_upper'}; // 처음에는 종합을 보인다(12-26 사용자)
const state={
summary:null, // 화면이 쓰는 요약(WeatherNext 3도 있는 사례만 합친 것)
source:null, // 받은 그대로의 요약(지점을 고르면 그 지점 것)
national:null, // 전국 요약
station:/^\d{5}$/.test(params.get('stn')||'')?params.get('stn'):'', // 고른 지점, 빈 값이면 전국
stations:[],
stationFiles:new Map(),
row:50, // 순위 한 줄의 높이(fitRows)
guest:false,
name:params.get('v')||(params.get('metric')||'').split('_')[0]||DEFAULTS.surface, // 고른 요소: 표의 줄, 순위, 리드 곡선이 함께 쓴다
stat:params.get('s')==='mae'?'mae':'rmse',
rainStat:params.get('rs')==='csi'?'csi':'ets',
days:PERIODS.includes(Number(params.get('days')))?Number(params.get('days')):defaultDays(),
date:/^\d{8}$/.test(params.get('date')||'')?params.get('date'):'', // 하루를 볼 때 고른 초기일, 빈 값이면 최신
choices:[], // 하루를 볼 때 고를 수 있는 초기일(V.dayChoices)
corr:params.get('corr')==='1',
trendLead:V.TREND_LEADS[1],
variables:V.VARIABLES
};
const ui={};

function dataBase(){
const base=params.get('base');
if(base && /^https:\/\//.test(base)) return base.endsWith('/')?base:base+'/';
return R2_BASE;
}

function el(tag,attrs,children){
const node=document.createElement(tag);
Object.entries(attrs||{}).forEach(([key,value])=>{
if(value===undefined || value===null || value===false) return;
if(key==='text') node.textContent=value;
else if(key==='className') node.className=value;
else if(key.startsWith('on')) node.addEventListener(key.slice(2),value);
else node.setAttribute(key,value===true?'':value);
});
(children||[]).forEach(child=>child && node.appendChild(typeof child==='string'?document.createTextNode(child):child));
return node;
}

function svg(tag,attrs,text){
const node=document.createElementNS(SVG_NS,tag);
Object.entries(attrs||{}).forEach(([key,value])=>{if(value!==undefined && value!==null) node.setAttribute(key,value);});
if(text!==undefined) node.textContent=text;
return node;
}

function titled(node,text){
node.appendChild(svg('title',{},text));
return node;
}

/* 겉은 글자, 누르면 기기의 원래 선택창이 뜬다. 값을 코드로 바꾼 뒤에는 syncPicks()로 글자를 맞춘다. */
const picks=[];
const optionName=option=>option?option.textContent.replace(/^- /,''):''; // 대표 지점 밑의 지점은 목록에서만 '- '를 앞에 쓴다(12-30 사용자)
function pick(select){
const value=el('span',{className:'mg-pick-value'});
const sync=()=>{value.textContent=optionName(select.options[select.selectedIndex]);};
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

function section(title,note,children,name){
return el('section',{className:`vf-part ${name||''}`},[el('div',{className:'vf-part-head'},[el('h2',{text:title}),note?el('span',{className:'vf-part-note',text:note}):null]),...children]);
}

function metricFor(name){
return varInfo(name).precip?{v:name,stat:state.rainStat,threshold:1}:{v:name,stat:state.stat};
}

/* 요소를 고른다: 위쪽 선택창과 표의 줄이 같은 일을 한다. */
function choose(name){
state.name=name;
fillStations();
fillMetrics();
syncUrl();render();
}

/* 고른 요소가 지상인지 고층인지: 화면의 구분은 따로 두지 않고 요소를 따른다. */
function groupOf(name){
return V.isUpper(name)?'upper':'surface';
}

/* 구분을 바꾸면 그 구분에서 마지막에 본 요소로 간다. 지점은 그 구분에도 있으면 그대로, 없으면 전체. */
const lastOf={...DEFAULTS};
function chooseGroup(group){
state.name=lastOf[group];
if(state.station && !hasStation(state.station,group)) setStation('');
else choose(state.name);
}

function hasStation(id,group){
return (group==='upper'?V.SONDES:state.stations).some(station=>station.id===id);
}

function varInfo(name){
return V.VARIABLES[name]||state.variables[name]||{name,unit:''};
}

function metricLabel(metric){
const info=varInfo(metric.v);
if(info.parts) return `종합오차(${V.STAT_NAMES[metric.stat]} 기준)`;
const stat=V.STAT_NAMES[metric.stat]+(metric.threshold?` ${metric.threshold}mm`:'');
return `${info.name} ${stat}`;
}

function rainStat(name){
return ['ets','csi','fbi'].includes(name);
}

function digits(name,statName){
if(varInfo(name).parts) return 2;
if(statName==='fbi') return 2;
if(rainStat(statName)) return 3;
return name==='z500'?1:2;
}

function fixed(value,count){
return value===null||value===undefined||!Number.isFinite(value)?'–':value.toFixed(count);
}

function shown(value,metric){
return fixed(value,digits(metric.v,metric.stat));
}

function signed(value,count){
return Number.isFinite(value)?`${value>=0?'+':'−'}${fixed(Math.abs(value),count)}`:'–';
}

function dateLabel(date){
return `${Number(date.slice(4,6))}/${Number(date.slice(6,8))}`;
}

/* 화면이 쓸 요약을 정한다. WeatherNext 3은 검증 페이지에서만 모두에게 보인다(12-26 사용자): 점수는 대상 시각이 지난 예보로만 만든다. */
function setSource(source){
state.source=source;
state.guest=Boolean((source.guests||{})[V.GUEST]);
state.choices=V.dayChoices(source,V.GUEST);
state.summary=state.guest?V.withGuest(source,V.GUEST,chartSpan()):source;
}

function syncUrl(){
const next=new URLSearchParams();
if(state.station) next.set('stn',state.station);
if(state.name!==DEFAULTS.surface) next.set('v',state.name);
if(state.stat!=='rmse') next.set('s',state.stat);
if(state.rainStat!=='ets') next.set('rs',state.rainStat);
if(state.days!==defaultDays()) next.set('days',String(state.days));
if(state.days===1 && state.date) next.set('date',state.date);
if(state.corr) next.set('corr','1');
['sample','base'].forEach(key=>{if(params.has(key)) next.set(key,params.get(key));});
const query=next.toString();
history.replaceState(null,'',location.pathname+(query?'?'+query:''));
}

/* ---------- 화면 골격 ---------- */

function buildShell(){
if(!V.VARIABLES[state.name] || state.name==='t2m_raw') state.name=state.name==='t2m_raw'?'t2m':DEFAULTS.surface; // 주소로 받은 이름
const root=document.getElementById('verifyApp');
ui.notice=el('div',{className:'mg-notice',hidden:true});
ui.group=el('select',{'aria-label':'구분',onchange:()=>chooseGroup(ui.group.value)},Object.entries(GROUPS).map(([value,text])=>el('option',{value,text})));
ui.station=el('select',{'aria-label':'지점',onchange:()=>setStation(ui.station.value)});
ui.metric=el('select',{'aria-label':'요소',onchange:()=>choose(ui.metric.value)});
ui.stat=el('div',{className:'mg-radios',role:'radiogroup','aria-label':'지표'});
fillStations();
fillMetrics();
ui.period=el('div',{className:'mg-radios',role:'radiogroup','aria-label':'집계 기간'},PERIODS.map(days=>{
const input=el('input',{type:'radio',name:'vfDays',value:days,checked:days===state.days,onchange:()=>{if(input.checked){state.days=days;state.date='';setSource(state.source);syncUrl();render();}}});
return el('label',{className:'mg-check mg-radio'},[input,el('span',{text:`${days}일`})]);
}));
ui.corr=el('input',{type:'checkbox',checked:state.corr,onchange:()=>{state.corr=ui.corr.checked;syncUrl();render();}});
ui.status=el('div',{className:'mg-status'});
ui.spin=el('i',{className:'vf-spin',role:'status'});
ui.bump=el('div',{className:'vf-chart'});
ui.standing=el('ol',{className:'vf-standing'});
ui.day=el('select',{'aria-label':'초기일',onchange:()=>pickDay(ui.day.value)});
ui.dayPrev=el('button',{type:'button','aria-label':'이전 날',title:'이전 날',text:'◀',onclick:()=>stepDay(-1)});
ui.dayNext=el('button',{type:'button','aria-label':'다음 날',title:'다음 날',text:'▶',onclick:()=>stepDay(1)});
ui.dayNav=el('span',{className:'vf-day',hidden:true},[ui.dayPrev,pick(ui.day),ui.dayNext]);
ui.table=el('div',{className:'vf-table'});
ui.lead=el('div',{className:'vf-chart'});
watchFocus();
ui.trendLead=el('select',{onchange:()=>{state.trendLead=Number(ui.trendLead.value);renderTrend();}},
V.TREND_LEADS.map(lead=>el('option',{value:lead,text:`${lead/24}일 예보`,selected:lead===state.trendLead})));
ui.trend=el('div',{className:'vf-chart'});
ui.table.addEventListener('click',event=>{const row=event.target.closest('tr[data-v]');if(row){choose(row.dataset.v);ui.table.querySelector('.vf-on button').focus({preventScroll:true});
ui.bumpPart.scrollIntoView({block:'nearest',behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth'});}}); // 순위는 표 위에 있다
ui.footer=el('div',{className:'mg-footer'});
const corrLabel=el('label',{className:'mg-check',title:'모델 격자 고도와 지점 고도의 차이만큼 0.65°C/100m로 2m 기온을 보정한 오차(WMO 표준)를 봅니다. 끄면 모델 값을 그대로 비교합니다.'},[ui.corr,el('span',{text:'기온 고도 보정'})]);
root.replaceChildren(
el('div',{className:'mg-sheet'},[
el('div',{className:'mg-head'},[
el('div',{className:'mg-cell mg-title'},[el('div',{},[el('h1',{text:'수치모델종합검증'}),el('span',{className:'mg-sub',text:'Forecast Verification'})])]),
cell('구분',pick(ui.group),'vf-group'),cell('요소',pick(ui.metric),'mg-stn'),cell('지점',pick(ui.station),'vf-stn'),cell('지표',ui.stat,'vf-stat'),cell('집계 기간',ui.period,'mg-days'),cell('기온',el('div',{className:'vf-corr-row'},[corrLabel,ui.spin]),'vf-corr'),
el('nav',{className:'mg-links'},[ui.updated=el('span',{className:'vf-updated',title:'점수를 마지막으로 계산한 시각'}),
...[['meteogram.html','주간예보가이던스'],['./','일기도']].map(([href,text])=>
el('a',{className:'mg-link',href,target:'_blank',rel:'noopener',title:'새 창으로 열기'},[text,el('i',{'aria-hidden':'true',text:'↗'})]))])])]),
ui.notice,ui.status,
ui.bumpPart=section('모델 순위',' ',[el('div',{className:'vf-board'},[
el('div',{className:'vf-board-list'},[el('div',{className:'vf-board-head'},[ui.standingHead=el('h3',{}),ui.dayNav]),ui.standing]),
el('div',{className:'vf-board-chart'},[ui.bumpHead=el('h3',{}),ui.bump])])]),
ui.tablePart=section('기간 누적 점수',' ',[ui.table]),
ui.leadPart=section('리드타임별 점수',' ',[ui.lead]),
ui.trendPart=section('500hPa 고도 장기 추이','월별 RMSE',[el('div',{className:'vf-picks'},[pick(ui.trendLead)]),ui.trend]),
el('details',{className:'mg-help'},[el('summary',{text:'도움말 · 계산 방법'}),ui.footer]));
let timer=null;
window.addEventListener('resize',()=>{clearTimeout(timer);timer=setTimeout(render,150);});
}

function fillStations(){
const group=ui.group.value=groupOf(state.name);
const option=({value,text})=>el('option',{value,text,selected:value===state.station});
const centres=new Set(state.stations.map(station=>station.group));
ui.station.replaceChildren(option({value:'',text:'전체'}),el('hr'),...(group==='upper'
?V.SONDES.map(({id,name})=>option({value:id,text:`${id} ${name}`}))
:M.stationGroups(state.stations).map(({label,options})=>el('optgroup',{label}, // 청마다 대표 지점(108 서울 등) 다음에 지점번호 순(12-30 사용자)
options.sort((a,b)=>centres.has(b.value)-centres.has(a.value) || Number(a.value)-Number(b.value))
.map(({value,text})=>option({value,text:centres.has(value)?text:`- ${text}`}))))));
}

/* 누적 점수 표의 요소(12-26 사용자: 지상과 고층을 한 번에). 한쪽에만 있는 지점은 그쪽만 나온다. */
function shownVariables(){
return Object.keys(V.VARIABLES).filter(name=>name!=='t2m_raw' && (!state.station || hasStation(state.station,groupOf(name))));
}

function fillMetrics(){
const names=shownVariables().filter(name=>groupOf(name)===groupOf(state.name));
lastOf[groupOf(state.name)]=state.name;
ui.metric.replaceChildren(...names.map(name=>el('option',{value:name,text:varInfo(name).name,selected:name===state.name})));
const rain=Boolean(varInfo(state.name).precip),key=rain?'rainStat':'stat';
ui.stat.replaceChildren(...(rain?['ets','csi']:['rmse','mae']).map(stat=>{
const input=el('input',{type:'radio',name:'vfStat',value:stat,checked:state[key]===stat,onchange:()=>{if(input.checked){state[key]=stat;syncUrl();render();}}});
return el('label',{className:'mg-check mg-radio'},[input,el('span',{text:V.STAT_NAMES[stat]})]);
}));
}

/* ---------- 그리기 ---------- */

/* 제목 옆 설명: 어디, 무엇, 예측기간, 집계 기간 순서(12-26 사용자, OWB와 같은 방식) */
function renderNotes(){
const place=state.station && ui.station.selectedIndex>=0?optionName(ui.station.options[ui.station.selectedIndex]):'';
const whole=GROUPS[groupOf(state.name)]+' 전체';
const label=metricLabel(metricFor(state.name)),leads=`예측기간 1~${rankDays()}일`;
const corrected=shown=>state.corr && shown?'기온 고도 보정':'';
const write=(part,items,all=whole)=>{part.querySelector('.vf-part-note').textContent=[place||all,...items].filter(Boolean).join(', ');};
const period=state.days===1?`${dateLabel(pickedDay())} 초기 하루`:`최근 ${state.days}일`;
write(ui.bumpPart,[label,corrected(state.name==='t2m'),leads,period]);
ui.tablePart.querySelector('h2').textContent=state.days===1?'일일 점수':'기간 누적 점수';
write(ui.tablePart,[`${V.STAT_NAMES[state.stat]} 및 BIAS`,corrected(true),leads,period],'지상·고층 전체');
write(ui.leadPart,[label,corrected(state.name==='t2m'),'최근 30일']); // 리드 곡선은 늘 30일
}

function render(){
if(!state.summary) return;
renderNotes();
renderTable();
fitRows();
renderBump();
renderLead();
renderTrend();
focusModel();
renderFooter();
syncPicks();
trackView();
}

/* 이용 통계(통계 페이지의 「수치모델종합검증」): 구분(지상/고층)이나 지점이 바뀔 때 한 번. 요소·지표·집계 기간·고른 날짜는 세지 않는다. */
function trackView(){
if(state.summary.sample || dataBase()!==R2_BASE || !window.CDSAnalytics) return;
if(state.station && !state.stationFiles.has(state.station)) return; // 아직 읽는 중
const date=chartDays().map(day=>day.date).sort().pop();
if(!date) return;
const picked=state.station && ui.station.selectedOptions[0];
try{
window.CDSAnalytics.trackVerifyView({
group:groupOf(state.name),
station_id:state.station||'',
station_label:optionName(picked),
run_utc:`${date.slice(0,4)}-${date.slice(4,6)}-${date.slice(6,8)}T00:00:00.000Z`
});
}
catch(error){}
}

/* 순위 목록과 누적 점수가 합치는 날. 1일이면 고른 하루. */
function periodDays(){
if(state.days!==1) return chartDays();
const date=pickedDay();
return state.summary.days.filter(day=>day.date===date);
}

/* 순위 변화 그래프의 기간. 하루를 볼 때도 앞뒤 날을 함께 그린다. */
function chartSpan(){
if(state.days!==1) return state.days;
const found=state.choices.find(choice=>choice.date===state.date);
return found?found.span:30;
}

function chartDays(){
return V.rankedPeriod(state.summary.days,chartSpan());
}

function historyOf(days,metric){
return V.rankHistory(days,metric,state.corr,state.station?V.STATION_MIN_EVENTS:0);
}

/* 보고 있는 초기일: 고른 날, 없으면 그 요소의 순위가 나온 최신 날 */
function pickedDay(){
if(state.choices.some(choice=>choice.date===state.date)) return state.date;
const last=historyOf(chartDays(),metricFor(state.name)).pop()||state.choices[state.choices.length-1];
return last?last.date:'';
}

function pickDay(date){
state.date=date;
setSource(state.source);
syncUrl();
render();
}

function stepDay(by){
const next=state.choices[state.choices.findIndex(choice=>choice.date===pickedDay())+by];
if(next) pickDay(next.date);
}

function renderDayNav(){
ui.dayNav.hidden=state.days!==1 || !state.choices.length;
if(ui.dayNav.hidden) return;
const date=pickedDay(),at=state.choices.findIndex(choice=>choice.date===date);
ui.day.replaceChildren(...state.choices.map(choice=>el('option',{value:choice.date,text:dateLabel(choice.date),selected:choice.date===date})).reverse());
ui.dayPrev.disabled=at<=0;
ui.dayNext.disabled=at>=state.choices.length-1;
}

/* 모델 순위: 왼쪽은 기간 전체 점수 순 목록, 오른쪽은 초기일마다의 순위. */
function renderBump(){
const metric=metricFor(state.name);
const oneDay=state.days===1;
const history=historyOf(chartDays(),metric);
ui.bump.replaceChildren();
ui.standing.replaceChildren();
[ui.standingHead,ui.bumpHead].forEach(node=>{node.textContent='';});
renderDayNav();
if(!history.length){
ui.dayNav.hidden=true;
const first=V.firstRankDate(state.summary.days,rankDays(),V.variableOf(metric.v,state.corr));
const due=first && first>new Date(Date.now()+9*36e5).toISOString().slice(0,10).replace(/-/g,''); // 나중에 받기 시작한 요소는 지난 날짜가 나온다
const dry=!first && state.station && Boolean(metric.threshold);
ui.bump.appendChild(el('div',{className:'mg-empty',text:first
?`자료를 모으는 중입니다. ${due?`첫 순위는 ${Number(first.slice(4,6))}월 ${Number(first.slice(6,8))}일 낮부터 나옵니다. `:''}모든 모델의 Day 1~${rankDays()} 예보를 관측과 비교한 뒤에 순위를 매깁니다.`
:dry?'이 지점에는 이 기간에 순위를 매길 만큼 비가 온 날이 없습니다.'
:'이 기간에 모든 모델이 검증된 초기일이 아직 없습니다. 최신 순위일은 실시간보다 7~8일 늦습니다.'}));
return;
}
ui.standingHead.textContent=oneDay?'일일 순위':`최근 ${state.days}일 순위`;
ui.bumpHead.replaceChildren('순위 변화');
renderStanding(metric,history);
const models=V.orderModels([...new Set(history.flatMap(item=>Object.keys(item.ranks)))]);
const width=Math.max(300,ui.bump.clientWidth||900);
// Right: room for the longest short name (ECMWF) at the end of its line. The rows are as high as the list's.
const left=40,right=60,row=PHONE.matches?29:state.row;
const height=row*models.length+22;
const step=history.length>1?(width-left-right)/(history.length-1):0;
const x=k=>left+(history.length>1?k*step:(width-left-right)/2);
const y=rank=>(rank-0.5)*row;
const chart=svg('svg',{width,height,class:'vf-svg',role:'img','aria-label':`${metricLabel(metric)} 순위 변화`});
const chosen=oneDay?history.findIndex(item=>item.date===pickedDay()):-1; // 이 요소의 순위가 없는 날을 골랐으면 -1
if(chosen>=0){
const wide=Math.min(26,Math.max(12,step));
chart.appendChild(svg('rect',{x:(x(chosen)-wide/2).toFixed(1),y:0,width:wide,height:height-20,rx:3,class:'vf-day-on'}));
}
for(let rank=1;rank<=models.length;rank++){
chart.appendChild(svg('line',{x1:left,x2:width-right,y1:y(rank),y2:y(rank),class:'mg-grid'}));
chart.appendChild(svg('text',{x:left-14,y:y(rank)+4,class:'mg-ytick','text-anchor':'end'},`${rank}위`));
}
const every=Math.max(1,Math.ceil(history.length/Math.max(2,Math.floor((width-left-right)/46))));
const last=history.length-1;
history.forEach((item,k)=>{ // 마지막 날부터 거꾸로 같은 간격으로 적는다(12-26 사용자)
if(k===chosen || (last-k)%every===0 && (chosen<0 || Math.abs(k-chosen)*step>=36)) chart.appendChild(svg('text',{x:x(k),y:height-6,class:k===chosen?'mg-hour vf-day-label':'mg-hour','text-anchor':'middle'},dateLabel(item.date)));
});
const ends={}; // 이름은 그 모델의 마지막 순위 옆에 쓰고, 동점이면 위아래로 띄워 점과 짧은 선으로 잇는다(12-26 사용자)
models.forEach(model=>{
const k=history.map(item=>Boolean(item.ranks[model])).lastIndexOf(true);
if(k>=0) (ends[k]=ends[k]||[]).push({model,y:y(history[k].ranks[model])});
});
const tiedNames=new Set(Object.values(ends).flatMap(list=>list.filter(own=>list.filter(other=>other.y===own.y).length>1).map(own=>own.model)));
const nameY=Object.assign({},...Object.values(ends).map(list=>V.spreadNames(list,12,7)));
models.forEach(model=>{
const info=V.MODEL_INFO[model]||{name:model,color:'#64748b'};
const points=history.map((item,k)=>item.ranks[model]?[x(k),y(item.ranks[model]),item]:null);
let path='';
points.forEach((point,k)=>{
if(point) path+=(k&&points[k-1]?'L':'M')+point[0].toFixed(1)+','+point[1].toFixed(1);
});
const group=svg('g',{class:'vf-line','data-model':model});
group.appendChild(titled(svg('path',{d:path,class:'vf-hit'}),info.name));
group.appendChild(svg('path',{d:path,fill:'none',stroke:info.color,'stroke-width':2.2,'stroke-linejoin':'round'}));
points.filter(Boolean).forEach(([px,py,item])=>group.appendChild(titled(svg('circle',{cx:px,cy:py,r:step && step<8?1.6:3.4,fill:info.color}),
`${info.name} ${dateLabel(item.date)} 초기: ${item.ranks[model]}위, ${metricLabel(metric)} ${shown(item.values[model],metric)}`)));
const end=points.filter(Boolean).pop();
const tied=tiedNames.has(model);
if(tied) group.appendChild(svg('path',{d:`M${(end[0]+5).toFixed(1)},${end[1].toFixed(1)}L${(end[0]+13).toFixed(1)},${nameY[model].toFixed(1)}`,fill:'none',stroke:info.color,'stroke-width':1}));
if(end) group.appendChild(svg('text',{x:end[0]+(tied?15:9),y:nameY[model]+4,class:'vf-end',fill:info.color},V.modelLabel(model,metric.v).short));
chart.appendChild(group);
});
if(oneDay){ // 하루를 볼 때 그래프를 누르면 모델 강조 대신 그 날짜로 간다. 모델은 왼쪽 순위에서 고른다.
chart.classList.add('vf-pick-day');
chart.addEventListener('click',event=>{
if(event.target.closest('.vf-end')) return; // 오른쪽 끝의 이름은 모델 강조
event.stopPropagation();
const k=step?Math.round((event.clientX-chart.getBoundingClientRect().left-left)/step):0;
pickDay(history[Math.max(0,Math.min(last,k))].date);
});
}
ui.bump.appendChild(chart);
}

/* PC에서는 순위와 누적 점수 표가 스크롤 없이 한 화면에 들어오도록 순위 한 줄의 높이를 창 높이에 맞춘다(12-26 사용자). 이름과
   기관을 두 줄로 쓸 높이보다는 줄이지 않으므로 창이 낮으면 표 끝이 화면 밖으로 나간다. */
const PHONE=matchMedia('(max-width:760px)');
const RANK_EXTRA=74; // 모델 순위에서 줄을 뺀 높이: 제목 둘과 날짜 축
function fitRows(){
const root=ui.bumpPart.parentNode;
root.classList.toggle('vf-tight',innerHeight<840);
const count=(state.summary.models||V.MODEL_ORDER).length;
const top=ui.bumpPart.getBoundingClientRect().top+scrollY;
const room=innerHeight-top-RANK_EXTRA-ui.tablePart.offsetHeight-4;
state.row=Math.max(30,Math.min(50,Math.floor(room/count)));
root.classList.toggle('vf-low',!PHONE.matches && state.row<42);
root.style.setProperty('--vf-row',`${state.row}px`);
}

const MEDALS=['🥇','🥈','🥉'];

function renderStanding(metric,history){
const wins=V.winCounts(history),minEvents=state.station?V.STATION_MIN_EVENTS:0,oneDay=state.days===1;
const all=state.summary.models||V.MODEL_ORDER;
const days=oneDay && !historyOf(periodDays(),metric).length?[]:periodDays(); // 비가 적은 지점처럼 그날 순위가 없으면 비운다
const whole=oneDay?Object.fromEntries(V.standing(chartDays(),metric,state.corr,all,minEvents).map(row=>[row.model,row.value])):{};
const unit=metric.threshold?'':varInfo(metric.v).unit;
const rows=V.standing(days,metric,state.corr,all,minEvents);
ui.standing.replaceChildren(...rows.map(({model,value,rank})=>{
const {color}=V.MODEL_INFO[model]||{color:'#64748b'},label=V.modelLabel(model,metric.v);
return el('li',{'data-model':model},[
el('span',{className:'vf-place',text:rank||'–'}),
el('span',{className:'vf-medal',text:rank?MEDALS[rank-1]||'':''}),
el('span',{className:'vf-badge',style:`--c:${color}`,text:label.short}),
el('span',{className:'vf-who'},[el('b',{text:label.title}),el('small',{text:label.org})]),
el('span',{className:'vf-score'},[el('b',{text:value===null?'–':`${shown(value,metric)}${unit?` ${unit}`:''}`}),
el('small',{text:value===null?waiting(model,metric):oneDay?(Number.isFinite(whole[model])?`${chartSpan()}일 ${shown(whole[model],metric)}`:''):`1위 ${wins[model]||0}/${history.length}일`})])]);
}));
}

/* 점수가 비어 있는 까닭: 아직 하루도 다 검증되지 않았거나, 검증된 날이 고른 집계 기간을 못 채웠거나(12-26 사용자). */
function waiting(model,metric){
if(state.days===1) return '이날 순위 없음';
return model===V.GUEST && V.guestRankedDays(state.source,V.GUEST,metric.v)?'집계 기간 채우는 중':`${rankDays()}일 예보 검증 중`;
}

/* 한 모델만 진하게. 누른 모델은 순위와 리드타임 그래프에 함께, 마우스를 올린 모델은 그 자리의 그래프에만 적용한다. */
function focusModel(){
[['rank',ui.bump],['lead',ui.lead]].forEach(([area,box])=>{
const one=hover.area===area && hover.model || state.focus;
const groups=[...box.querySelectorAll('.vf-line')];
const strong=groups.some(group=>group.dataset.model===one)?one:'';
groups.forEach(group=>group.classList.toggle('vf-dim',Boolean(strong) && group.dataset.model!==strong));
});
ui.standing.querySelectorAll('li').forEach(row=>row.classList.toggle('vf-on',row.dataset.model===state.focus));
}

const HOVER_DELAY=180; // 마우스가 이만큼 머물러야 바뀐다. 지나가기만 하면 그대로다.
const hover={area:'',model:'',timer:null};
function watchFocus(){
const modelAt=event=>{const node=event.target.closest('[data-model]');return node?node.dataset.model:'';};
const point=(area,model)=>{
clearTimeout(hover.timer);
if(area===hover.area && model===hover.model) return;
hover.timer=setTimeout(()=>{hover.area=area;hover.model=model;focusModel();},HOVER_DELAY);
};
[[ui.standing,'rank'],[ui.bump,'rank'],[ui.lead,'lead']].forEach(([box,area])=>{
if(matchMedia('(hover: hover)').matches){
box.addEventListener('mouseover',event=>point(area,modelAt(event)));
box.addEventListener('mouseleave',()=>point('',''));
}
box.addEventListener('click',event=>{
const model=modelAt(event);
clearTimeout(hover.timer);
hover.area=hover.model='';
state.focus=model===state.focus?'':model;
focusModel();
});
});
}

function renderTable(){
const names=shownVariables();
const table=V.periodTable(periodDays(),names,state.corr);
const models=V.orderModels(state.summary.models||V.MODEL_ORDER);
const columns=names.map(name=>{
const info=varInfo(name);
return {name,...metricFor(name)};
});
const values=columns.map(column=>{
if(varInfo(column.name).parts){
const {values:own,parts}=V.compositeOf(periodDays(),column,state.corr,state.station?V.STATION_MIN_EVENTS:0);
return {out:Object.fromEntries(Object.entries(own).map(([model,value])=>[model,{value,parts:parts[model]}])),best:Object.keys(own).length?Math.min(...Object.values(own)):null};
}
const entry=table[column.name];
const out={};
models.forEach(model=>{
if(column.threshold){
const t=(entry.tables[V.tableKey(entry.variable,column.threshold)]||{})[model];
const few=state.station && t && t[0]+t[2]<V.STATION_MIN_EVENTS;
out[model]={value:few?null:V.categorical(t,column.stat),ets:V.categorical(t,'ets'),csi:V.categorical(t,'csi'),pod:V.categorical(t,'pod'),far:V.categorical(t,'far'),fbi:V.categorical(t,'fbi'),n:t?t[0]+t[1]+t[2]+t[3]:0};
}
else{
const cell=entry.sums[model];
out[model]={value:V.stat(cell,column.stat),rmse:V.stat(cell,'rmse'),bias:V.stat(cell,'bias'),mae:V.stat(cell,'mae'),n:cell?cell[0]:0};
}
});
const ranked=models.map(model=>out[model].value).filter(Number.isFinite);
const best=ranked.length?(column.threshold?Math.max(...ranked):Math.min(...ranked)):null;
return {out,best};
});
const any=values.some(item=>item.best!==null);
if(!any){ui.table.innerHTML=state.days===1?'<p class="vf-note">이날은 점수를 낼 수 있는 요소가 없습니다.</p>':`<p class="vf-note">모든 모델이 Day 1~${rankDays()}을 다 검증한 날이 생기면 점수가 채워집니다.</p>`;return;}
const head=`<tr><th>변수</th>${models.map(model=>`<th><i style="background:${(V.MODEL_INFO[model]||{}).color}"></i>${V.modelLabel(model).short}</th>`).join('')}</tr>`;
const rowOf=(column,k)=>{
const info=varInfo(column.name);
const cells=models.map(model=>{
const item=values[k].out[model];
if(!item || !Number.isFinite(item.value)) return '<td class="vf-na">–</td>';
const d=digits(column.name,column.stat);
if(info.parts) return `<td class="${item.value===values[k].best?'vf-best':''}" title="${Object.entries(item.parts).map(([part,value])=>`${varInfo(part).name.replace('(보정 전)','')} ${fixed(value,2)}`).join(', ')}"><b>${shown(item.value,column)}</b></td>`;
const tip=column.threshold?`ETS ${fixed(item.ets,d)}, CSI ${fixed(item.csi,d)}, POD ${fixed(item.pod,3)}, FAR ${fixed(item.far,3)}, 치우침(FBI) ${fixed(item.fbi,2)}, 표본 ${item.n}`
:`RMSE ${fixed(item.rmse,d)}, BIAS ${fixed(item.bias,d)}, MAE ${fixed(item.mae,d)}, 표본 ${item.n}`;
const best=values[k].best!==null && Math.abs(item.value-values[k].best)<1e-12;
return `<td class="${best?'vf-best':''}" title="${tip}"><b>${fixed(item.value,d)}</b><small>${column.threshold?`×${fixed(item.fbi,2)}`:signed(item.bias,d)}</small></td>`;
}).join('');
return `<tr class="vf-row${info.parts?' vf-band':''}${column.name===state.name?' vf-on':''}" data-v="${column.name}"><th><button type="button" aria-pressed="${column.name===state.name}">${info.parts?`${GROUPS[groupOf(column.name)]} 종합오차`:info.name}<small>${info.precip?`${V.STAT_NAMES[column.stat]}, 1mm`:info.parts?'모델 평균 1.00':info.unit}</small></button></th>${cells}</tr>`;
};
// 묶음의 첫 줄은 그 구분의 종합이다(VARIABLES의 순서)
const band=group=>columns.map((column,k)=>groupOf(column.name)===group?rowOf(column,k):'').join('');
const notes=[`큰 숫자는 ${V.STAT_NAMES[state.stat]}(강수는 ${V.STAT_NAMES[state.rainStat]}), 작은 숫자는 BIAS(+일 경우 모델이 과대 모의), 강수는 BIAS 대신 치우침(×1보다 크면 강수를 실제보다 자주 예보)`,
'굵은 숫자는 예측성능이 가장 높은 모델, 종합오차는 모델 평균을 1.00으로 본 다섯 요소의 오차(낮을수록 좋음)'];
if(models.includes(V.GUEST)) notes.push('WeatherNext3의 2m 기온과 이슬점은 관측소 전용 예보(Station Head, 0.05°) 자료');
ui.table.innerHTML=`<div class="mg-xscroll"><table><thead>${head}</thead><tbody>${['surface','upper'].filter(group=>columns.some(column=>groupOf(column.name)===group)).map(band).join(`<tr class="vf-gap" aria-hidden="true"><td colspan="${models.length+1}"></td></tr>`)}</tbody></table></div><ul class="vf-note vf-notes">${notes.map(text=>`<li>${text}</li>`).join('')}</ul>`;
}

function renderLead(){
const leads=state.summary.leads||{},leadStat=metricFor(state.name).stat;
const name=V.variableOf(state.name,state.corr);
const info=varInfo(state.name);
const curves=info.parts?V.compositeCurve(leads,{v:state.name,stat:leadStat},state.corr,state.station?V.STATION_MIN_EVENTS:0):V.leadCurve(leads,name,leadStat,1);
const models=V.orderModels(Object.keys(curves));
ui.lead.replaceChildren();
const all=models.flatMap(model=>curves[model].map(point=>point.value));
if(!all.length){
ui.lead.appendChild(el('div',{className:'mg-empty',text:'아직 리드타임별 점수가 없습니다.'}));
return;
}
const width=Math.max(320,ui.lead.clientWidth||900);
const left=48,right=18,top=14,height=300,bottom=28;
const categoricalStat=rainStat(leadStat);
const scale=M.niceScale(Math.min(...all),Math.max(...all),5,{zero:!info.parts&&!categoricalStat&&leadStat!=='bias',minSpan:categoricalStat?0.1:info.parts?0.2:0.5});
const maxLead=Math.max(24,Math.ceil(Math.max(...models.flatMap(model=>curves[model].map(point=>point.lead)))/24)*24);
const dayStep=maxLead/24>10 && width<700?2:1;
const x=lead=>left+(width-left-right)*lead/maxLead;
const y=value=>top+(height-top-bottom)*(1-(value-scale.min)/(scale.max-scale.min||1));
const chart=svg('svg',{width,height,class:'vf-svg',role:'img','aria-label':`${info.name} 리드타임별 ${V.STAT_NAMES[leadStat]}`});
scale.ticks.forEach(value=>{
chart.appendChild(svg('line',{x1:left,x2:width-right,y1:y(value),y2:y(value),class:Math.abs(value-(info.parts||leadStat==='fbi'?1:0))<1e-9?'mg-grid mg-zero':'mg-grid'}));
chart.appendChild(svg('text',{x:left-6,y:y(value)+3.5,class:'mg-ytick','text-anchor':'end'},String(Number(value.toFixed(3)))));
});
for(let day=0;day<=maxLead/24;day++){
const px=x(day*24);
chart.appendChild(svg('line',{x1:px,x2:px,y1:top,y2:height-bottom,class:'mg-grid-day'}));
if(day && day%dayStep===0) chart.appendChild(svg('text',{x:px,y:height-10,class:'mg-hour','text-anchor':'middle'},`D${day}`));
}
models.forEach(model=>{
const color=(V.MODEL_INFO[model]||{color:'#64748b'}).color;
const points=curves[model];
const path=points.map((point,k)=>(k?'L':'M')+x(point.lead).toFixed(1)+','+y(point.value).toFixed(1)).join('');
const group=svg('g',{class:'vf-line','data-model':model});
group.appendChild(titled(svg('path',{d:path,class:'vf-hit'}),(V.MODEL_INFO[model]||{name:model}).name));
group.appendChild(svg('path',{d:path,fill:'none',stroke:color,'stroke-width':2}));
points.forEach(point=>group.appendChild(titled(svg('circle',{cx:x(point.lead),cy:y(point.value),r:2.6,fill:color}),
`${(V.MODEL_INFO[model]||{name:model}).name} +${point.lead}h: ${fixed(point.value,digits(state.name,leadStat))} (표본 ${point.n})`)));
chart.appendChild(group);
});
chart.appendChild(svg('text',{x:left,y:10,class:'mg-unit'},info.parts?`종합오차 (모델 평균 1.00, 낮을수록 좋음)`:categoricalStat?`${V.STAT_NAMES[leadStat]} (1mm)`:`${V.STAT_NAMES[leadStat]} (${info.unit})`));
ui.lead.appendChild(chart);
renderDayBias(V.dayBias(leads,name,1),models,info,{width,left,right,maxLead,x});
ui.lead.appendChild(modelKey(models));
const since=state.guest?V.guestUpperStart(state.source,V.GUEST,name,(state.source.leads||{}).days||30):null;
if(since) ui.lead.appendChild(el('p',{className:'vf-note',text:`WeatherNext3의 고층 자료는 ${dateLabel(since)} 초기부터 있어 사례가 충분히 모인 리드타임부터 그립니다.`}));
}

function modelKey(models){
return el('div',{className:'vf-key'},models.map(model=>el('span',{'data-model':model},[el('i',{style:`background:${(V.MODEL_INFO[model]||{}).color}`}),(V.MODEL_INFO[model]||{name:model}).name])));
}

/* 리드 곡선 아래, 같은 가로축에 하루씩 묶은 치우침 막대. 기준선은 0, 강수는 1. */
function renderDayBias(bars,models,info,{width,left,right,maxLead,x}){
const shown=models.filter(model=>(bars[model]||[]).length);
if(!shown.length) return;
const rain=Boolean(info.precip),zero=rain?1:0,name=rain?V.STAT_NAMES.fbi:'BIAS';
const values=shown.flatMap(model=>bars[model].map(bar=>bar.value));
const top=22,height=160,bottom=8;
const scale=M.niceScale(Math.min(zero,...values),Math.max(zero,...values),4,{minSpan:rain?0.4:0.2});
const y=value=>top+(height-top-bottom)*(1-(value-scale.min)/(scale.max-scale.min||1));
const chart=svg('svg',{width,height,class:'vf-svg',role:'img','aria-label':`${info.name} 하루별 ${name}`});
scale.ticks.forEach(value=>{
chart.appendChild(svg('line',{x1:left,x2:width-right,y1:y(value),y2:y(value),class:Math.abs(value-zero)<1e-9?'mg-grid mg-zero':'mg-grid'}));
chart.appendChild(svg('text',{x:left-6,y:y(value)+3.5,class:'mg-ytick','text-anchor':'end'},String(Number(value.toFixed(3)))));
});
for(let day=0;day<=maxLead/24;day++) chart.appendChild(svg('line',{x1:x(day*24),x2:x(day*24),y1:top,y2:height-bottom,class:'mg-grid-day'}));
const slot=(x(24)-x(0))*0.84/shown.length;
shown.forEach((model,k)=>{
const {name:full,color}=V.MODEL_INFO[model]||{name:model,color:'#64748b'};
const group=svg('g',{class:'vf-line','data-model':model});
bars[model].forEach(bar=>{
const at=x((bar.day-0.5)*24)+(k-shown.length/2)*slot,from=y(zero),to=y(bar.value);
group.appendChild(titled(svg('rect',{x:at.toFixed(1),y:Math.min(from,to).toFixed(1),width:Math.max(1,slot*0.82).toFixed(1),height:Math.max(1,Math.abs(from-to)).toFixed(1),fill:color}),
`${full} ${bar.day}일째: ${rain?`${fixed(bar.value,2)} (관측 ${bar.n}번)`:`${signed(bar.value,digits(state.name,'bias'))} ${info.unit} (표본 ${bar.n})`}`));
});
chart.appendChild(group);
});
chart.appendChild(svg('text',{x:left,y:12,class:'mg-unit'},rain?`${name} (1mm, 1보다 크면 잦게 예보)`:`${info.vector?'풍속 BIAS':'BIAS'} (${info.unit}, 하루씩 묶음)`));
ui.lead.appendChild(chart);
}

/* 달마다 하나씩 쌓이는 500hPa 고도 RMSE: 고층 전체를 볼 때만 */
function renderTrend(){
ui.trend.replaceChildren();
const {months,models:found}=V.monthTrend(state.summary.months,state.trendLead);
ui.trendPart.hidden=Boolean(state.station) || groupOf(state.name)!=='upper' || !Object.keys(state.summary.months||{}).length;
if(ui.trendPart.hidden) return;
const models=V.orderModels(Object.keys(found));
const all=models.flatMap(model=>found[model].map(point=>point.value));
if(!all.length){
ui.trend.appendChild(el('div',{className:'mg-empty',text:`${state.trendLead/24}일 예보를 검증한 자료가 아직 없습니다.`}));
return;
}
const width=Math.max(320,ui.trend.clientWidth||900);
const left=48,right=14,top=18,height=250,bottom=28;
const slots=Math.max(6,months.length);
const x=k=>left+(width-left-right)*(k+0.5)/slots;
const scale=M.niceScale(Math.min(...all),Math.max(...all),5,{minSpan:4});
const y=value=>top+(height-top-bottom)*(1-(value-scale.min)/(scale.max-scale.min||1));
const monthName=(month,k)=>`${k===0||month.endsWith('01')?`${month.slice(0,4)}년 `:''}${Number(month.slice(4))}월`;
const chart=svg('svg',{width,height,class:'vf-svg',role:'img','aria-label':`500hPa 고도 ${state.trendLead/24}일 예보 월별 RMSE`});
scale.ticks.forEach(value=>{
chart.appendChild(svg('line',{x1:left,x2:width-right,y1:y(value),y2:y(value),class:'mg-grid'}));
chart.appendChild(svg('text',{x:left-6,y:y(value)+3.5,class:'mg-ytick','text-anchor':'end'},String(Number(value.toFixed(1)))));
});
const every=Math.max(1,Math.ceil(64*slots/(width-left-right)));
months.forEach((month,k)=>{if(k%every===0) chart.appendChild(svg('text',{x:x(k),y:height-10,class:'mg-hour','text-anchor':'middle'},monthName(month,k)));});
models.forEach(model=>{
const {name,color}=V.MODEL_INFO[model]||{name:model,color:'#64748b'};
const group=svg('g',{'data-model':model});
const points=found[model].map(point=>({...point,k:months.indexOf(point.month)}));
group.appendChild(svg('path',{d:points.map((point,k)=>(k && points[k-1].k===point.k-1?'L':'M')+x(point.k).toFixed(1)+','+y(point.value).toFixed(1)).join(''),fill:'none',stroke:color,'stroke-width':2}));
points.forEach(point=>group.appendChild(titled(svg('circle',{cx:x(point.k),cy:y(point.value),r:3,fill:color}),
`${name} ${point.month.slice(0,4)}년 ${Number(point.month.slice(4))}월 초기: ${fixed(point.value,1)}gpm (표본 ${point.n})`)));
chart.appendChild(group);
});
chart.appendChild(svg('text',{x:left,y:12,class:'mg-unit'},'RMSE (gpm)'));
ui.trend.append(chart,modelKey(models));
if(months.length<3) ui.trend.appendChild(el('p',{className:'vf-note',text:'달마다 점이 하나씩 쌓입니다. 이번 달 점은 매일 바뀝니다.'}));
}

function rankDays(){
const leads=(state.summary&&state.summary.rules||{}).day_leads;
return Array.isArray(leads)&&leads[1]?Math.round(leads[1]/24):7;
}

/* 도움말: 화면 위에서 아래로 보는 순서대로 짧게 적는다(12-26 사용자). */
function renderFooter(){
const rules=state.summary.rules||{},days=rankDays();
const at=new Date(state.summary.updated_at||NaN);
const kst=Number.isNaN(at.getTime())?'':new Date(at.getTime()+9*36e5).toISOString().slice(0,16).replace('T',' ');
ui.updated.replaceChildren(...(kst?[ // 휴대폰은 날짜만 짧게(12-26 사용자)
el('span',{className:'vf-when',text:`최근 업데이트 : ${kst} KST`}),
el('span',{className:'vf-when-short',text:`최근 업데이트 : ${Number(kst.slice(8,10))}일 ${kst.slice(11)}KST`})]:[]));
const ends=V.earlyEnds(rules.max_leads).map(item=>`${(V.MODEL_INFO[item.model]||{name:item.model}).name} ${Number((item.lead/24).toFixed(1))}일`);
const rows=[
// 지점 수는 지점 목록에서 센다(12-26 사용자: 관측 장비 이름인 ASOS 대신 지상(SFC) 자료로 적는다).
['비교 자료',`국내 지상(SFC) 관측지점 ${state.stationCount?`${state.stationCount}개소 `:''}시간자료와 정규 고층(TEMP) 관측지점 9개소의 00·12UTC 자료. 고층은 모델들의 짧은 예보와 크게 어긋난 오자료를 빼고 씀.`],
['순위',`00·12UTC 예보를 초기일마다 1~${days}일치 합쳐 매김. 모든 모델이 검증된 날만 매겨서 ${days}~${days+1}일 늦음. 집계 기간은 순위가 나온 가장 최근 날부터 거꾸로 세고, 누적 점수도 같은 날을 합침.`],
['1일','예보를 시작한 하루(00·12UTC)의 점수. 날짜는 순위 위의 화살표나 순위 변화 그래프에서 고름. 오른쪽 작은 숫자는 함께 그린 30일(그보다 앞선 날은 90일)의 점수. 하루는 사례가 적어 순위가 크게 흔들리고, 고층과 강수는 더 그러함.'],
['종합오차','다섯 요소의 오차를 각각 모델 평균으로 나누어 같은 비중으로 합친 값(기하평균). 1.00이 모델 평균이고, 0.90은 오차가 평균보다 10% 작다는 뜻. 지상과 고층을 따로 계산하며, 강수는 ETS 대신 강수량 오차를 씀. 자료가 없는 요소는 그날만 빼고 계산(12/18~24 초기의 200/300hPa 바람).'],
['RMSE·MAE','오차의 크기로, 작을수록 좋음. RMSE는 크게 틀린 예보를 더 무겁게 봄. 바람은 풍향까지 본 벡터 오차.'],
['BIAS','예보에서 관측을 뺀 값의 평균. +면 실제보다 높게(바람은 강하게) 예보. 바람은 풍속만 비교.'],
['강수','ETS는 1mm 이상 강수를 맞힌 비율에서 우연히 맞은 몫을 뺀 값, CSI는 빼지 않은 값으로 둘 다 클수록 좋음. 치우침은 예보한 횟수를 관측된 횟수로 나눈 값으로, ×1보다 크면 실제보다 자주 예보.'],
['200/300hPa','일기도처럼 11~4월 초기는 300hPa, 5~10월 초기는 200hPa.'],
['기온 보정',`켜면 격자와 지점의 고도차 100m마다 ${(rules.lapse_rate_k_per_m||0.0065)*100}°C를 보정. 기본은 모델 값 그대로. 고도차가 ${rules.max_dz_m||300}m를 넘는 지점은 뺌.`],
['지점별 점수','한 지점은 사례가 적어 날마다의 순위가 크게 흔들리므로 기간 누적 점수를 함께 볼 것. 관측이 20% 넘게 빠진 날은 순위에서 빼고, 강수는 1mm 이상 관측이 3번 이상일 때만 점수를 냄.'],
['리드타임',`모든 모델을 같은 사례로 비교.${ends.length?` 먼저 끝나는 모델: ${ends.join(', ')}.`:''}`],
['장기 추이','달마다 합친 RMSE. 겨울에는 어느 모델이나 커지므로 같은 달끼리 비교할 것.'],
['WeatherNext3',state.guest?'앙상블 64개의 평균. 2m 기온·이슬점은 관측소 전용 예보(Station Head, 0.05°)라 고도 보정 없이 비교. 평균이라 약한 비는 넓고 강한 비는 약하게 나옴. 순위와 누적 점수는 이 모델도 있는 날만 합침. 원자료 Google DeepMind(CC BY 4.0), 점수는 CDS가 계산.':''],
['화면 조작','순위의 모델을 누르면 그래프에서 그 모델만 진해지고, 누적 점수의 줄을 누르면 순위와 그래프가 그 요소로 바뀜. 칸에 마우스를 올리면 자세한 값.']
];
ui.footer.innerHTML='<dl>'+rows.filter(row=>row[1]).map(([name,text])=>`<dt>${name}</dt><dd>${text}</dd>`).join('')+'</dl>';
}

/* ---------- 시작 ---------- */

async function loadStations(){
if(params.get('sample')==='1'){
state.stationCount=M.SAMPLE_STATIONS.length;
return M.SAMPLE_STATIONS;
}
try{
const response=await fetch(dataBase()+STATIONS_KEY,{cache:'no-cache'});
const all=response.ok?((await response.json()).stations||[]):[];
state.stationCount=all.length;
return all; // 가이던스 목록에 없는 지점(panel:false)도 고른다(12-30 사용자)
}
catch(error){return [];}
}

async function loadStation(id){
const read=async (group,key)=>{
if(!hasStation(id,group)) return null;
if(params.get('sample')==='1') return V.buildStationSample(state.national,id,group==='upper');
const response=await fetch(dataBase()+key(id),{cache:'no-cache'});
if(response.status===404 || response.status===403) return null;
if(!response.ok) throw new Error(`HTTP ${response.status}`);
return response.json();
};
return V.joinStation(...await Promise.all([read('surface',STATION_KEY),read('upper',SONDE_KEY)]));
}

/* 지점을 바꾼다. 읽지 못하면 까닭을 적고 전국으로 돌아간다. */
/* 읽는 동안 기온 고도 보정 옆의 표시만 돈다(12-26 사용자: 문구가 생겼다 사라지며 화면이 밀리지 않게). 문구는 못 읽었을 때만 쓴다. */
function busy(on){
ui.spin.classList.toggle('on',on);
ui.spin.setAttribute('aria-label',on?'읽는 중':'');
}

async function setStation(id){
state.station=id;
let problem='';
if(id && !state.stationFiles.has(id)){
busy(true);
let file=null;
try{file=await loadStation(id);}
catch(error){problem=`지점 점수를 읽지 못했습니다: ${error.message}`;}
if(file) state.stationFiles.set(id,file);
else problem=problem||'이 지점의 점수가 아직 없습니다. 다음 검증 뒤에 나옵니다.';
if(state.station!==id) return; // 읽는 동안 다른 지점을 골랐다
}
busy(false);
if(problem) state.station='';
ui.status.textContent=problem;
ui.status.classList.toggle('error',Boolean(problem));
setSource(state.station?V.withStation(state.national,state.stationFiles.get(state.station)):state.national);
fillStations();
fillMetrics();
syncUrl();
render();
}

async function loadSummary(){
if(params.get('sample')==='1') return V.buildSample(Date.now());
const response=await fetch(dataBase()+SUMMARY_KEY,{cache:'no-cache'});
if(response.status===404 || response.status===403) return null;
if(!response.ok) throw new Error(`HTTP ${response.status}`);
return response.json();
}

async function init(){
buildShell();
busy(true);
let summary=null;
const stations=loadStations();
try{
summary=await loadSummary();
}
catch(error){
ui.status.textContent=`검증 결과를 읽지 못했습니다: ${error.message}`;
ui.status.classList.add('error');
}
busy(false);
if(!summary || !(summary.days||[]).length){
ui.notice.hidden=false;
ui.notice.innerHTML='아직 검증 결과가 없습니다. 검증이 시작되면 며칠 뒤부터 채워집니다. <a href="verify.html?sample=1">샘플 자료로 화면 보기</a>';
return;
}
if(summary.sample){
ui.notice.hidden=false;
ui.notice.innerHTML='<b>샘플 자료</b> 화면 확인용으로 만든 가짜 점수입니다. 실제 결과는 <a href="verify.html">여기</a>.';
}
state.national=summary;
setSource(summary);
if(summary.variables) state.variables={...V.VARIABLES,...summary.variables};
state.stations=await stations;
await setStation(hasStation(state.station,groupOf(state.name))?state.station:'');
}

document.addEventListener('DOMContentLoaded',init);
})();
