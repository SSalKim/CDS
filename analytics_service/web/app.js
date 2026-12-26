// 통계 화면: 자료를 한 번 읽어 요약·생산표·사람과 시간을 그린다. 세는 기준은 report.js, 만드는 장수는 production.js, 이력 표는 history.js.
const R=CDSReport,P=CDSProduction;
const store={get(key){try{return localStorage.getItem('cds.admin.'+key);}catch{return null;}},set(key,value){try{localStorage.setItem('cds.admin.'+key,value);}catch{}}};
const TABS=['summary','charts','people','history'],WEEKDAYS=['일','월','화','수','목','금','토'];
const today=()=>R.dayOf(Date.now());
const state={rows:null,aliases:[],aliasesKnown:false,retention:30,tab:'summary',days:7,start:'',end:'',excludeMine:store.get('excludeMine')!=='0',person:null,visit:null,phoneDay:null,browsers:null,cursor:null};
const filters=$('filters');

// h('div.card',{title:'x'},자식...) 문자열은 언제나 글자로만 들어간다.
function h(spec,props,...children){
  const [tag,...classes]=spec.split('.'),el=document.createElement(tag||'div');if(classes.length)el.className=classes.join(' ');
  if(props&&(typeof props!=='object'||props instanceof Node||Array.isArray(props))){children.unshift(props);props=null;}
  for(const [key,value] of Object.entries(props||{})){
    if(value===undefined||value===null)continue;
    if(key==='style')for(const [name,css] of Object.entries(value))el.style.setProperty(name,css);
    else if(key.startsWith('on'))el.addEventListener(key.slice(2),value);
    else if(key==='data')Object.assign(el.dataset,value);
    else el.setAttribute(key,value);
  }
  el.append(...children.flat(Infinity).filter(child=>child!==null&&child!==undefined&&child!==false));return el;
}
function svg(tag,attributes,...children){const el=document.createElementNS('http://www.w3.org/2000/svg',tag);for(const [key,value] of Object.entries(attributes))el.setAttribute(key,value);el.append(...children);return el;}
const px=value=>`${value}px`,pct=value=>`${Math.round(value*10000)/100}%`;
const percent=value=>value>0&&value<.01?'1% 미만':`${Math.round(value*100)}%`;
const images=value=>value>=10000?`${(value/10000).toFixed(1)}만 장`:`${number(value)}장`;
const weekday=day=>WEEKDAYS[new Date(day+'T00:00:00Z').getUTCDay()];
const dayTone=day=>({토:'sat',일:'sun'}[weekday(day)]||'');
const shortDay=day=>`${Number(day.slice(5,7))}월 ${Number(day.slice(8))}일`;
const clock=stamp=>date(stamp).slice(11);
// 한글 받침에 맞춘 조사. 영문 모델 이름은 읽는 소리로 정한다.
const FINAL_SOUND=new Set(['ICON','UKUM']);
const withJosa=(word,[closed,open])=>{const code=word.charCodeAt(word.length-1)-0xAC00;return word+((code>=0&&code<11172?code%28>0:FINAL_SOUND.has(word))?closed:open);};
const and=(a,b)=>b?withJosa(a,['과 ','와 '])+b:a;

const MODEL=new Map(P.MODELS.map(model=>[model.id,model]));
const SHORT=new Map(P.REGIONS.flatMap(region=>region.products));
let modelNames=new Map();
const modelName=id=>MODEL.get(id)?.name||modelNames.get(id)||id;
const colour=id=>MODEL.get(id)?.color||'#8a949b';
const strip=id=>h('i.strip',{style:{background:colour(id)}});
const isMap=item=>item.menu==='forecast'&&(item.region==='asia'||item.region==='hkor');
// 일기도가 아닌 페이지: 그림 이름 대신 메뉴 이름을 쓴다.
const PAGES=new Set(['guidance','verify']);
const chartName=item=>isMap(item)&&SHORT.get(item.product_id)||(PAGES.has(item.menu)?menuName(item.menu):item.product_label||item.product_id);
const placeName=item=>isMap(item)?{asia:'아시아',hkor:'한반도'}[item.region]:categoryName(item.menu,item.region);
const placeOrMenu=item=>{const place=placeName(item);return place&&place!==chartName(item)?place:menuName(item.menu);};

let personOf=visitor=>R.people(state.aliases)(visitor);
let report=null,month=null;
const range=()=>({start:state.start,end:state.end});
const mineKnown=()=>state.aliases.some(item=>item.mine);
const excluding=()=>state.excludeMine&&mineKnown();
function rebuild(){
  const common={aliases:state.aliases,excludeMine:excluding()};
  personOf=R.people(state.aliases);
  report=R.build(state.rows||[],{...range(),...common});
  const end=today();month=R.build(state.rows||[],{start:R.addDays(end,-29),end,...common});
  modelNames=new Map((state.rows||[]).map(row=>[row.model_id,row.model_label]));
}

