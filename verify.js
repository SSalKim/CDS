/* 모델예측성능진단 페이지: ASOS·레윈존데 기준 모델별 점수(일별 순위 범프 차트, 기간 누적 점수표, 리드타임 곡선).
   자료는 R2 verify/summary.json 하나(생산 저장소 public_charts/verify). 계산 규칙은 verify-core.js,
   축 눈금은 meteogram-core.js(niceScale)를 같이 쓴다.
   주소 인자: metric=t2m_mae, days=7|30|90, corr=0(기온 고도 보정 끄기), lv=z500, ls=rmse, off=aifs,cmc,
   sample=1(샘플 자료), base=https://.../(자료 주소 바꾸기) */
(function(){
'use strict';

const V=window.VerifyCore;
const M=window.MeteogramCore;
const R2_BASE='https://cds.uzo1o1.party/';
const GUEST_STORE='cdsVerifyWn3';
const SUMMARY_KEY='verify/summary.json';
const PERIODS=[7,30,90];
const SVG_NS='http://www.w3.org/2000/svg';
const params=new URLSearchParams(location.search);
function defaultDays(){
return window.matchMedia && window.matchMedia('(max-width:640px)').matches?7:30;
}
const state={
summary:null, // 화면이 쓰는 요약(WeatherNext 3을 켜면 이 모델도 있는 사례만 합친 것)
source:null, // 받은 그대로의 요약
guest:false,
metric:V.METRICS.some(m=>m.id===params.get('metric'))?params.get('metric'):'t2m_mae',
days:PERIODS.includes(Number(params.get('days')))?Number(params.get('days')):defaultDays(),
corr:params.get('corr')!=='0',
leadVar:params.get('lv')||'t2m',
leadStat:params.get('ls')||'rmse',
off:new Set((params.get('off')||'').split(',').filter(Boolean)),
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

function section(title,note,children,name){
return el('section',{className:`vf-part ${name||''}`},[el('div',{className:'vf-part-head'},[el('h2',{text:title}),note?el('span',{className:'vf-part-note',text:note}):null]),...children]);
}

function metricOf(id){
return V.METRICS.find(metric=>metric.id===id)||V.METRICS[0];
}

function varInfo(name){
const info=state.variables[name]||V.VARIABLES[name]||{name,unit:''};
return {...info,name:info.name.replace(/(\d) hPa/,'$1hPa')};
}

function metricLabel(metric){
const info=varInfo(metric.v);
const stat=metric.stat==='ets'?`ETS ${metric.threshold} mm`:V.STAT_NAMES[metric.stat];
return `${info.name} ${stat}`;
}

function digits(name,statName){
if(statName==='ets'||statName==='pod'||statName==='far'||statName==='fbi') return 3;
return name==='z500'?1:2;
}

function fixed(value,count){
return value===null||value===undefined||!Number.isFinite(value)?'–':value.toFixed(count);
}

function dateLabel(date){
return `${Number(date.slice(4,6))}/${Number(date.slice(6,8))}`;
}

/* WeatherNext 3은 순위일이 며칠 모이기 전에는 꺼 둔다. 켜면 모든 모델을 그 며칠만으로 비교하게 되기 때문이다. */
function guestDefault(){
return V.guestRankedDays(state.source,V.GUEST)>=V.GUEST_DEFAULT_DAYS;
}

/* 이 브라우저에서 마지막으로 고른 켜짐·꺼짐. 주소에는 넣지 않는다(공유한 주소로 드러나지 않게). */
function guestChoice(){
try{return localStorage.getItem(GUEST_STORE);}
catch(error){return null;}
}

/* WeatherNext 3은 로그인한 사람에게만 있다(12-23 사용자, private-access.js). 샘플 화면에서는 주소에 wn3=1을 넣어야 보인다. */
async function guestAllowed(){
if(params.get('sample')==='1') return params.get('wn3')==='1';
if(!CDSPrivate.base()) return false;
try{await CDSPrivate.request('index.json',{timeout:5000});return true;}
catch(error){return false;}
}

function setGuest(on){
state.guest=on && Boolean((state.source.guests||{})[V.GUEST]);
state.summary=state.guest?V.withGuest(state.source,V.GUEST):state.source;
}

function activeModels(list){
return V.orderModels(list).filter(model=>!state.off.has(model));
}

function syncUrl(){
const next=new URLSearchParams();
if(state.metric!=='t2m_mae') next.set('metric',state.metric);
if(state.days!==defaultDays()) next.set('days',String(state.days));
if(!state.corr) next.set('corr','0');
if(state.leadVar!=='t2m') next.set('lv',state.leadVar);
if(state.leadStat!=='rmse') next.set('ls',state.leadStat);
if(state.off.size) next.set('off',[...state.off].join(','));
['sample','base',...(params.get('sample')==='1'?['wn3']:[])].forEach(key=>{if(params.has(key)) next.set(key,params.get(key));});
const query=next.toString();
history.replaceState(null,'',location.pathname+(query?'?'+query:''));
}

/* ---------- 화면 골격 ---------- */

function buildShell(){
const root=document.getElementById('verifyApp');
ui.notice=el('div',{className:'mg-notice',hidden:true});
ui.metric=el('select',{onchange:()=>{state.metric=ui.metric.value;syncUrl();render();}},
V.METRICS.map(metric=>el('option',{value:metric.id,text:metricLabel(metric),selected:metric.id===state.metric})));
ui.period=el('div',{className:'mg-radios',role:'radiogroup','aria-label':'집계 기간'},PERIODS.map(days=>{
const input=el('input',{type:'radio',name:'vfDays',value:days,checked:days===state.days,onchange:()=>{if(input.checked){state.days=days;syncUrl();render();}}});
return el('label',{className:'mg-check mg-radio'},[input,el('span',{text:`${days}일`})]);
}));
ui.corr=el('input',{type:'checkbox',checked:state.corr,onchange:()=>{state.corr=ui.corr.checked;syncUrl();render();}});
ui.models=el('div',{className:'mg-models'});
ui.status=el('div',{className:'mg-status'});
ui.first=el('b',{className:'vf-first'});
ui.bump=el('div',{className:'vf-chart'});
ui.bumpSide=el('div',{className:'vf-side mg-xscroll'});
ui.streak=el('div',{className:'vf-streak'});
ui.table=el('div',{className:'vf-table'});
ui.leadVar=el('select',{onchange:()=>{state.leadVar=ui.leadVar.value;fixLeadStat();syncUrl();renderLead();}});
ui.leadStat=el('select',{onchange:()=>{state.leadStat=ui.leadStat.value;syncUrl();renderLead();}});
ui.lead=el('div',{className:'vf-chart'});
ui.footer=el('div',{className:'mg-footer'});
const corrLabel=el('label',{className:'mg-check',title:'모델 격자 고도와 지점 고도의 차이만큼 0.65 °C/100 m로 2 m 기온을 보정한 오차(WMO 표준). 끄면 보정 전 오차를 봅니다.'},[ui.corr,el('span',{text:'기온 고도 보정'})]);
root.replaceChildren(
el('div',{className:'mg-sheet'},[
el('div',{className:'mg-head'},[
el('div',{className:'mg-cell mg-title'},[el('h1',{text:'모델예측성능진단'}),
el('nav',{},[el('a',{className:'mg-link',href:'meteogram.html',text:'주간예보가이던스'}),el('a',{className:'mg-link',href:'./',text:'일기도'})])]),
cell('순위 기준',pick(ui.metric,option=>option.textContent.replace('(고도 보정)','').replace(' 벡터 오차',' 벡터')),'mg-stn'),cell('집계 기간',ui.period,'mg-days'),cell('기온',corrLabel,'vf-corr'),cell('1위',ui.first,'vf-first-cell')]),
el('div',{className:'mg-opts'},[el('div',{className:'mg-group'},[el('span',{className:'mg-group-name',text:'모델'}),ui.models])])]),
ui.notice,ui.status,
el('div',{className:'vf-two'},[
section('일별 순위','',[ui.bump,ui.bumpSide,ui.streak]),
section('리드타임별 점수','최근 30일',[el('div',{className:'vf-picks'},[pick(ui.leadVar),pick(ui.leadStat)]),ui.lead])]),
section('기간 누적 점수','',[ui.table]),
el('details',{className:'mg-help'},[el('summary',{text:'도움말 · 계산 방법'}),ui.footer]));
let timer=null;
window.addEventListener('resize',()=>{clearTimeout(timer);timer=setTimeout(render,150);});
}

function fillModels(){
const guest=(state.source.guests||{})[V.GUEST]?[V.GUEST]:[];
const models=V.orderModels([...(state.source.models||V.MODEL_ORDER),...guest]);
ui.models.replaceChildren(...models.map(model=>{
const info=V.MODEL_INFO[model]||{name:model,color:'#64748b'};
const isOn=()=>model===V.GUEST?state.guest:!state.off.has(model);
const chip=el('button',{type:'button',className:'mg-model','aria-pressed':String(isOn()),
title:model===V.GUEST?'켜면 지상 점수를 이 모델도 있는 날만으로 비교합니다.':null,onclick:()=>{
if(model===V.GUEST){
setGuest(!state.guest);
try{localStorage.setItem(GUEST_STORE,state.guest?'1':'0');}
catch(error){}
}
else if(state.off.has(model)) state.off.delete(model); else state.off.add(model);
chip.setAttribute('aria-pressed',String(isOn()));
syncUrl();render();
}},[el('i',{style:`background:${info.color}`}),el('span',{className:'mg-full',text:info.name}),el('span',{className:'mg-brief',text:info.name.replace('_GDAPS','')})]);
return chip;
}));
}

function fillLeadControls(){
const names=Object.keys(V.VARIABLES).filter(name=>name!=='t2m_raw');
ui.leadVar.replaceChildren(...names.map(name=>el('option',{value:name,text:varInfo(name).name,selected:name===state.leadVar})));
fixLeadStat();
}

function leadStats(name){
const info=varInfo(name);
if(info.precip) return ['ets','pod','far','fbi','mae'];
if(info.vector) return ['rmse','mae'];
return ['rmse','bias','mae'];
}

function fixLeadStat(){
const stats=leadStats(state.leadVar);
if(!stats.includes(state.leadStat)) state.leadStat=stats[0];
ui.leadStat.replaceChildren(...stats.map(name=>el('option',{value:name,text:name==='ets'||name==='pod'||name==='far'||name==='fbi'?`${V.STAT_NAMES[name]} (1 mm)`:V.STAT_NAMES[name],selected:name===state.leadStat})));
}

/* ---------- 그리기 ---------- */

function render(){
if(!state.summary) return;
renderBump();
renderTable();
renderLead();
renderFooter();
syncPicks();
}

function periodDays(){
return V.filterDays(state.summary.days,state.days);
}

function renderBump(){
const metric=metricOf(state.metric);
const history=V.rankHistory(periodDays(),metric,state.corr).map(item=>{
// 끈 모델은 빼고 다시 순위를 매긴다.
const values={};
Object.entries(item.values).forEach(([model,value])=>{if(!state.off.has(model)) values[model]=value;});
return {date:item.date,values,ranks:V.rankValues(values,V.higherIsBetter(metric))};
});
ui.bump.replaceChildren();
ui.bumpSide.replaceChildren();
ui.first.textContent='';
ui.streak.textContent='';
if(!history.length){
const first=V.firstRankDate(state.summary.days,rankDays(),state.guest?V.variableOf(metric.v,state.corr):'');
ui.first.textContent=first?`첫 순위는 ${Number(first.slice(4,6))}월 ${Number(first.slice(6,8))}일 낮에 나옵니다`:'아직 순위를 매길 날이 없습니다';
ui.bump.appendChild(el('div',{className:'mg-empty',text:first
?`자료를 모으는 중입니다. 첫 순위는 ${Number(first.slice(4,6))}월 ${Number(first.slice(6,8))}일 낮부터 나옵니다. 모든 모델의 Day 1~${rankDays()} 예보를 관측과 비교한 뒤에 매깁니다.`
:'이 기간에 모든 모델이 검증된 초기일이 아직 없습니다. 최신 순위일은 실시간보다 7~8일 늦습니다.'}));
return;
}
const models=activeModels([...new Set(history.flatMap(item=>Object.keys(item.ranks)))]);
const width=Math.max(320,ui.bump.clientWidth||900);
// Room for the longest name at the end of its line: WeatherNext 3 is wider than KIM_GDAPS.
const left=40,right=models.includes(V.GUEST)?104:86,top=16,row=24;
const height=top+row*Math.max(models.length,1)+22;
const step=history.length>1?(width-left-right)/(history.length-1):0;
const x=k=>left+(history.length>1?k*step:(width-left-right)/2);
const y=rank=>top+(rank-1)*row+row/2;
const chart=svg('svg',{width,height,class:'vf-svg',role:'img','aria-label':`${metricLabel(metric)} 일별 순위`});
for(let rank=1;rank<=models.length;rank++){
chart.appendChild(svg('line',{x1:left,x2:width-right,y1:y(rank),y2:y(rank),class:'mg-grid'}));
chart.appendChild(svg('text',{x:left-14,y:y(rank)+4,class:'mg-ytick','text-anchor':'end'},`${rank}위`));
}
const every=Math.max(1,Math.ceil(history.length/Math.max(2,Math.floor((width-left-right)/46))));
history.forEach((item,k)=>{
if(k%every===0 || k===history.length-1) chart.appendChild(svg('text',{x:x(k),y:height-6,class:'mg-hour','text-anchor':'middle'},dateLabel(item.date)));
});
const dots=step>=14;
models.forEach(model=>{
const info=V.MODEL_INFO[model]||{name:model,color:'#64748b'};
const points=history.map((item,k)=>item.ranks[model]?[x(k),y(item.ranks[model]),item,k]:null);
let path='';
points.forEach((point,k)=>{
if(!point) return;
path+=(k&&points[k-1]?'L':'M')+point[0].toFixed(1)+','+point[1].toFixed(1);
});
const group=svg('g',{class:'vf-line','data-model':model});
group.appendChild(svg('path',{d:path,fill:'none',stroke:info.color,'stroke-width':dots?2.4:2,'stroke-linejoin':'round'}));
points.forEach(point=>{
if(!point) return;
const [px,py,item]=point;
const value=item.values[model];
const label=`${info.name} ${dateLabel(item.date)} 초기: ${item.ranks[model]}위, ${metricLabel(metric)} ${fixed(value,digits(metric.v,metric.stat))}`;
if(dots){
const dot=svg('g',{});
dot.appendChild(svg('circle',{cx:px,cy:py,r:8,fill:info.color}));
dot.appendChild(svg('text',{x:px,y:py+3.5,class:'vf-dot-text','text-anchor':'middle'},String(item.ranks[model])));
group.appendChild(titled(dot,label));
}
else group.appendChild(titled(svg('circle',{cx:px,cy:py,r:3,fill:info.color}),label));
});
const last=points.filter(Boolean).pop();
if(last) group.appendChild(svg('text',{x:last[0]+(dots?11:6),y:last[1]+4,class:'vf-end',fill:info.color},info.name));
chart.appendChild(group);
});
ui.bump.appendChild(chart);
const wins=V.winCounts(history);
const mean={};
models.forEach(model=>{
const ranks=history.map(item=>item.ranks[model]).filter(Boolean);
mean[model]=ranks.length?ranks.reduce((a,b)=>a+b,0)/ranks.length:null;
});
const order=[...models].sort((a,b)=>(mean[a]??99)-(mean[b]??99));
const nameOf=model=>(V.MODEL_INFO[model]||{name:model}).name;
const line=(title,value)=>`<tr><th>${title}</th>${order.map(model=>`<td>${value(model)}</td>`).join('')}</tr>`;
ui.bumpSide.innerHTML=`<table>${line('모델',model=>nameOf(model).replace('_GDAPS',''))}${line('1위 한 날',model=>wins[model]||0)}${line('평균 순위',model=>fixed(mean[model],1))}</table>`;
const top1=[...models].sort((a,b)=>(wins[b]||0)-(wins[a]||0) || (mean[a]??99)-(mean[b]??99))[0];
if(top1) ui.first.replaceChildren(el('span',{className:'mg-brief',text:'1위 '}),`${nameOf(top1)}, ${history.length}일 중 ${wins[top1]||0}일`);
const streak=V.currentStreak(history);
if(streak) ui.streak.textContent=`가장 최근 순위일(${dateLabel(history[history.length-1].date)} 초기) 1위는 ${nameOf(streak.model)}${streak.days>1?`, ${streak.days}일 연속`:''}입니다.`;
}

function renderTable(){
const names=Object.keys(V.VARIABLES).filter(name=>name!=='t2m_raw');
const table=V.periodTable(periodDays(),names,state.corr);
const models=activeModels(state.summary.models||V.MODEL_ORDER);
const columns=names.map(name=>{
const info=varInfo(name);
if(info.precip) return {name,stat:'ets',threshold:1};
return {name,stat:'rmse',bias:!info.vector};
});
const values=columns.map(column=>{
const entry=table[column.name];
const out={};
models.forEach(model=>{
if(column.stat==='ets'){
const t=(entry.tables[V.tableKey(entry.variable,column.threshold)]||{})[model];
out[model]={value:V.categorical(t,'ets'),pod:V.categorical(t,'pod'),far:V.categorical(t,'far'),fbi:V.categorical(t,'fbi'),n:t?t[0]+t[1]+t[2]+t[3]:0};
}
else{
const cell=entry.sums[model];
out[model]={value:V.stat(cell,'rmse'),bias:V.stat(cell,'bias'),mae:V.stat(cell,'mae'),n:cell?cell[0]:0};
}
});
const ranked=models.map(model=>out[model].value).filter(Number.isFinite);
const best=ranked.length?(column.stat==='ets'?Math.max(...ranked):Math.min(...ranked)):null;
return {out,best};
});
const any=values.some(item=>item.best!==null);
if(!any){ui.table.innerHTML=`<p class="vf-note">모든 모델이 Day 1~${rankDays()}을 다 검증한 날이 생기면 점수가 채워집니다.</p>`;return;}
const head=`<tr><th>변수</th>${models.map(model=>`<th><i style="background:${(V.MODEL_INFO[model]||{}).color}"></i>${(V.MODEL_INFO[model]||{name:model}).name.replace('_GDAPS','')}</th>`).join('')}</tr>`;
const rowOf=(column,k)=>{
const info=varInfo(column.name);
const cells=models.map(model=>{
const item=values[k].out[model];
if(!item || !Number.isFinite(item.value)) return '<td class="vf-na">–</td>';
const d=digits(column.name,column.stat);
const tip=column.stat==='ets'?`POD ${fixed(item.pod,3)}, FAR ${fixed(item.far,3)}, FBI ${fixed(item.fbi,2)}, 표본 ${item.n}`
:`RMSE ${fixed(item.value,d)}, BIAS ${fixed(item.bias,d)}, MAE ${fixed(item.mae,d)}, 표본 ${item.n}`;
const best=values[k].best!==null && Math.abs(item.value-values[k].best)<1e-12;
return `<td class="${best?'vf-best':''}" title="${tip}"><b>${fixed(item.value,d)}</b>${column.bias?`<small>${item.bias>=0?'+':'−'}${fixed(Math.abs(item.bias),d)}</small>`:'<small></small>'}</td>`;
}).join('');
return `<tr><th>${info.name.replace(' 벡터 오차',' 벡터').replace('(T−Td)','').replace('(고도 보정)','')}<small>${info.precip?'ETS, 1 mm':info.unit}</small></th>${cells}</tr>`;
};
const band=(title,group)=>`<tr class="vf-band"><th colspan="${models.length+1}">${title}</th></tr>`+columns.map((column,k)=>(varInfo(column.name).group==='upper')===(group==='upper')?rowOf(column,k):'').join('');
ui.table.innerHTML=`<div class="mg-xscroll"><table><thead>${head}</thead><tbody>${band('지상','surface')}${band('고층','upper')}</tbody></table></div><p class="vf-note">큰 숫자는 RMSE(강수는 ETS), 작은 숫자는 BIAS. 굵은 숫자가 가장 좋은 모델.</p>`;
}

function renderLead(){
const leads=state.summary.leads||{};
const name=V.variableOf(state.leadVar,state.corr);
const info=varInfo(state.leadVar);
const curves=V.leadCurve(leads,name,state.leadStat,1);
const models=activeModels(Object.keys(curves));
ui.lead.replaceChildren();
const all=models.flatMap(model=>curves[model].map(point=>point.value));
if(!all.length){
ui.lead.appendChild(el('div',{className:'mg-empty',text:'아직 리드타임별 점수가 없습니다.'}));
return;
}
const width=Math.max(320,ui.lead.clientWidth||900);
const left=48,right=14,top=14,height=260,bottom=28;
const categoricalStat=['ets','pod','far','fbi'].includes(state.leadStat);
const scale=M.niceScale(Math.min(...all),Math.max(...all),5,{zero:!categoricalStat&&state.leadStat!=='bias',minSpan:categoricalStat?0.1:0.5});
const maxLead=Math.max(24,Math.ceil(Math.max(...models.flatMap(model=>curves[model].map(point=>point.lead)))/24)*24);
const dayStep=maxLead/24>10 && width<700?2:1;
const x=lead=>left+(width-left-right)*lead/maxLead;
const y=value=>top+(height-top-bottom)*(1-(value-scale.min)/(scale.max-scale.min||1));
const chart=svg('svg',{width,height,class:'vf-svg',role:'img','aria-label':`${info.name} 리드타임별 ${V.STAT_NAMES[state.leadStat]}`});
scale.ticks.forEach(value=>{
chart.appendChild(svg('line',{x1:left,x2:width-right,y1:y(value),y2:y(value),class:value===0?'mg-grid mg-zero':'mg-grid'}));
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
const group=svg('g',{'data-model':model});
group.appendChild(svg('path',{d:path,fill:'none',stroke:color,'stroke-width':2}));
points.forEach(point=>group.appendChild(titled(svg('circle',{cx:x(point.lead),cy:y(point.value),r:2.6,fill:color}),
`${(V.MODEL_INFO[model]||{name:model}).name} +${point.lead}h: ${fixed(point.value,digits(state.leadVar,state.leadStat))} (표본 ${point.n})`)));
chart.appendChild(group);
});
chart.appendChild(svg('text',{x:left,y:10,class:'mg-unit'},categoricalStat?`${V.STAT_NAMES[state.leadStat]} (1 mm)`:`${V.STAT_NAMES[state.leadStat]} (${info.unit})`));
ui.lead.appendChild(chart);
ui.lead.appendChild(el('div',{className:'vf-key'},models.map(model=>el('span',{},[el('i',{style:`background:${(V.MODEL_INFO[model]||{}).color}`}),(V.MODEL_INFO[model]||{name:model}).name]))));
const since=state.guest?V.guestUpperStart(state.source,V.GUEST,name):null;
if(since) ui.lead.appendChild(el('p',{className:'vf-note',text:`WeatherNext 3의 고층 자료가 ${dateLabel(since)} 초기부터라 모든 모델을 그 뒤 사례만으로 비교했습니다. 아직 표본이 적습니다.`}));
}

function rankDays(){
const leads=(state.summary&&state.summary.rules||{}).day_leads;
return Array.isArray(leads)&&leads[1]?Math.round(leads[1]/24):7;
}

function renderFooter(){
const rules=state.summary.rules||{};
const updated=state.summary.updated_at?new Date(state.summary.updated_at).toLocaleString('ko-KR',{timeZone:'Asia/Seoul'}):'';
const ends=V.earlyEnds(rules.max_leads).map(item=>`${(V.MODEL_INFO[item.model]||{name:item.model}).name} ${Number((item.lead/24).toFixed(1))}일`);
const rows=[
['비교','지상은 ASOS 매시 관측, 고층은 국내 레윈존데 00·12 UTC 관측.'],
['기온 보정',`격자와 지점의 고도차 100 m마다 ${(rules.lapse_rate_k_per_m||0.0065)*100}°C. 고도차가 ${rules.max_dz_m||300} m를 넘는 지점은 뺌.`],
['순위',`초기일마다 1~${rankDays()}일 예보를 합쳐 매김. 모든 모델이 검증된 날만 매겨서 ${rankDays()}~${rankDays()+1}일 늦음.`],
['리드타임',`모든 모델을 같은 사례로 비교.${ends.length?` 먼저 끝나는 모델: ${ends.join(', ')}.`:''}`],
['누적 점수','순위와 같은 날만 합침. 칸에 마우스를 올리면 MAE와 표본 수(강수는 POD, FAR, FBI).'],
['WeatherNext 3',state.guest?`점수는 이 모델도 있는 날만 합침(지상은 ${dateLabel((state.source.guests[V.GUEST]||{}).from||'')} 초기부터, 고층은 2026.12.22. 12UTC 초기부터이며 순위와 누적 점수에는 ${rankDays()}일 예보까지 검증된 뒤부터 넣음). 기온·이슬점은 지상 관측소용 예보(0.05°)라 고도 보정 없이 비교. 앙상블 평균이라 약한 비는 넓고 강한 비는 약하게 나옴. 원자료 Google DeepMind(CC BY 4.0), 일부 날짜는 <a href="https://open-meteo.com/" target="_blank" rel="noopener">Weather data by Open-Meteo.com</a>, 점수는 CDS가 계산.`:''],
['갱신',updated?`${updated} KST`:'']
];
ui.footer.innerHTML='<dl>'+rows.filter(row=>row[1]).map(([name,text])=>`<dt>${name}</dt><dd>${text}</dd>`).join('')+'</dl>';
}

/* ---------- 시작 ---------- */

async function loadSummary(){
if(params.get('sample')==='1') return V.buildSample(Date.now());
const response=await fetch(dataBase()+SUMMARY_KEY,{cache:'no-cache'});
if(response.status===404 || response.status===403) return null;
if(!response.ok) throw new Error(`HTTP ${response.status}`);
return response.json();
}

async function init(){
buildShell();
ui.status.textContent='검증 결과를 읽는 중…';
let summary=null;
const allowed=guestAllowed();
try{
summary=await loadSummary();
}
catch(error){
ui.status.textContent=`검증 결과를 읽지 못했습니다: ${error.message}`;
ui.status.classList.add('error');
}
if(!summary || !(summary.days||[]).length){
ui.notice.hidden=false;
ui.notice.innerHTML='아직 검증 결과가 없습니다. 검증이 시작되면 며칠 뒤부터 채워집니다. <a href="verify.html?sample=1">샘플 자료로 화면 보기</a>';
if(!ui.status.classList.contains('error')) ui.status.textContent='';
return;
}
if(summary.sample){
ui.notice.hidden=false;
ui.notice.innerHTML='<b>샘플 자료</b> 화면 확인용으로 만든 가짜 점수입니다. 실제 결과는 <a href="verify.html">여기</a>.';
}
state.source=summary;
if(!await allowed) delete summary.guests;
setGuest(guestChoice()?guestChoice()==='1':guestDefault());
if(summary.variables) state.variables={...V.VARIABLES,...summary.variables};
ui.status.textContent='';
fillModels();
fillLeadControls();
render();
}

document.addEventListener('DOMContentLoaded',init);
})();
