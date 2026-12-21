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
const SUMMARY_KEY='verify/summary.json';
const PERIODS=[7,30,90];
const SVG_NS='http://www.w3.org/2000/svg';
const params=new URLSearchParams(location.search);
function defaultDays(){
return window.matchMedia && window.matchMedia('(max-width:640px)').matches?7:30;
}
const state={
summary:null,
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

function labelled(text,control){
return el('label',{className:'mg-field'},[el('span',{text}),control]);
}

function metricOf(id){
return V.METRICS.find(metric=>metric.id===id)||V.METRICS[0];
}

function varInfo(name){
return state.variables[name]||V.VARIABLES[name]||{name,unit:''};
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
['sample','base'].forEach(key=>{if(params.has(key)) next.set(key,params.get(key));});
const query=next.toString();
history.replaceState(null,'',location.pathname+(query?'?'+query:''));
}

/* ---------- 화면 골격 ---------- */

function buildShell(){
const root=document.getElementById('verifyApp');
ui.notice=el('div',{className:'mg-notice',hidden:true});
ui.metric=el('select',{onchange:()=>{state.metric=ui.metric.value;syncUrl();render();}},
V.METRICS.map(metric=>el('option',{value:metric.id,text:metricLabel(metric),selected:metric.id===state.metric})));
ui.period=el('select',{onchange:()=>{state.days=Number(ui.period.value);syncUrl();render();}},
PERIODS.map(days=>el('option',{value:days,text:`최근 ${days}일`,selected:days===state.days})));
ui.corr=el('input',{type:'checkbox',checked:state.corr,onchange:()=>{state.corr=ui.corr.checked;syncUrl();render();}});
ui.models=el('div',{className:'mg-models'});
ui.status=el('div',{className:'mg-status'});
ui.bump=el('div',{className:'vf-chart'});
ui.bumpSide=el('div',{className:'vf-side'});
ui.streak=el('div',{className:'vf-streak'});
ui.table=el('div',{className:'mg-grid-table vf-table'});
ui.leadVar=el('select',{onchange:()=>{state.leadVar=ui.leadVar.value;fixLeadStat();syncUrl();renderLead();}});
ui.leadStat=el('select',{onchange:()=>{state.leadStat=ui.leadStat.value;syncUrl();renderLead();}});
ui.lead=el('div',{className:'vf-chart'});
ui.footer=el('div',{className:'mg-footer'});
const header=el('div',{className:'mg-header'},[
el('div',{className:'mg-brand'},[el('h1',{text:'모델예측성능진단'}),el('span',{className:'mg-sub',text:'ASOS·레윈존데 관측 기준, 00/12 UTC 예보'})]),
el('div',{className:'vf-links'},[el('a',{className:'mg-home',href:'meteogram.html',text:'주간예보가이던스'}),el('a',{className:'mg-home',href:'./',text:'일기도'})])
]);
const controls=el('div',{className:'mg-controls'},[
el('div',{className:'mg-row'},[
labelled('순위 기준',ui.metric),
labelled('기간',ui.period),
el('label',{className:'mg-check',title:'모델 격자 고도와 지점 고도의 차이만큼 0.65 °C/100 m로 2 m 기온을 보정한 오차(WMO 표준). 끄면 보정 전 오차를 봅니다.'},[ui.corr,el('span',{text:'기온 고도 보정'})])
]),
ui.models
]);
root.replaceChildren(header,ui.notice,controls,ui.status,
el('h3',{className:'mg-section-title',text:'일별 순위 (초기일별 Day 1~7)'}),
el('div',{className:'vf-bump-wrap'},[ui.bump,ui.bumpSide]),ui.streak,
el('h3',{className:'mg-section-title',text:'기간 누적 점수'}),ui.table,
el('h3',{className:'mg-section-title',text:'리드타임별 점수 (최근 30일)'}),
el('div',{className:'mg-controls vf-lead-controls'},[el('div',{className:'mg-row'},[labelled('변수',ui.leadVar),labelled('점수',ui.leadStat)])]),
ui.lead,ui.footer);
let timer=null;
window.addEventListener('resize',()=>{clearTimeout(timer);timer=setTimeout(render,150);});
}

function fillModels(){
const models=V.orderModels(state.summary.models||V.MODEL_ORDER);
ui.models.replaceChildren(...models.map(model=>{
const info=V.MODEL_INFO[model]||{name:model,color:'#64748b'};
const chip=el('button',{type:'button',className:'mg-chip','aria-pressed':String(!state.off.has(model)),onclick:()=>{
if(state.off.has(model)) state.off.delete(model); else state.off.add(model);
chip.setAttribute('aria-pressed',String(!state.off.has(model)));
syncUrl();render();
}},[el('i',{style:`background:${info.color}`}),el('span',{text:info.name})]);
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
ui.streak.textContent='';
if(!history.length){
const first=V.firstRankDate(state.summary.days,rankDays());
ui.bump.appendChild(el('div',{className:'mg-empty',text:first
?`자료를 모으는 중입니다. 첫 순위는 ${Number(first.slice(4,6))}월 ${Number(first.slice(6,8))}일 낮부터 나옵니다. 모든 모델의 Day 1~${rankDays()} 예보를 관측과 비교한 뒤에 매깁니다.`
:'이 기간에 모든 모델이 검증된 초기일이 아직 없습니다. 최신 순위일은 실시간보다 7~8일 늦습니다.'}));
return;
}
const models=activeModels([...new Set(history.flatMap(item=>Object.keys(item.ranks)))]);
const width=Math.max(320,ui.bump.clientWidth||900);
const left=40,right=86,top=16,row=24;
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
const rows=order.map(model=>{
const info=V.MODEL_INFO[model]||{name:model,color:'#64748b'};
return `<tr><td><i style="background:${info.color}"></i>${info.name}</td><td>${wins[model]||0}</td><td>${fixed(mean[model],1)}</td></tr>`;
}).join('');
ui.bumpSide.innerHTML=`<table><thead><tr><th>모델</th><th>1위</th><th>평균 순위</th></tr></thead><tbody>${rows}</tbody></table><p class="vf-note">순위일 ${history.length}일</p>`;
const streak=V.currentStreak(history);
if(streak){
const info=V.MODEL_INFO[streak.model]||{name:streak.model};
ui.streak.textContent=`최근 순위일(${dateLabel(history[history.length-1].date)} 초기) 1위: ${info.name}${streak.days>1?`, ${streak.days}일 연속`:''}`;
}
}

function renderTable(){
const names=Object.keys(V.VARIABLES).filter(name=>name!=='t2m_raw');
const table=V.periodTable(periodDays(),names,state.corr);
const models=activeModels(state.summary.models||V.MODEL_ORDER);
const metric=metricOf(state.metric);
const history=V.rankHistory(periodDays(),metric,state.corr);
const wins=V.winCounts(history.map(item=>{
const values={};
Object.entries(item.values).forEach(([model,value])=>{if(!state.off.has(model)) values[model]=value;});
return {ranks:V.rankValues(values,V.higherIsBetter(metric))};
}));
const columns=names.map(name=>{
const info=varInfo(name);
if(info.precip) return {name,stat:'ets',threshold:1,head:`${info.name}<small>ETS 1 mm</small>`};
if(info.vector) return {name,stat:'rmse',head:`${info.name}<small>RMSE ${info.unit}</small>`};
return {name,stat:'rmse',bias:true,head:`${info.name}<small>RMSE (BIAS) ${info.unit}</small>`};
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
const head=`<tr><th>모델</th><th>${metricLabel(metric)}<small>1위 횟수</small></th>${columns.map(column=>`<th>${column.head}</th>`).join('')}</tr>`;
const body=models.map(model=>{
const info=V.MODEL_INFO[model]||{name:model,color:'#64748b'};
const cells=columns.map((column,k)=>{
const item=values[k].out[model];
if(!item || !Number.isFinite(item.value)) return '<td class="vf-na">–</td>';
const d=digits(column.name,column.stat);
const tip=column.stat==='ets'
?`POD ${fixed(item.pod,3)}, FAR ${fixed(item.far,3)}, FBI ${fixed(item.fbi,2)}, 표본 ${item.n}`
:`RMSE ${fixed(item.value,d)}, BIAS ${fixed(item.bias,d)}, MAE ${fixed(item.mae,d)}, 표본 ${item.n}`;
const best=values[k].best!==null && Math.abs(item.value-values[k].best)<1e-12;
return `<td class="${best?'vf-best':''}" title="${tip}">${fixed(item.value,d)}${column.bias?` <small>(${item.bias>=0?'+':''}${fixed(item.bias,d)})</small>`:''}</td>`;
}).join('');
return `<tr><td><i style="background:${info.color}"></i>${info.name}</td><td>${wins[model]||0}</td>${cells}</tr>`;
}).join('');
ui.table.innerHTML=`<table><thead>${head}</thead><tbody>${body}</tbody></table><p class="vf-note">변수마다 모든 모델이 Day 1~${rankDays()}을 다 검증한 초기일만 합친 공통 표본입니다. 칸에 마우스를 올리면 MAE·표본 수(강수는 POD·FAR·FBI)가 보입니다. 굵은 칸이 가장 좋은 모델입니다.</p>`;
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
const legend=el('div',{className:'mg-models vf-legend'},models.map(model=>{
const item=V.MODEL_INFO[model]||{name:model,color:'#64748b'};
return el('span',{className:'mg-chip'},[el('i',{style:`background:${item.color}`}),el('span',{text:item.name})]);
}));
ui.lead.appendChild(legend);
const rules=state.summary.rules||{};
if(rules.common_sample){
const ends=V.earlyEnds(rules.max_leads).filter(item=>models.includes(item.model)).map(item=>`${(V.MODEL_INFO[item.model]||{name:item.model}).name} D${Number((item.lead/24).toFixed(1))}`);
ui.lead.appendChild(el('p',{className:'vf-note',text:`같은 리드의 모든 모델은 같은 사례(사이클·지점·시각)로 비교합니다.${ends.length?` 먼저 끝나는 모델: ${ends.join(', ')}. 그 뒤는 남은 모델끼리 비교합니다.`:''}`}));
}
}

function rankDays(){
const leads=(state.summary&&state.summary.rules||{}).day_leads;
return Array.isArray(leads)&&leads[1]?Math.round(leads[1]/24):7;
}

function renderFooter(){
const rules=state.summary.rules||{};
const updated=state.summary.updated_at?new Date(state.summary.updated_at).toLocaleString('ko-KR',{timeZone:'Asia/Seoul'}):'';
ui.footer.innerHTML=`<p>지상: ASOS 매시 관측과 비교합니다. 모델 값은 주간예보가이던스와 같은 격자 선택 규칙(둘러싼 4개 격자 중 육지, 지점 고도와 차이가 가장 작은 격자)으로 고릅니다. `+
`2 m 기온은 (격자 고도 − 지점 고도) × ${(rules.lapse_rate_k_per_m||0.0065)*100} °C/100 m로 보정합니다(WMO 표준, 끄면 보정 전). 고도차가 ${rules.max_dz_m||300} m를 넘는 지점은 ${rules.common_sample?'한 모델이라도 넘으면 모든 모델의 지상 점수에서 뺍니다(강릉·제주 등)':'그 모델의 지상 점수에서 뺍니다'}. `+
`상층: 국내 레윈존데 00/12 UTC 관측과 비교하고, 모델 값은 각 등압면에서 존데가 실제로 있던 위치에 이중선형 내삽합니다.</p>`+
`<p>순위: 초기일마다 00·12 UTC 사이클의 Day 1~${rankDays()} 리드(지상 6시간, 상층 12시간 간격)를 합쳐 매깁니다. 기간 누적 점수표도 같은 리드를 씁니다. 모든 모델이 검증된 날만 순위를 매기므로 최신 순위일은 실시간보다 ${rankDays()}~${rankDays()+1}일 늦습니다. 리드타임별 점수는 모델마다 자기 최대 리드까지 그립니다. 강수 ETS는 6시간 누적 1 mm 기준입니다.</p>`+
(updated?`<p>갱신: ${updated} KST</p>`:'');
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
state.summary=summary;
if(summary.variables) state.variables={...V.VARIABLES,...summary.variables};
ui.status.textContent='';
fillModels();
fillLeadControls();
render();
}

document.addEventListener('DOMContentLoaded',init);
})();