/* ---------- 읽기 ---------- */
async function api(route,params){
  const response=await fetch('/admin/api/'+route+(params?'?'+params:''),{credentials:'same-origin',cache:'no-store'});
  if(response.status===403)throw new Error('관리자 로그인이 풀렸어요. 이 페이지를 새로 열어 로그인해 주세요.');
  if(response.status===404)throw new Error('통계 서버가 아직 옛 버전이에요. 배포를 마친 뒤 새로고침해 주세요.');
  if(!response.ok)throw new Error(response.status===400?'기간과 거르기를 확인해 주세요.':'통계를 불러오지 못했어요. 잠시 뒤 다시 눌러 주세요.');
  return response.json();
}
let loading=null;
// 처음에는 보관하는 30일을 한 번 읽고, 그다음부터는 오늘(과 마지막으로 읽은 날)만 다시 읽는다.
async function loadLooks(){
  const end=today(),first=R.addDays(end,-(state.retention-1));
  const start=state.rows&&state.loadedDay>=first?state.loadedDay:first;
  const data=await api('looks',new URLSearchParams({start,end}));
  state.rows=R.replaceDays((state.rows||[]).filter(row=>row.day>=first),data);
  state.aliases=data.aliases;state.loadedDay=end;
}
function scopeParams(){
  const p=new URLSearchParams(range());
  if(excluding()&&!state.person)p.set('exclude_mine','1');
  return p;
}
function historyParams(){
  const p=scopeParams(),values=new FormData(filters);
  for(const [key,value] of values)if(value)p.set(key,value);
  const [menu,category]=(p.get('category')||'').split(':');p.delete('category');
  if(category){p.set('menu',menu);p.set('region',category);}
  if(state.person){const visitors=visitorsOf(state.person);if(visitors.length)p.set('visitor_key',visitors.slice(0,20).join(','));}
  return p;
}
const visitorsOf=person=>[...new Set((state.rows||[]).map(row=>row.visitor))].filter(visitor=>personOf(visitor).id===person);
let historySeq=0;
async function loadHistory(append=false){
  const seq=++historySeq,p=historyParams(),table=$('historyTable');table.setAttribute('aria-busy','true');
  $('export').href='/admin/api/export.csv?'+p;
  p.set('group','series');if(append&&state.cursor)p.set('cursor',state.cursor);
  let data;try{data=await api('history',p);}finally{if(seq===historySeq)table.removeAttribute('aria-busy');}
  if(seq!==historySeq)return;// 그사이 거르기를 바꿨다
  noteIps(data.rows);showHistory(data,append);state.cursor=data.next;$('more').hidden=!data.next;
  // 이름 없는 브라우저가 있으면 같은 IP를 쓴 사람을 찾으려고 브라우저 목록을 기간마다 한 번만 읽는다.
  if(!browsersFor.startsWith(new URLSearchParams(range())+'|')&&data.rows.some(row=>!aliasOf(row.visitor_key)?.nickname)){await loadBrowsers();redrawNames();}
}
// 같은 IP를 쓴 브라우저끼리 이어 본다. IPv6는 기기마다 뒤쪽이 달라서 같은 인터넷인 앞 네 묶음(/64)만 본다.
const ipUsers=new Map(),aliasOf=visitor=>state.aliases.find(alias=>alias.visitor_key===visitor);
function ipKey(ip){
  if(!ip?.includes(':'))return ip||'';
  const [head,tail]=ip.split('::'),left=head?head.split(':'):[],right=tail?tail.split(':'):[];
  return (tail===undefined?left:[...left,...Array(Math.max(0,8-left.length-right.length)).fill('0'),...right]).slice(0,4).join(':');
}
function noteIps(rows){for(const row of rows){const key=ipKey(row.ip_address);if(!key)continue;if(!ipUsers.has(key))ipUsers.set(key,new Set());ipUsers.get(key).add(row.visitor_key);}}
function sameIp(visitor){
  const own=personOf(visitor).id,found=new Map();
  for(const users of ipUsers.values())if(users.has(visitor))for(const other of users){const person=personOf(other);if(person.id!==own)found.set(person.id,{name:person.name,named:!!aliasOf(other)?.nickname,mine:found.get(person.id)?.mine||!!aliasOf(other)?.mine});}
  return [...found.values()];
}
const redrawNames=()=>document.querySelectorAll('#historyRows .name-cell').forEach(box=>{if(!box.querySelector('form'))box.redraw();});
let browsersFor='';
async function loadBrowsers(){
  const p=new URLSearchParams(range()),key=p+'|'+state.version;
  if(browsersFor===key)return;
  state.browsers=(await api('users',p)).rows;browsersFor=key;noteIps(state.browsers);
}
async function guarded(work){
  $('error').hidden=true;
  try{await work();}
  catch(error){$('error').textContent=error.message;$('error').hidden=false;return false;}
  return true;
}
const newest=()=>(state.rows||[]).reduce((latest,row)=>Math.max(latest,row.last_seen),0);
async function refresh(auto=false){
  if(loading)return loading;
  const before=newest();
  $('status').textContent='불러오는 중';$('reload').disabled=true;
  loading=(async()=>{
    const ok=await guarded(async()=>{await loadLooks();});
    $('status').textContent=ok?`갱신 ${shortDay(today())} ${clock(Date.now())}`:'읽지 못함';
    $('reload').disabled=false;loading=null;
    // 자동 갱신에서 새 조회가 없으면 이력과 브라우저 목록을 다시 읽지 않는다.
    if(auto&&ok&&newest()===before)return;
    state.version=(state.version||0)+1;rebuild();await draw();
  })();
  return loading;
}

