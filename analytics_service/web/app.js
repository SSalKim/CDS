const $=id=>document.getElementById(id);
const form=$('filters');
let tab='overview',visitor='',cursor=null,busy=false;
let recentUsers=[];
const nicknames=new Map();
const device=value=>({desktop:'PC',mobile:'모바일',tablet:'태블릿'}[value]||'기록 없음');
const number=value=>Number(value||0).toLocaleString('ko-KR');
// Main menu (대분류) and first-dropdown category (분류) names come from the API (whoami).
let labels={menus:{},categories:{}};
const menuName=menu=>labels.menus[menu]||menu||'';
const categoryName=(menu,id)=>labels.categories[menu]?.[id]||id||'';
const categoryOf=item=>item.category_label||categoryName(item.menu,item.region);
function buildCategories(){
  const select=form.elements.category,menu=form.elements.menu.value,current=select.value;
  select.replaceChildren(new Option('전체 분류',''));
  for(const [id,name] of Object.entries(labels.menus)){
    if(menu&&menu!==id)continue;
    const group=document.createElement('optgroup');group.label=name;
    for(const [category,label] of Object.entries(labels.categories[id]||{}))group.append(new Option(label,id+':'+category));
    select.append(group);
  }
  select.value=[...select.options].some(option=>option.value===current)?current:'';
}
const date=(value,zone='Asia/Seoul',seconds=false)=>new Intl.DateTimeFormat('sv-SE',{
  timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',...(seconds?{second:'2-digit'}:{})
}).format(new Date(value));
const today=()=>new Date(Date.now()+9*3600000).toISOString().slice(0,10);
function params(){
  const p=new URLSearchParams(new FormData(form));
  // "menu:category" -> menu + region (첫 번째 드롭다운 값이 저장되는 열).
  const [menu,category]=(p.get('category')||'').split(':');p.delete('category');
  if(category){p.set('menu',menu);p.set('region',category);}
  for(const [key,value] of [...p]) if(!value)p.delete(key);return p;
}
async function api(route,p=params()){
  const response=await fetch('/admin/api/'+route+'?'+p,{credentials:'same-origin',cache:'no-store'});
  if(response.status===403) throw new Error('관리자 인증이 필요합니다. 이 페이지를 새로 열어 로그인해 주세요.');
  if(!response.ok) throw new Error(response.status===400?'조회기간과 필터를 확인해 주세요.':'통계를 불러오지 못했습니다. 잠시 후 다시 조회해 주세요.');
  return response.json();
}
function cell(row,value,cls){const td=document.createElement('td');td.textContent=value??'';if(cls)td.className=cls;row.append(td);return td;}
function empty(tbody,columns){const tr=document.createElement('tr');const td=cell(tr,'조회된 기록이 없습니다.','empty');td.colSpan=columns;tbody.replaceChildren(tr);}
const store={get(key){try{return localStorage.getItem('cds.admin.'+key);}catch{return null;}},set(key,value){try{localStorage.setItem('cds.admin.'+key,value);}catch{}}};
function setTab(value){if(!document.getElementById(value))value='overview';tab=value;store.set('tab',value);document.querySelectorAll('.view').forEach(el=>el.hidden=el.id!==tab);document.querySelectorAll('[data-tab]').forEach(el=>el.setAttribute('aria-selected',String(el.dataset.tab===tab)));}
function userButton(row,key,nickname='',editable=false){
  nicknames.set(key,nickname||'');
  const td=cell(row,'');td.className='user-identity';
  const button=document.createElement('button');button.type='button';button.textContent=nickname||key.slice(0,10);button.title='이 브라우저의 조회 이력';
  button.onclick=()=>{visitor=key;setTab('history');void refresh();};td.append(button);
  if(nickname){const id=document.createElement('span');id.className='secondary';id.textContent=key.slice(0,10);td.append(id);}
  if(editable){const edit=document.createElement('button');edit.type='button';edit.className='alias-edit';edit.title='별칭 편집';edit.setAttribute('aria-label','별칭 편집');edit.append(CDSAdminIcon('Pencil'));edit.onclick=()=>editNickname(td,key,nickname);td.append(edit);}
}
function editNickname(td,key,nickname){
  const editor=document.createElement('form');editor.className='alias-editor';
  const input=document.createElement('input');input.value=nickname||'';input.maxLength=40;input.setAttribute('aria-label','사용자 별칭');
  const save=document.createElement('button');save.title='저장';save.setAttribute('aria-label','별칭 저장');save.append(CDSAdminIcon('Check'));
  const cancel=document.createElement('button');cancel.type='button';cancel.title='취소';cancel.setAttribute('aria-label','별칭 편집 취소');cancel.append(CDSAdminIcon('X'));
  const restore=()=>renderUsers();cancel.onclick=restore;input.onkeydown=event=>{if(event.key==='Escape')restore();};
  editor.append(input,save,cancel);td.replaceChildren(editor);input.focus();
  editor.onsubmit=async event=>{
    event.preventDefault();save.disabled=true;
    try{
      const response=await fetch('/admin/api/nickname',{method:'PUT',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify({visitor_key:key,nickname:input.value})});
      if(!response.ok)throw new Error('별칭을 저장하지 못했습니다. 다시 시도해 주세요.');
      const value=await response.json();for(const item of recentUsers)if(item.visitor_key===key)item.nickname=value.nickname;
      nicknames.set(key,value.nickname);renderUsers();
    }catch(error){$('error').textContent=error.message;$('error').hidden=false;save.disabled=false;}
  };
}
function showTiles(id,items,field,labelKey,title,onSelect){
  const box=$(id);box.replaceChildren();
  for(const item of items||[]){
    const tile=document.createElement('button');tile.type='button';tile.className='menu-tile';
    const active=form.elements[field].value===item[field];tile.classList.toggle('selected',active);tile.setAttribute('aria-pressed',String(active));
    tile.title=active?title+' 필터 해제':item[labelKey]+'만 보기';
    const name=document.createElement('span');name.textContent=item[labelKey];
    const value=document.createElement('strong');value.textContent=number(item.series_views);
    const users=document.createElement('small');users.textContent=number(item.users)+' 브라우저';
    tile.append(name,value,users);
    tile.onclick=()=>{form.elements[field].value=active?'':item[field];onSelect?.();void refresh();};
    box.append(tile);
  }
}
function showStats(data){
  const o=data.overview;
  $('views').textContent=number(o.views);$('usersCount').textContent=number(o.users);$('series').textContent=number(o.series_views);$('missing').textContent=number(o.missing);$('load').textContent=o.average_load_ms===null?'-':(o.average_load_ms/1000).toFixed(1)+'초';
  // 가이던스만 걸러 본 화면에서는 전부 가이던스이므로 적지 않는다.
  const included=[o.compare_views&&`비교 화면 ${number(o.compare_views)}회`,o.guidance_views&&o.guidance_views<o.views&&`가이던스 ${number(o.guidance_views)}회`].filter(Boolean);
  $('viewsNote').textContent=included.length?included.join(', ')+' 포함':'';
  const top=$('topRows');top.replaceChildren();
  data.top.forEach((item,index)=>{const tr=document.createElement('tr');cell(tr,index+1,'rank');cell(tr,item.menu_label||menuName(item.menu));
    const model=cell(tr,'');const filter=document.createElement('button');filter.type='button';filter.textContent=item.model_label||item.model_id;
    filter.title=(form.elements.model_id.value===item.model_id?'모델 필터 해제':'이 모델만 보기');
    filter.onclick=()=>{form.elements.model_id.value=form.elements.model_id.value===item.model_id?'':item.model_id;void refresh();};model.append(filter);
    [categoryOf(item),item.product_label||item.product_id].forEach(value=>cell(tr,value));
    [number(item.series_views),number(item.users),number(item.cycles)].forEach(value=>cell(tr,value,'num'));top.append(tr);});
  if(!data.top.length)empty(top,8);
  const details=$('detailRows');details.replaceChildren();
  (data.details||[]).forEach((item,index)=>{const tr=document.createElement('tr');cell(tr,index+1,'rank');
    [item.menu_label||menuName(item.menu),categoryOf(item),item.product_label||item.product_id].forEach(value=>cell(tr,value));
    const options=item.options||[],first=options[0]||{};
    const detail=cell(tr,detailText(first));if(!first.label)detail.title='선택값 이름 수집 전 기록 (코드: '+first.token+')';
    if(options.length>1)detail.append(listButton('detail-count',options.length,`보조 선택 ${options.length}개 목록`,
      {title:`보조 선택 ${options.length}개 · 조회순`,name:'보조 선택',rows:options.map(entry=>({main:detailText(entry),sub:`${number(entry.views)}회`}))}));
    [number(item.series_views),number(item.users),number(item.models)].forEach(value=>cell(tr,value,'num'));details.append(tr);});
  if(!(data.details||[]).length)empty(details,8);
  // 대분류·보기 방식 타일: 누르면 그것만 거르고, 다시 누르면 해제.
  showTiles('menuTiles',data.menus,'menu','menu_label','대분류',buildCategories);
  showTiles('modeTiles',data.modes,'mode','mode_label','보기 방식');
  const bars=$('dailyBars');bars.replaceChildren();const max=Math.max(1,...data.daily.map(x=>x.views));
  for(const item of data.daily){const wrap=document.createElement('div');wrap.className='bar-item';wrap.title=`${item.day}: ${number(item.views)}회 / ${number(item.users)} 브라우저`;
    const value=document.createElement('span');value.textContent=number(item.views);const bar=document.createElement('div');bar.className='bar';bar.style.height=(item.views/max*76)+'px';const label=document.createElement('span');label.textContent=item.day.slice(5);wrap.append(value,bar,label);bars.append(wrap);}
  if(!data.daily.length){const span=document.createElement('p');span.className='note';span.textContent='조회된 기록이 없습니다.';bars.append(span);}
  // 새로 관측된 모델을 추가하면서도 선택한 필터는 유지한다.
  const select=form.elements.model_id;
  for(const item of data.distribution){const known=[...select.options].find(x=>x.value===item.model_id);
    if(known){known.textContent=item.model_label||item.model_id;continue;}
    const opt=document.createElement('option');opt.value=item.model_id;opt.textContent=item.model_label||item.model_id;select.append(opt);}
}
function locationLabel(item){return item.city || item.country ? [item.city||'도시 미확인',item.country].filter(Boolean).join(' · ') : '기록 없음';}
function renderUsers(){
  const term=$('userSearch').value.trim().toLowerCase();
  const rows=recentUsers.filter(item=>[item.nickname,item.visitor_key,item.ip_address,item.city,item.country].some(value=>String(value||'').toLowerCase().includes(term)));
  const body=$('userRows');body.replaceChildren();
  for(const item of rows){const tr=document.createElement('tr');userButton(tr,item.visitor_key,item.nickname,true);
    cell(tr,item.ip_address||'기록 없음','ip-address');cell(tr,locationLabel(item));
    cell(tr,device(item.device_class));
    [number(item.views),number(item.series_views),number(item.sessions),date(item.first_seen,'Asia/Seoul',true),date(item.last_seen,'Asia/Seoul',true)].forEach(value=>cell(tr,value));body.append(tr);}
  if(!rows.length)empty(body,9);
}
function showUsers(data){recentUsers=data.rows;renderUsers();}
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
const MODE_NAMES={single:'기본',compare:'모델비교',overview:'종합분석',trend:'예측경향'};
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
function showHistory(data,append){
  hideLeads();
  const body=$('historyRows');if(!append)body.replaceChildren();
  for(const item of data.rows){const tr=document.createElement('tr');const stamp=cell(tr,date(item.occurred_at,'Asia/Seoul',true));
    if(item.view_count>1)stamp.title=date(item.first_seen,'Asia/Seoul',true)+' ~ '+date(item.occurred_at,'Asia/Seoul',true);
    userButton(tr,item.visitor_key,item.nickname);
    cell(tr,item.ip_address||'기록 없음','ip-address');cell(tr,locationLabel(item));
    cell(tr,MODE_NAMES[item.view_mode]||'기본');modelCell(tr,item);productCell(tr,item);
    runCell(tr,item);forecastCell(tr,item);
    cell(tr,item.menu==='guidance'?'-':date(shownValid(item)));// 가이던스는 여러 날 치 그래프라 유효시각이 하나가 아니다.
    cell(tr,device(item.device_class));cell(tr,item.outcome==='view'?'조회':'미표출');body.append(tr);}
  if(!body.children.length)empty(body,12);cursor=data.next;$('more').hidden=!cursor;
}
async function refresh(append=false){
  if(busy)return;busy=true;$('error').hidden=true;$('status').textContent='불러오는 중';
  for(const button of form.querySelectorAll('button'))button.disabled=true;
  try{
    const p=params();if(visitor&&tab==='history')p.set('visitor_key',visitor);if(append&&cursor)p.set('cursor',cursor);
    if(tab==='history')p.set('group','series');
    if(tab==='overview')showStats(await api('stats',p));
    if(tab==='users')showUsers(await api('users',p));
    if(tab==='history')showHistory(await api('history',p),append);
    const exp=params();if(visitor&&tab==='history')exp.set('visitor_key',visitor);$('export').href='/admin/api/export.csv?'+exp;
    $('historyTitle').textContent=visitor?'사용자 '+(nicknames.get(visitor)||visitor.slice(0,10))+' 조회 이력':'전체 조회 이력';$('clearUser').hidden=!visitor;
    $('status').textContent='갱신 '+date(Date.now())+' KST';
  }catch(error){$('error').textContent=error.message;$('error').hidden=false;$('status').textContent='조회 실패';}
  finally{busy=false;for(const button of form.querySelectorAll('button'))button.disabled=false;}
}
function preset(days){const end=today(),start=new Date(Date.parse(end+'T00:00:00Z')-(days-1)*86400000).toISOString().slice(0,10);form.elements.start.value=form.elements.start.min&&start<form.elements.start.min?form.elements.start.min:start;form.elements.end.value=end;syncAuto();document.querySelectorAll('[data-days]').forEach(button=>button.classList.toggle('selected',Number(button.dataset.days)===days));}
form.onsubmit=event=>{event.preventDefault();void refresh();};
form.onchange=event=>{if(event.target.name==='menu')buildCategories();
  if(event.target.name==='category'&&event.target.value){form.elements.menu.value=event.target.value.split(':')[0];buildCategories();}
  if(event.target.type==='date'){document.querySelectorAll('[data-days]').forEach(button=>button.classList.remove('selected'));syncAuto();}void refresh();};
