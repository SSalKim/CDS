// 조회 이력 화면: 표의 칸과 예측시간·보조 선택 목록 팝업. 공통 값과 화면 전환은 app.js에 있다.
const $=id=>document.getElementById(id);
const number=value=>Number(value||0).toLocaleString('ko-KR');
const MODE_NAMES={single:'기본',compare:'모델비교',overview:'종합분석',trend:'예측경향'};
const deviceName=value=>({desktop:'PC',mobile:'휴대폰',tablet:'태블릿'}[value]||'기록 없음');
const date=(value,zone='Asia/Seoul',seconds=false)=>new Intl.DateTimeFormat('sv-SE',{
  timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',...(seconds?{second:'2-digit'}:{})
}).format(new Date(value));
// 대분류·분류 이름은 서버(whoami)가 준다.
let labels={menus:{},categories:{}};
const menuName=menu=>labels.menus[menu]||menu||'';
const categoryName=(menu,id)=>labels.categories[menu]?.[id]||id||'';
const categoryOf=item=>item.category_label||categoryName(item.menu,item.region);
const locationLabel=item=>item.city||item.country?[item.city||'도시 미확인',item.country].filter(Boolean).join(' · '):'기록 없음';
function cell(row,value,cls){const td=document.createElement('td');td.textContent=value??'';if(cls)td.className=cls;row.append(td);return td;}
function emptyRow(tbody,columns,text){const tr=document.createElement('tr');const td=cell(tr,text,'empty');td.colSpan=columns;tbody.replaceChildren(tr);}
const lead=value=>value===null||value===undefined?'-':`+${String(value).padStart(3,'0')}`;
// 리드 목록 팝업: 마우스를 올리거나 포커스하면 열리고, 포인터가 팝업으로 옮겨 가는 동안 유지되며(짧은 닫힘 지연),
// 클릭하거나 탭하면 다시 탭하거나 바깥을 클릭하거나 Escape를 누를 때까지 열린 채 고정된다.
const leadPopup={el:null,button:null,pinned:false,timer:0};
let quietFocus=null;
const hovered=()=>!!leadPopup.el?.matches(':hover');
function refocus(button){quietFocus=button;button?.focus();quietFocus=null;}
function hideLeads(){
  clearTimeout(leadPopup.timer);leadPopup.el?.remove();
  if(leadPopup.button){leadPopup.button.setAttribute('aria-expanded','false');leadPopup.button.removeAttribute('aria-describedby');}
  Object.assign(leadPopup,{el:null,button:null,pinned:false});
}
function scheduleHideLeads(){if(!leadPopup.el||leadPopup.pinned)return;clearTimeout(leadPopup.timer);leadPopup.timer=setTimeout(hideLeads,300);}
function placeLeads(){
  const {el,button}=leadPopup;if(!el||!button)return;
  const rect=button.getBoundingClientRect();
  if(rect.bottom<0||rect.top>innerHeight){hideLeads();return;}
  const below=innerHeight-rect.bottom-12,above=rect.top-12,room=Math.max(below,above);
  el.style.maxHeight=Math.max(120,Math.min(340,room))+'px';
  const height=el.getBoundingClientRect().height,width=el.getBoundingClientRect().width;
  el.style.left=Math.max(8,Math.min(innerWidth-width-8,rect.left))+'px';
  el.style.top=Math.max(8,height<=below||below>=above?rect.bottom+4:rect.top-height-4)+'px';
}
// spec: {title, name, rows:[{main, sub}]} — 예보 리드와 보조 패널 선택 목록에 쓴다.
function showLeads(button,spec,pin){
  if(leadPopup.button===button){
    clearTimeout(leadPopup.timer);
    if(pin){leadPopup.pinned=true;leadPopup.el.classList.add('pinned');}
    return;
  }
  hideLeads();
  const el=document.createElement('div');el.className='lead-tooltip';el.id='leadTooltip';el.setAttribute('role','tooltip');
  const head=document.createElement('div');head.className='lead-head';
  const title=document.createElement('span');title.textContent=spec.title;
  const close=document.createElement('button');close.type='button';close.className='lead-close';close.title='닫기';close.setAttribute('aria-label',spec.name+' 목록 닫기');
  close.append(CDSAdminIcon('X'));close.onclick=()=>{hideLeads();refocus(button);};
  head.append(title,close);
  const items=document.createElement('ol');items.className='lead-list';
  for(const row of spec.rows){
    const item=document.createElement('li');const main=document.createElement('b');main.textContent=row.main;if(row.mono)main.className='mono';item.append(main);
    if(row.sub){const sub=document.createElement('span');sub.textContent=row.sub;item.append(sub);}
    items.append(item);
  }
  el.append(head,items);
  el.addEventListener('pointerenter',()=>clearTimeout(leadPopup.timer));
  el.addEventListener('pointerleave',event=>{if(event.pointerType==='mouse')scheduleHideLeads();});
  el.addEventListener('focusout',event=>{if(!el.contains(event.relatedTarget)&&event.relatedTarget!==button&&!hovered())scheduleHideLeads();});
  document.body.append(el);
  Object.assign(leadPopup,{el,button,pinned:!!pin});el.classList.toggle('pinned',!!pin);
  button.setAttribute('aria-expanded','true');button.setAttribute('aria-describedby','leadTooltip');
  placeLeads();
}
function listButton(className,count,label,spec){
  const button=document.createElement('button');button.type='button';button.className=className;button.textContent=`[${count}]`;
  button.setAttribute('aria-label',label);button.setAttribute('aria-expanded','false');
  button.addEventListener('pointerenter',event=>{if(event.pointerType==='mouse')showLeads(button,spec,false);});
  button.addEventListener('pointerleave',event=>{if(event.pointerType==='mouse')scheduleHideLeads();});
  button.addEventListener('focus',()=>{if(quietFocus!==button&&button.matches(':focus-visible'))showLeads(button,spec,false);});
  button.addEventListener('blur',event=>{if(!leadPopup.el?.contains(event.relatedTarget)&&!hovered())scheduleHideLeads();});
  button.addEventListener('click',()=>{if(leadPopup.button===button&&leadPopup.pinned)hideLeads();else showLeads(button,spec,true);});
  return button;
}
const detailText=entry=>entry.label||entry.detail_label||entry.token||entry.detail_token||'';
const unique=values=>[...new Set(values.filter(Boolean))];
function forecastCell(tr,item){
  const all=item.forecasts||[{hour:item.forecast_hour,valid_utc:item.valid_utc}];
  // 비교·종합분석은 한 화면의 칸마다 기록이 있으므로 같은 예측시간은 한 번만 센다.
  const single=(item.view_mode||'single')==='single';
  const list=[...new Map(all.map(entry=>[[entry.run_utc,entry.hour,single?entry.detail_token:''].join('|'),entry])).values()];
  const td=cell(tr,lead(list[0]?.hour));
  // 한 행에 보조 선택이 여러 개일 수 있다. 리드 자체가 다를 때만 리드 목록을 띄운다.
  if(list.length>1&&new Set(list.map(entry=>String(entry.hour))).size>1){
    const several=single&&(item.details||[]).length>1;
    const rows=list.map(entry=>({mono:true,main:lead(entry.hour),sub:[several?detailText(entry):'',entry.valid_utc?date(entry.valid_utc).slice(5)+' KST':''].filter(Boolean).join(' · ')}));
    td.append(listButton('lead-count',list.length,`조회 ${list.length}장, 예측시간 목록`,{title:`예측시간 ${list.length}장 · 조회순`,name:'예측시간',rows}));
  }
}
const runsOf=item=>(item.runs||[]).map(entry=>entry.id).sort().reverse();
// 예측경향과 분석장·편집일기도는 한 행에 초기시각이 여럿이다. 최신 것을 적고 나머지는 [n] 목록으로.
function runCell(tr,item){
  const runs=runsOf(item);
  const td=cell(tr,date(runs[0]||item.run_utc,'UTC'));
  if(runs.length>1)td.append(listButton('run-count',runs.length,`초기시각 ${runs.length}개 목록`,
    {title:`초기시각 ${runs.length}개 · 최신순`,name:'초기시각',rows:runs.map(run=>({mono:true,main:date(run,'UTC')+' UTC'}))}));
}
// 유효시각은 적은 초기시각의 것.
const shownValid=item=>item.forecasts?.find(entry=>entry.run_utc===runsOf(item)[0])?.valid_utc||item.forecasts?.[0]?.valid_utc||item.valid_utc;
// 모델비교로 함께 본 모델은 접지 않고 모두 적는다.
function modelCell(tr,item){
  const names=unique((item.models||[]).map(entry=>entry.label||entry.id));
  if(names.length<2){cell(tr,names[0]||item.model_label||item.model_id);return;}
  const td=cell(tr,names.join(', '),'wrap');td.title=`${names.length}개 모델 비교`;
}
function productCell(tr,item){
  const overview=item.view_mode==='overview'&&item.products?.length>0;
  // 종합분석: 함께 본 산출물을 모두 적고, 지점 등은 산출물 옆에 붙인다.
  const name=overview
    ?item.products.map(entry=>entry.details?.length?`${entry.label} (${entry.details.join(', ')})`:entry.label).join(', ')
    :item.product_label||item.product_id;
  const product=cell(tr,name,overview?'wrap':'');
  const sub=document.createElement('span');sub.className='secondary';
  const details=overview?[]:item.details?.length?item.details:(item.detail_token?[{token:item.detail_token,label:item.detail_label}]:[]);
  const category=overview?unique(item.products.map(entry=>entry.category_label||categoryName(item.menu,entry.region))).join(', '):categoryOf(item);
  sub.textContent=[[item.menu_label||menuName(item.menu),category].filter(Boolean).join(' › '),details[0]?detailText(details[0]):''].filter(Boolean).join(' · ');
  if(details.length)product.title='보조 선택: '+details.map(detailText).join(', ');
  if(details.length>1){
    const rows=details.map(entry=>({main:detailText(entry),sub:entry.views>1?`${number(entry.views)}회`:''}));
    sub.append(listButton('detail-count',details.length,`보조 선택 ${details.length}개 목록`,{title:`보조 선택 ${details.length}개 · 조회순`,name:'보조 선택',rows}));
  }
  product.append(sub);
}
document.addEventListener('pointerdown',event=>{if(leadPopup.el&&!leadPopup.el.contains(event.target)&&!leadPopup.button?.contains(event.target))hideLeads();});
document.addEventListener('keydown',event=>{if(event.key==='Escape'&&leadPopup.el){const button=leadPopup.button;hideLeads();refocus(button);}});
// 팝업 안에서 스크롤해도 닫히지 않고, 페이지를 스크롤하면 버튼을 따라 움직인다.
window.addEventListener('scroll',event=>{if(leadPopup.el&&!leadPopup.el.contains(event.target))placeLeads();},true);
window.addEventListener('resize',placeLeads);
// 휴대폰에서는 표가 줄마다 접히므로 칸 이름을 data-name으로 남긴다(styles.css).
const NAMES=['','누가','IP','도시','모델','','초기','예측','유효','보기','환경','표출'];
function showHistory(data,append){
  hideLeads();
  const body=$('historyRows');if(!append)body.replaceChildren();
  for(const item of data.rows){const tr=document.createElement('tr');const stamp=cell(tr,date(item.occurred_at,'Asia/Seoul',true),'when');
    if(item.view_count>1)stamp.title=date(item.first_seen,'Asia/Seoul',true)+' ~ '+date(item.occurred_at,'Asia/Seoul',true);
    const who=cell(tr,''),person=personOf(item.visitor_key),name=document.createElement('button');
    name.type='button';name.className='link';name.textContent=person.name;name.title='이 사람의 조회 이력';name.onclick=()=>openHistory({person:person.id});who.append(name);
    cell(tr,item.ip_address||'기록 없음','net ip');cell(tr,locationLabel(item),'net');
    modelCell(tr,item);productCell(tr,item);
    runCell(tr,item);forecastCell(tr,item);
    cell(tr,item.menu==='guidance'?'-':date(shownValid(item)));// 가이던스는 여러 날 치 그래프라 유효시각이 하나가 아니다.
    cell(tr,MODE_NAMES[item.view_mode]||'기본');
    cell(tr,deviceName(item.device_class));cell(tr,item.outcome==='view'?'조회':'못 띄움',item.outcome==='view'?'':'warn');
    [...tr.cells].forEach((td,index)=>{if(NAMES[index])td.dataset.name=NAMES[index];});
    tr.cells[4].classList.add('model');tr.cells[5].classList.add('chart');body.append(tr);}
  if(!body.children.length)emptyRow(body,12,'이 조건에 맞는 조회가 없어요.');
}