/* ---------- 화면 전환과 공통 조작 ---------- */
async function draw(){
  document.querySelectorAll('[data-tab]').forEach(button=>button.setAttribute('aria-current',button.dataset.tab===state.tab?'page':'false'));
  document.querySelectorAll('.view').forEach(view=>{view.hidden=view.id!==state.tab;});
  document.querySelectorAll('[data-days]').forEach(button=>button.setAttribute('aria-pressed',String(Number(button.dataset.days)===state.days)));
  $('start').value=state.start;$('end').value=state.end;$('excludeMine').checked=excluding();
  syncAuto();if(!state.rows)return;
  if(state.tab==='summary')drawSummary();
  if(state.tab==='charts')drawCharts();
  if(state.tab==='people'){drawPeople();await guarded(loadBrowsers);if(state.tab==='people')drawBrowsers();}
  if(state.tab==='history'){drawFilters();await guarded(()=>loadHistory());}
}
function show(tab,push=true){
  if(!TABS.includes(tab))tab='summary';
  const moved=tab!==state.tab;state.tab=tab;hideLeads();
  if(push&&location.hash!=='#'+tab)history.pushState(null,'','#'+tab);
  if(moved)scrollTo(0,0);
  return draw();
}
function setPreset(days){
  const end=today();state.days=days;state.end=end;state.start=R.addDays(end,-(days-1));state.visit=null;state.phoneDay=null;
}
function changeRange(){rebuild();return draw();}
// 다른 화면에서 조회 이력으로. 거르기를 비우고 누른 것만 건다.
function openHistory({person=null,...values}={}){
  for(const select of filters.querySelectorAll('select'))select.value='';
  state.person=person;
  drawFilters();
  if(values.menu)filters.elements.menu.value=values.menu;
  drawFilters();
  if(values.region)filters.elements.category.value=values.menu+':'+values.region;
  for(const key of ['model_id','product_id','mode','outcome'])if(values[key]){
    const select=filters.elements[key];
    if(![...select.options].some(option=>option.value===values[key]))select.append(new Option(key==='model_id'?modelName(values[key]):values.label||values[key],values[key]));
    select.value=values[key];
  }
  return show('history');
}
function options(select,items){
  const current=select.value;select.replaceChildren(new Option('전체',''),...items);
  select.value=[...select.options].some(option=>option.value===current)?current:'';
}
function drawFilters(){
  const {model_id,menu,category,product_id}=filters.elements,rows=state.rows||[];
  options(model_id,[...modelNames.keys()].sort((a,b)=>modelName(a).localeCompare(modelName(b))).map(id=>new Option(modelName(id),id)));
  options(menu,Object.entries(labels.menus).map(([id,name])=>new Option(name,id)));
  options(category,Object.entries(labels.menus).filter(([id])=>!menu.value||menu.value===id).map(([id,name])=>{
    const group=h('optgroup',{label:name});for(const [region,label] of Object.entries(labels.categories[id]||{}))group.append(new Option(label,id+':'+region));return group;}));
  const [pickedMenu,region]=category.value?category.value.split(':'):[menu.value,''],products=new Map();
  for(const row of rows)if((!pickedMenu||row.menu===pickedMenu)&&(!region||row.region===region))products.set(row.product_id,row.product_label||row.product_id);
  options(product_id,[...products].sort((a,b)=>a[1].localeCompare(b[1],'ko')).map(([id,name])=>new Option(name,id)));
  const person=state.person&&(report.people.get(state.person)?.name||R.people(state.aliases)(visitorsOf(state.person)[0]||'').name);
  $('historyTitle').textContent=person?withJosa(person,['이 본 것','가 본 것']):'조회 이력';$('clearUser').hidden=!person;
  $('historyTable').classList.toggle('with-net',$('showNetwork').checked);
}
const live=()=>state.end>=today();
function syncAuto(){$('auto').disabled=!live();$('autoLabel').title=live()?'':'오늘이 포함된 기간에서만 자동으로 갱신해요.';$('autoLabel').classList.toggle('disabled',!live());}
const section=(title,note,...body)=>h('section',h('h2',title,note?h('small',note):null),...body);
const nothing=text=>h('p.nothing',text);

/* ---------- 요약 ---------- */
function drawSummary(){
  const {looks}=report,view=$('summary'),period=state.days===1?'오늘':state.days?`지난 ${state.days}일 동안`:`${shortDay(state.start)}부터 ${shortDay(state.end)}까지`;
  const em=text=>h('em',text);
  if(!looks.length){
    view.replaceChildren(h('p.lead',`${period} 본 그림이 없어요.`),leadNote(),h('div.grid.bottom',decide(),h('div')));return;
  }
  const top=R.topCharts(looks,10),peak=R.busiest(looks),first=top[0];
  const lead=h('p.lead',`${period} `,em(`${R.persons(looks)}명`),'이 그림을 ',em(`${number(looks.length)}번`),' 봤어요.',h('br'),
    withJosa(`${placeOrMenu(first)} ${chartName(first)}`.trim(),['을','를']),' 가장 많이 열었고, ',em(`${peak.from}시에서 ${peak.to}시 사이`),'에 몰렸어요.');
  view.replaceChildren(lead,leadNote(),
    h('div.grid.top',
      section('많이 연 그림','누르면 조회 이력으로',h('div.rows.chart-rows',top.map(item=>h('button.row',{type:'button',onclick:()=>openHistory({menu:item.menu,region:item.region,product_id:item.product_id,label:item.product_label}),title:`${chartName(item)}: ${number(item.total)}번, ${item.people}명`},
        h('span.name',h('b',chartName(item)),h('small',placeOrMenu(item))),
        h('span.bar',h('i',{style:{width:pct(item.total/first.total*.82)}}),h('b',number(item.total))),
        h('span.models',item.models.slice(0,3).map(id=>h('span',strip(id),modelName(id)))))))),
      h('div.right',
        h('div.pair',section('보는 시각','진할수록 많이 봤어요',heat(looks)),section('며칠 뒤까지 보나','그보다 먼 예보를 연 비율',reachChart(looks))),
        section('어느 모델을 보나',modeNote(looks),modelCounts(looks)))),
    h('div.grid.bottom',decide(),whoRows()));
}
const leadNote=()=>h('p.lead-note',[report.openings?`저절로 뜬 첫 화면 ${number(report.openings)}번은 뺐어요.`:'',
  !mineKnown()?'아직 내 브라우저를 표시하지 않아 내 조회도 들어 있어요.':excluding()?'':'내 조회도 들어 있어요.'].filter(Boolean).join(' '),
  !mineKnown()?h('button.link',{type:'button',onclick:markMine},'내 브라우저 표시하기'):null);