document.querySelectorAll('[data-days]').forEach(button=>button.onclick=()=>{preset(Number(button.dataset.days));void refresh();});
document.querySelectorAll('[data-tab]').forEach(button=>button.onclick=()=>{setTab(button.dataset.tab);void refresh();});
$('more').onclick=()=>void refresh(true);$('clearUser').onclick=()=>{visitor='';void refresh();};
$('userSearch').oninput=renderUsers;
// 지난 기간만 고른 경우는 바뀌지 않으므로 자동 새로고침을 건너뛴다(D1 읽기 절약). 팝업이나 편집 창이 열려 있을 때도 기다린다.
function liveRange(){return form.elements.end.value>=today();}
function syncAuto(){const live=liveRange();$('auto').disabled=!live;$('autoLabel').title=live?'':'오늘이 포함된 기간에서만 자동 갱신합니다.';$('autoLabel').classList.toggle('disabled',!live);}
$('auto').checked=store.get('auto')==='1';$('auto').onchange=event=>{event.stopPropagation();store.set('auto',$('auto').checked?'1':'0');};
// D1 읽기 한도 때문에 5분마다(30초에서 늘림). 새 조회는 수집 즉시 요약에 반영되므로 수동 새로고침은 언제든 최신이다.
setInterval(()=>{if($('auto').checked&&liveRange()&&document.visibilityState==='visible'&&!document.querySelector('.alias-editor')&&!leadPopup.el)void refresh();},300000);
preset(1);setTab(store.get('tab')||'overview');form.elements.start.max=today();form.elements.end.max=today();
api('whoami').then(owner=>{$('owner').textContent=owner.email;labels={menus:owner.menus||{},categories:owner.categories||{}};buildCategories();const min=new Date(Date.parse(today()+'T00:00:00Z')-(owner.retention_days-1)*86400000).toISOString().slice(0,10);form.elements.start.min=min;form.elements.end.min=min;return refresh();}).catch(error=>{$('error').textContent=error.message;$('error').hidden=false;$('status').textContent='인증 필요';});