const modeNote=looks=>R.count(looks,look=>look.mode).map(([mode,total])=>`${MODE_NAMES[mode]||mode} ${percent(total/looks.length)}`).join(' · ');
function modelCounts(looks){
  const totals=new Map(R.count(looks,look=>look.model_id)),inner=P.MODELS.reduce((sum,model)=>sum+(totals.get(model.id)||0),0),rest=looks.length-inner,most=Math.max(1,...totals.values());
  return h('div.model-counts',P.MODELS.map(model=>h('button',{type:'button',title:model.name+' 조회 이력',onclick:()=>openHistory({model_id:model.id})},
    h('i.top',{style:{background:model.color}}),h('span',model.name),h('i.bar',{style:{width:pct((totals.get(model.id)||0)/most*.5)}}),h('b',number(totals.get(model.id))))),
    rest?h('button.rest',{type:'button',title:'분석장·지역 모델·레이더 등',onclick:()=>show('charts')},h('i.top'),h('span','그 밖'),h('i.bar',{style:{width:pct(rest/most*.5)}}),h('b',number(rest))):null);
}
function heat(looks){
  // 8일이 넘으면 요일로 모은다.
  const days=R.daysBetween(state.start,state.end),byWeek=days.length>7;
  const rows=byWeek?['월','화','수','목','금','토','일'].map(name=>({label:name,tone:{토:'sat',일:'sun'}[name]||'',test:look=>weekday(look.day)===name}))
    :days.map(day=>({label:`${Number(day.slice(8))}일 ${weekday(day)}`,tone:dayTone(day),test:look=>look.day===day}));
  const table=rows.map(row=>{const cells=Array(24).fill(0);for(const look of looks)if(row.test(look))cells[Math.floor(R.hourOf(look.first))]++;return cells;}),most=Math.max(1,...table.flat());
  return h('div.heat',rows.map((row,index)=>[h('span.day',{class:'day '+row.tone},row.label),...table[index].map((value,hour)=>h('i',{title:`${row.label} ${hour}시: ${value}번`,style:value?{'--level':String(.18+.82*value/most)}:null,class:value?'on':''}))]),
    h('span'),[0,6,12,18].map(hour=>h('span.hour',`${hour}시`)));
}
function reachChart(looks){
  const {total,share}=R.reach(looks);if(!total)return nothing('예측시간이 있는 조회가 없어요.');
  const W=440,H=236,left=40,right=12,top=12,X=day=>left+day*(W-left-right)/15,Y=value=>top+(1-value)*(H-top-26);
  const points=share.map((value,day)=>`${X(day).toFixed(1)} ${Y(value).toFixed(1)}`).join('L');
  const text=(x,y,value,anchor='middle',cls='')=>svg('text',{x,y,'text-anchor':anchor,class:cls},value);
  const chart=svg('svg',{viewBox:`0 0 ${W} ${H}`,role:'img','aria-label':`5일 뒤까지 ${percent(share[5])}, 10일 뒤까지 ${percent(share[10])}`},
    ...[0,.25,.5,.75,1].map(value=>svg('line',{x1:left,x2:W-right,y1:Y(value),y2:Y(value),class:value?'grid-line':'base-line'})),
    ...[0,.5,1].map(value=>text(left-8,Y(value)+4,percent(value),'end')),
    svg('path',{d:`M${points}L${X(15)} ${Y(0)}L${X(0)} ${Y(0)}Z`,class:'area'}),svg('path',{d:`M${points}`,class:'line'}),
    ...[0,5,10,15].map(day=>text(X(day),H-6,day?`${day}일`:'당일',day===15?'end':'middle')),
    ...[5,10].flatMap(day=>[svg('circle',{cx:X(day),cy:Y(share[day]),r:5,class:'dot'}),text(X(day)+7,Y(share[day])-11,`${day}일 뒤 ${percent(share[day])}`,'start','strong')]),
    ...share.map((value,day)=>svg('rect',{x:X(day)-14,y:top,width:28,height:H-top-26,fill:'transparent'},svg('title',{},`${day?day+'일 뒤까지':'당일'}: ${percent(value)}`))));
  return h('div.reach',chart);
}
// 언제나 최근 30일로 본다. 7일만 보면 가끔 쓰는 그림까지 안 보는 것으로 나온다.
function decide(){
  const day=today(),made=R.matrix(month,P),maps=month.looks.filter(look=>look.menu==='forecast'&&look.lead!==null),share=test=>maps.length?maps.filter(test).length/maps.length:0;
  const far=R.count(maps.filter(look=>look.lead>240),look=>look.model_id).slice(0,2).map(([id])=>modelName(id)),lost=R.count(month.missing,look=>look.model_id).slice(0,2).map(([id])=>modelName(id));
  const row=(name,text,value,label,action)=>h('div.row',h('b.name',name),h('span.text',text),h('b.value',value),action?h('button.link',{type:'button',onclick:action},label):h('span.link'));
  const month30=()=>{setPreset(30);rebuild();};
  return section('정할 만한 것','최근 30일',h('div.rows.decide',!month.looks.length?nothing('아직 모인 조회가 없어요.'):[
    row('아무도 안 본 그림',`만드는 그림 중 ${made.unseen.length}가지를 30일 동안 안 열었어요.`,'한 달 '+images(made.unseenMonth),'목록 보기',()=>{month30();state.focusUnseen=true;void show('charts');}),
    row('06/18Z 사이클',`예보장 조회의 ${percent(share(R.isSub))}가 06Z나 18Z였어요.`,'한 달 '+images(R.monthly(P,day,([,sub])=>sub)),'모델별로 보기',()=>{month30();void show('charts');}),
    row('10일보다 먼 예보',`예보장 조회의 ${percent(share(look=>look.lead>240))}예요.${far.length?` ${withJosa(and(...far),['이','가'])} 많아요.`:''}`,'한 달 '+images(R.monthly(P,day,(_,model)=>P.FAR[model]||0)),'모델별로 보기',()=>{month30();void show('charts');}),
    row('못 띄운 그림',month.missing.length?`${and(...lost)}에서 많았어요.`:'그림이 안 뜬 적이 없어요.',`${number(month.missing.length)}번`,'언제인지 보기',month.missing.length?()=>{month30();void openHistory({outcome:'missing'});}:null)]));
}
function whoRows(){
  const days=R.daysBetween(state.start,state.end).slice(-30),people=R.count(report.looks,look=>look.person),table=people.map(([person])=>days.map(day=>report.looks.filter(look=>look.person===person&&look.day===day).length)),most=Math.max(1,...table.flat());
  return section('누가 봤나','누르면 그 사람의 조회 이력',h('div.rows.who-rows',people.slice(0,12).map(([person,total],index)=>{
    const mine=report.looks.filter(look=>look.person===person),[model]=R.count(mine,look=>look.model_id)[0],last=mine.reduce((latest,look)=>Math.max(latest,look.last),0);
    return h('button.row',{type:'button',onclick:()=>openHistory({person})},h('b.name',report.people.get(person).name),
      h('span.spark',table[index].map((value,at)=>h('i',{title:`${shortDay(days[at])}: ${value}번`,class:value?'on':'',style:{height:value?px(Math.max(3,value/most*26)):'1px'}}))),
      h('b.total',number(total)),h('span.fav',strip(model),modelName(model)),h('span.last',`마지막 ${Number(R.dayOf(last).slice(8))}일 ${clock(last)}`));})));
}

/* ---------- 생산표 ---------- */
function drawCharts(){
  const table=R.matrix(report,P),most=Math.max(1,...table.regions.flatMap(region=>[...region.products,...region.extra].flatMap(([product])=>P.MODELS.map(model=>table.cell(model.id,region.id,product)?.total||0))));
  const tally=test=>report.looks.filter(test),covered=R.daysBetween(state.start,state.end).length;
  const cellOf=(model,region,product,label)=>{
    const seen=table.cell(model.id,region.id,product),made=P.daily(model.id,region.id,product,state.end).reduce((sum,value)=>sum+value,0),name=`${model.name} ${region.name} ${label}`;
    if(!seen)return h('td',h('span',{class:made?'cell-box unseen':'cell-box none',title:made?`${name}: 안 봄, 하루 ${made}장 만듦`:`${name}: 안 봄, 기상청 그림`},made?h('span.sr','안 봄'):'0'));
    const level=Math.pow(seen.total/most,.62),grids=[...seen.grids].map(([grid,total])=>`${grid} ${total}번`).join(', ');
    return h('td',h('button.cell-box',{type:'button',class:'cell-box seen'+(level>.77?' dark':''),style:{'--level':String(.08+.92*level)},title:`${name}: ${seen.total}번, ${seen.people.size}명${grids?` (${grids})`:''}${made?`, 하루 ${made}장 만듦`:''}`,
      onclick:()=>openHistory({menu:'forecast',region:region.id,model_id:model.id,product_id:product,label})},number(seen.total)));
  };
  const body=table.regions.flatMap(region=>[h('tr.region',h('th',{colspan:9},region.name),h('td.sum',{colspan:2})),...[...region.products,...region.extra.map(([id,label])=>[id,SHORT.get(id)||label])].map(([product,label])=>{
    const rows=tally(look=>look.menu==='forecast'&&look.region===region.id&&look.product_id===product&&MODEL.has(look.model_id));
    return h('tr',h('th',{scope:'row'},label),P.MODELS.map(model=>cellOf(model,region,product,label)),h('td.sum',number(rows.length)),h('td.sum.soft',number(R.persons(rows))));})]);
  const maps=look=>look.menu==='forecast'&&look.region in {asia:1,hkor:1},perModel=(model,test=()=>true)=>tally(look=>look.model_id===model.id&&maps(look)&&test(look));
  const made=(model,pick)=>R.monthly(P,state.end,pick,id=>id===model.id);
  const foot=[['본 횟수',model=>h('b',number(perModel(model).length))],
    ['한 달 만드는 장수',model=>made(model)?images(made(model)).replace(/ ?장$/,''):'기상청'],
    ['06/18Z 비율',model=>{const all=perModel(model).length;return all?percent(perModel(model,R.isSub).length/all):'-';}],
    ['가장 멀리 본 예측시간',model=>{const leads=perModel(model).map(look=>look.lead).filter(value=>value!==null);return leads.length?`+${Math.max(...leads)}h`:'-';}],
    ['못 띄운 그림',model=>{const lost=report.missing.filter(look=>look.model_id===model.id).length;return lost?h('button.link.warn',{type:'button',onclick:()=>openHistory({model_id:model.id,outcome:'missing'})},`${lost}번`):'0';}]];
  const models=P.MODELS.map(model=>({model,items:table.unseen.filter(item=>item.model===model.id)})).filter(item=>item.items.length).map(item=>({...item,month:item.items.reduce((sum,entry)=>sum+entry.month,0)})).sort((a,b)=>b.month-a.month);
  const where=id=>P.REGIONS.find(region=>region.id===id).name;
  const unseen=h('section.unseen-list',{id:'unseen',tabindex:'-1'},h('h2','안 본 그림'),h('p.hero',`${table.unseen.length}가지`),
    h('p',`한 달에 ${images(table.unseenMonth)}을 만들어요.`,h('br'),h('span.soft',`전체 ${images(table.made)}의 ${percent(table.unseenMonth/table.made)}예요.`)),
    covered<30?h('p.soft.gap',`${covered===1?'하루':covered+'일'}만 본 결과예요. `,h('button.link',{type:'button',onclick:()=>{setPreset(30);void changeRange();}},'30일로 보기')):null,
    h('div.rows',models.map(({model,items,month})=>h('details.row-details',h('summary',strip(model.id),h('b',model.name),h('small',`${items.length}가지`),h('span.grow'),h('b',images(month))),
      h('ul',items.map(item=>h('li',`${where(item.region)} ${item.label}`,h('span',images(item.month)))))))));
  const others=section('다른 화면','누르면 조회 이력으로',h('div.rows',table.others.length?table.others.map(item=>h('button.row',{type:'button',onclick:()=>openHistory({menu:item.menu,region:item.region})},
    h('span.name',{class:'name'},...otherName(item)),h('b.total',number(item.total)),h('span.soft.people',`${item.people}명`))):nothing('다른 화면은 안 봤어요.')));
  const chosen=R.selections(report.looks),selections=chosen.length?section('지점·격자 등 보조 선택','많이 고른 순서',h('div.rows.selections',chosen.map(item=>h('div.row',h('span.name',h('b',chartName(item)),h('small',placeOrMenu(item))),
    h('span.options',item.options.slice(0,8).map(option=>h('span',option.label,h('b',number(option.views)))),item.options.length>8?h('span.soft',`외 ${item.options.length-8}곳`):null))))):null;
  $('charts').replaceChildren(h('div.charts-grid',h('div.matrix-side',h('div.title-row',h('h2','그림별로 본 횟수',h('small','칸을 누르면 조회 이력으로')),h('span.grow'),
      h('span.key',h('i.unseen'),'만들지만 아무도 안 봄',h('i.scale'),'많이 볼수록 진하게')),
    h('div.matrix-scroll',h('table.matrix',h('thead',h('tr',h('th'),P.MODELS.map(model=>h('th',{scope:'col',style:{'--model':model.color}},h('span.full',model.name),h('span.brief',model.short))),h('th.sum','본 횟수'),h('th.sum','본 사람'))),
      h('tbody',body),h('tfoot',foot.map(([label,value])=>h('tr',h('th',{scope:'row'},label),P.MODELS.map(model=>h('td',value(model))),h('td.sum',{colspan:2})))))),selections),
    h('div.rail',unseen,others)));
  if(state.focusUnseen){state.focusUnseen=false;const target=$('unseen');target.scrollIntoView({block:'start'});target.focus({preventScroll:true});}
}
const otherName=item=>{if(PAGES.has(item.menu))return [menuName(item.menu),h('small',categoryName(item.menu,item.region))];const map=isMap(item)?`${categoryName(item.menu,item.region)}, 다른 모델`:categoryName(item.menu,item.region)||menuName(item.menu);return map===menuName(item.menu)?[map]:[map,h('small',menuName(item.menu))];};

/* ---------- 사람과 시간 ---------- */
// 겹치면 뒤로 밀고, 오른쪽 끝을 넘으면 앞으로 당긴다.
function place(visits,at,step,start,end){
  // 하루에 너무 많으면 막대를 좁혀서라도 그날 칸 안에 둔다.
  const bars=visits.reduce((sum,visit)=>sum+visit.items.length,0);step=Math.max(2,Math.min(step,Math.floor((end-start-8*visits.length)/Math.max(1,bars))));
  const x=[];visits.forEach((visit,i)=>x.push(Math.max(at(visit),i?x[i-1]+visits[i-1].items.length*step+8:0)));
  for(let i=visits.length-1;i>=0;i--)x[i]=Math.max(start,Math.min(x[i],(i===visits.length-1?end:x[i+1]-8)-visits[i].items.length*step));
  return visits.map((visit,i)=>[visit,x[i],step]);
}
const visitTitle=visit=>`${report.people.get(visit.person).name} ${shortDay(visit.day)} ${clock(visit.start)}~${clock(visit.end)}, ${visit.items.length}장`;
function visitButton(visit,x,step,height){
  const width=visit.items.length*step;
  return h('button.visit',{type:'button','aria-pressed':String(visit.key===state.visit),title:visitTitle(visit),'aria-label':visitTitle(visit),style:{left:px(x-4),width:px(Math.max(width+7,14))},onclick:()=>{state.visit=visit.key;drawPeople();drawBrowsers();}},
    visit.items.map(item=>h('i',{style:{width:px(step-1),height:px(item.opening?5:7+Math.min(1,(item.lead||0)/360)*(height-24)),background:item.opening?'#c3cacd':colour(item.model_id)}})));
}
function drawPeople(){
  const view=$('people'),days=R.daysBetween(state.start,state.end),visits=report.visits,order=[...report.people.keys()].map(id=>({id,total:report.looks.filter(look=>look.person===id).length,visits:visits.filter(visit=>visit.person===id)})).sort((a,b)=>b.total-a.total);
  if(!visits.length){view.replaceChildren(h('h2','누가 언제 봤나'),nothing('이 기간에 들어온 사람이 없어요.'),h('section',{id:'browsers'}));return;}
  if(!visits.some(visit=>visit.key===state.visit))state.visit=visits.findLast(visit=>visit.items.some(item=>!item.opening))?.key||visits.at(-1).key;
  const phone=innerWidth<=760,selected=visits.find(visit=>visit.key===state.visit);
  const legend=h('div.legend',P.MODELS.map(model=>h('span',strip(model.id),model.name)),h('span',h('i.strip',{style:{background:'#c3cacd'}}),'저절로 뜬 첫 화면'));
  let grid;
  if(days.length>7)grid=dayGrid(days,order);
  else if(phone&&days.length>1){
    if(!days.includes(state.phoneDay))state.phoneDay=selected.day;
    grid=h('div',h('div.day-tabs',days.map(day=>h('button',{type:'button',class:dayTone(day),'aria-pressed':String(day===state.phoneDay),onclick:()=>{state.phoneDay=day;drawPeople();drawBrowsers();}},weekday(day),h('br'),String(Number(day.slice(8)))))),timeline([state.phoneDay],order,phone));
  }else grid=timeline(days,order,phone);
  const hours=R.busiest(month.looks).hours,most=Math.max(1,...hours),highest=hours.indexOf(most);
  view.replaceChildren(h('div.title-row',h('h2','누가 언제 봤나',h('small',days.length>7?'진할수록 많이 봤어요. 칸을 누르면 그날로 가요.':'막대 하나가 그림 하나예요. 높을수록 먼 예보까지 봤어요.')),h('span.grow'),days.length>7?null:legend),grid,
    h('div.grid.people-bottom',
      section(report.people.get(selected.person).name,`${shortDay(selected.day)} ${clock(selected.start)}~${clock(selected.end)}, 그림 ${selected.items.length}장`,h('div.rows.trail',selected.items.map(item=>h('div.row',{class:'row'+(item.opening?' opening':'')},
        h('span.time',clock(item.first)),h('span.model',strip(item.model_id),h('b',modelName(item.model_id))),h('span.chart',chartName(item),h('small',[placeOrMenu(item),item.detail_label].filter(Boolean).join(' · '))),
        h('span.track',item.lead===null?null:h('i',{style:{width:pct(Math.max(.008,Math.min(1,item.lead/360)))}})),h('b.lead',item.lead===null?(item.runs.size>1?`${item.runs.size}개`:'-'):`+${item.lead}`),h('span.mode',item.opening?'저절로 뜸':MODE_NAMES[item.mode]||'')))),
        h('button.link.more-link',{type:'button',onclick:()=>openHistory({person:selected.person})},'이 사람의 조회 이력 보기')),
      section('하루 중 언제 보나','최근 30일',h('div.hours',hours.map((value,hour)=>h('span',{title:`${hour}시: ${value}번`},hour===highest&&value?h('b',`${value}번`):null,h('i',{style:{height:pct(value/most)}}),hour%6?null:h('small',`${hour}시`)))))),
    h('section',{id:'browsers'}));
}
function timeline(days,order,phone){
  const step=phone?5:days.length===1?7:4,height=phone?58:86,label=phone?0:188,side=phone?0:206,width=$('people').clientWidth-label-side,dayWidth=width/days.length;
  const at=visit=>(days.indexOf(visit.day)+R.hourOf(visit.start)/24)*dayWidth;
  const tick=(day,hour)=>h('i.tick',{class:hour?'tick':'tick day-line',style:{left:px((day+hour/24)*dayWidth)}});
  const ticks=()=>[...days.flatMap((_,day)=>[0,6,12,18].map(hour=>tick(day,hour))),h('i',{class:'tick day-line',style:{left:px(width-1)}})];
  return h('div.timeline',{style:{'--label':px(label),'--side':px(side)}},
    h('div.time-head',days.map(day=>h('div',phone&&days.length===1&&state.start!==state.end?null:h('b',{class:dayTone(day)},`${Number(day.slice(5,7))}/${Number(day.slice(8))}(${weekday(day)})`),[6,12,18].map(hour=>h('small',{style:{left:pct(hour/24)}},phone||days.length===1?`${hour}시`:String(hour).padStart(2,'0')))))),
    order.map(person=>{
      const own=person.visits.filter(visit=>days.includes(visit.day)),known=report.people.get(person.id),fav=R.topCharts(report.looks.filter(look=>look.person===person.id),1)[0];
      return h('div.lane',{style:{height:px(height)}},h('button.lane-name',{type:'button',title:'조회 이력 보기',onclick:()=>openHistory({person:person.id})},h('b',known.name),h('small',phone?(own.length?`${own.length}회 방문`:'안 봄'):[...known.devices].map(deviceName).join(', '))),
        h('div.lane-track',ticks(),days.flatMap((day,index)=>place(own.filter(visit=>visit.day===day),at,step,index*dayWidth+5,(index+1)*dayWidth-5)).map(([visit,x,narrow])=>visitButton(visit,x,narrow,height))),
        phone?null:h('div.lane-side',h('b',`${number(person.total)}번, ${person.visits.length}회 방문`),h('small',fav?`${chartName(fav)} ${placeOrMenu(fav)}`:'저절로 뜬 첫 화면만')));}));
}
function dayGrid(days,order){
  const table=order.map(person=>days.map(day=>report.looks.filter(look=>look.person===person.id&&look.day===day).length)),most=Math.max(1,...table.flat());
  return h('div.day-grid',{style:{'--days':String(days.length)}},h('span'),days.map((day,index)=>h('small',{class:dayTone(day)},index%5===0?`${Number(day.slice(5,7))}/${Number(day.slice(8))}`:'')),h('span'),
    order.map((person,index)=>[h('button.link.person',{type:'button',onclick:()=>openHistory({person:person.id})},report.people.get(person.id).name),
      ...table[index].map((value,at)=>h('button',{type:'button',class:value?'on':'',disabled:value?null:'',title:`${shortDay(days[at])}: ${value}번`,'aria-label':`${report.people.get(person.id).name} ${shortDay(days[at])} ${value}번`,style:value?{'--level':String(.18+.82*value/most)}:null,onclick:()=>{state.days=0;state.start=state.end=days[at];state.visit=null;void changeRange();}})),
      h('b.total',number(person.total))]));
}
// 브라우저 목록: 이름 붙이기, '나' 표시, 접속 IP·도시(최근 접속 기준).
let browserSearch='';
function drawBrowsers(){
  const box=$('browsers');if(!box)return;
  const term=browserSearch.trim().toLowerCase(),own=R.build(state.rows||[],{...range(),aliases:[]}),totals=new Map(R.count(own.looks,look=>look.person));
  const rows=(state.browsers||[]).filter(item=>[item.nickname,item.visitor_key,item.ip_address,item.city,item.country].some(value=>String(value||'').toLowerCase().includes(term)));
  const search=h('input',{type:'search',placeholder:'이름·IP·도시·ID 찾기','aria-label':'브라우저 찾기',value:browserSearch,oninput:event=>{browserSearch=event.target.value;drawBrowsers();const next=$('browsers').querySelector('input[type=search]');next.focus();next.setSelectionRange(browserSearch.length,browserSearch.length);}});
  box.replaceChildren(h('div.title-row',h('h2','브라우저 목록',h('small','이름이 같으면 한 사람으로 세고, ‘나’는 나 빼고 보기에서 빠져요')),h('span.grow'),search),
    h('div.table-scroll',h('table.browser-table',h('thead',h('tr',['이름','나','환경','본 횟수','방문','처음 본 시각','마지막으로 본 시각','최근 접속 IP','도시 (추정)'].map(name=>h('th',name)))),
      h('tbody',rows.length?rows.map(item=>h('tr',h('td.who',nameCell(item)),h('td',{data:{name:'나'}},h('label.check',h('input',{type:'checkbox','aria-label':'내 브라우저',...(item.mine?{checked:''}:{}),onchange:event=>saveAlias(item,{mine:event.target.checked},event.target)}),h('span'))),
        h('td',{data:{name:'환경'}},deviceName(item.device_class)),h('td',{data:{name:'본 횟수'}},number(totals.get(item.visitor_key))),h('td',{data:{name:'방문'}},`${number(item.sessions)}회`),h('td',{data:{name:'처음'}},date(item.first_seen)),h('td',{data:{name:'마지막'}},date(item.last_seen)),
        h('td.ip',{data:{name:'IP'}},item.ip_address||'기록 없음',sameIp(item.visitor_key).length?h('span.secondary','같은 IP: '+briefly(sameIp(item.visitor_key))):null),h('td',{data:{name:'도시'}},locationLabel(item)))):h('tr',h('td.empty',{colspan:9},state.browsers?'찾는 브라우저가 없어요.':'불러오는 중'))))));
}
const briefly=people=>people.slice(0,2).map(person=>person.name).join(', ')+(people.length>2?` 외 ${people.length-2}명`:'');
function nameCell(item){
  const box=h('span.name-cell');
  const rest=()=>box.replaceChildren(h('button.link',{type:'button',title:'이 사람의 조회 이력',onclick:()=>openHistory({person:personOf(item.visitor_key).id})},personOf(item.visitor_key).name),
    h('button.pencil',{type:'button',title:'이름 바꾸기','aria-label':'이름 바꾸기',onclick:edit},CDSAdminIcon('Pencil')),aliasOf(item.visitor_key)?.nickname?'':hint());
  // 이름 없는 브라우저: 같은 IP를 쓴 사람이 한 명이면 바로 묶을 수 있다. 사무실처럼 여럿이면 연필을 눌러 고른다.
  const join=person=>h('button.link.join',{type:'button',title:`같은 IP를 쓴 ${withJosa(person.name,['과','와'])} 한 사람으로 묶기`,onclick:event=>saveAlias(item,{nickname:person.name,...(person.mine?{mine:true}:{})},event.currentTarget)},`${person.name}에 묶기`);
  const hint=()=>{const near=sameIp(item.visitor_key),named=near.filter(person=>person.named);return near.length?h('small.same-ip','같은 IP: ',named.length===1?join(named[0]):briefly(named.length?named:near)):'';};
  const edit=()=>{
    const choices=sameIp(item.visitor_key).filter(person=>person.named).slice(0,6);
    const input=h('input',{value:aliasOf(item.visitor_key)?.nickname||'',maxlength:40,'aria-label':'브라우저 이름',onkeydown:event=>{if(event.key==='Escape')rest();}}),save=h('button',{title:'저장','aria-label':'이름 저장'},CDSAdminIcon('Check'));
    box.replaceChildren(h('form.name-editor',{onsubmit:event=>{event.preventDefault();void saveAlias(item,{nickname:input.value},save);}},input,save,h('button',{type:'button',title:'취소','aria-label':'이름 바꾸기 취소',onclick:rest},CDSAdminIcon('X'))),choices.length?h('small.same-ip','같은 IP: ',choices.map(join)):'');input.focus();
  };
  box.redraw=rest;rest();return box;
}
async function saveAlias(item,change,control){
  control.disabled=true;
  const only=state.person&&state.person===personOf(item.visitor_key).id;
  const ok=await guarded(async()=>{
    const response=await fetch('/admin/api/alias',{method:'PUT',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify({visitor_key:item.visitor_key,...change})});
    if(!response.ok)throw new Error('저장하지 못했어요. 다시 눌러 주세요.');
    const saved=await response.json(),listed=state.browsers?.find(browser=>browser.visitor_key===saved.visitor_key);if(listed)Object.assign(listed,{nickname:saved.nickname,mine:saved.mine});
    state.aliases=[...state.aliases.filter(alias=>alias.visitor_key!==saved.visitor_key),saved];
    if(change.mine&&!change.nickname){state.excludeMine=true;store.set('excludeMine','1');}
  });
  if(!ok){control.disabled=false;if('mine' in change)control.checked=!change.mine;return;}
  rebuild();$('excludeMine').checked=excluding();
  if(state.tab==='people'){drawPeople();drawBrowsers();return;}
  // 조회 이력에서 붙인 이름은 다시 읽지 않고 같은 브라우저의 줄에 모두 적는다.
  if(only){state.person=personOf(item.visitor_key).id;drawFilters();void guarded(()=>loadHistory());return;}
  document.querySelectorAll('#historyRows .name-cell').forEach(box=>box.redraw());
}
async function markMine(){
  await show('people');$('browsers').scrollIntoView({block:'start'});
  const title=$('browsers').querySelector('h2 small');if(title)title.textContent='내 PC와 휴대폰의 ‘나’를 켜면 나 빼고 보기가 돼요. 마지막으로 본 시각과 IP로 찾아보세요.';
}

/* ---------- 연결 ---------- */
document.querySelectorAll('[data-tab]').forEach(button=>{button.onclick=()=>{if(button.dataset.tab==='history'&&state.tab!=='history')state.person=null;void show(button.dataset.tab);};});
document.querySelectorAll('[data-days]').forEach(button=>{button.onclick=()=>{setPreset(Number(button.dataset.days));void changeRange();};});
for(const id of ['start','end'])$(id).onchange=event=>{
  const value=event.target.value;if(!value||value<$(id).min||value>today()){event.target.value=state[id];return;}
  state[id]=value;if(state.start>state.end)state[id==='start'?'end':'start']=value;
  state.days=0;state.visit=null;void changeRange();
};
$('excludeMine').onchange=event=>{
  if(!mineKnown()){event.target.checked=false;void markMine();return;}
  state.excludeMine=event.target.checked;store.set('excludeMine',state.excludeMine?'1':'0');void changeRange();
};
$('reload').onclick=()=>void refresh();
filters.onsubmit=event=>event.preventDefault();
filters.onchange=event=>{
  if(event.target.name==='menu'||event.target.name==='category'){
    if(event.target.name==='category'&&event.target.value)filters.elements.menu.value=event.target.value.split(':')[0];
    drawFilters();
  }
  void guarded(()=>loadHistory());
};
filters.onreset=()=>setTimeout(()=>{drawFilters();void guarded(()=>loadHistory());});
$('more').onclick=()=>void guarded(()=>loadHistory(true));
$('clearUser').onclick=()=>{state.person=null;drawFilters();void guarded(()=>loadHistory());};
$('showNetwork').checked=store.get('network')!=='0';
$('showNetwork').onchange=event=>{store.set('network',event.target.checked?'1':'0');$('historyTable').classList.toggle('with-net',event.target.checked);};
$('auto').checked=store.get('auto')==='1';$('auto').onchange=event=>store.set('auto',event.target.checked?'1':'0');
// 자동 갱신은 오늘 하루만 다시 읽는다. 이름을 고치거나 목록 팝업을 연 동안에는 기다린다.
setInterval(()=>{if($('auto').checked&&live()&&document.visibilityState==='visible'&&!document.querySelector('.name-editor')&&!leadPopup.el&&document.activeElement?.type!=='search')void refresh(true);},300000);
window.addEventListener('popstate',()=>void show(location.hash.slice(1),false));
let resizing=0,lastWidth=innerWidth;
window.addEventListener('resize',()=>{if(innerWidth===lastWidth)return;lastWidth=innerWidth;clearTimeout(resizing);resizing=setTimeout(()=>{if(state.tab==='people'&&state.rows){drawPeople();drawBrowsers();}},150);});
(async()=>{
  setPreset(7);state.tab=TABS.includes(location.hash.slice(1))?location.hash.slice(1):'summary';
  for(const id of ['start','end']){$(id).max=today();$(id).min=R.addDays(today(),-29);}
  await guarded(async()=>{
    const owner=await api('whoami');labels={menus:owner.menus||{},categories:owner.categories||{}};state.retention=owner.retention_days||30;$('logout').title=owner.email;
    for(const id of ['start','end'])$(id).min=R.addDays(today(),-(state.retention-1));
    return refresh();
  });
  if(!state.rows)$('status').textContent='읽지 못함';
})();
