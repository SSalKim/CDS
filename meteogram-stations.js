/* 주간예보가이던스의 지점 목록(12-31 사용자: 지상(SFC)과 방재(AWS) 모두). 지점 칸을 누르면 열린다.
   약 730곳이라 이름·번호·주소로 찾게 하고, 이름이 같은 곳(중구 등)은 주소로 구분한다. */
(function(global){
'use strict';

const numberOf=station=>String(station.stn).padStart(3,'0');

/* 항공 지점(12-31 사용자). 기상청 목록의 '김포(공)'을 '김포공항'으로 적고, 방재와 따로 모은다. 분류 이름은 '항공'이다. */
const AIRPORTS=new Set([92,110,113,128,139,142,151,153,158,161,163,167,182]);
const asAirport=station=>AIRPORTS.has(Number(station.stn))?{...station,airport:true,name:station.name.replace(/\(공\)$/,'공항')}:station;

/* 이 페이지에서만 바꿔 적는 이름(12-31 사용자). 지점 파일은 검증 페이지도 쓰므로 그대로 둔다. 나로도는 방재 790에 따로 있다. */
const RENAMED={262:'고흥'};

/* 지점 파일의 지상 지점과 관측 지점 목록을 하나로. 지방청 순서는 지점 파일대로, 청 안에서는 대표 지점, 지상, 방재 순서이고 번호순.
   방재 지점(aws)은 지점 파일이 없어 모델 값을 격자에서 읽는다. */
function mergeStations(surface,every){
const known=new Map(surface.map(station=>[Number(station.stn),station]));
const address=new Map(every.map(station=>[Number(station.stn),station.address]));
const all=[...surface.map(station=>({...station,name:RENAMED[station.stn]||station.name,address:address.get(Number(station.stn))||''})),
...every.filter(station=>!known.has(Number(station.stn))).map(station=>asAirport({...station,aws:true}))];
const order=[...new Set(all.map(station=>station.group))];
const rank=station=>station.id===station.group?0:station.aws?2:1;
return all.sort((a,b)=>order.indexOf(a.group)-order.indexOf(b.group) || rank(a)-rank(b) || a.stn-b.stn);
}

/* 지상 지점 자료(SFC)에 없는 지점은 항공이 아니면 모두 방재 지점이다(12-31 사용자). */
const KINDS=['지상','방재','항공','고층'];
const kindOf=station=>station.airport?'항공':station.aws?'방재':'지상';
/* 고층관측을 하는 지점(aloft)은 「고층」 탭에도 함께 나온다. 지점의 분류는 지상이나 방재 그대로다(12-31 사용자). */
const inKind=(station,kind)=>kind==='고층'?Boolean(station.aloft):kindOf(station)===kind;
// 몇 곳뿐이라 지방청으로 나누지 않고 번호순으로 적는다.
const SHORT=['항공','고층'];

/* 목록에 적는 해발고도(12-31 사용자). 정수 m로, 자세한 값은 고른 뒤 해발고도 칸에 나온다. */
const heightOf=station=>Number.isFinite(station.elevation_m)?`${Math.round(station.elevation_m)}m`:'';

/* 띄어쓴 낱말이 모두 이름, 번호, 주소 가운데 어딘가에 있는 지점. 번호나 이름이 그 글자로 시작하는 곳이 먼저 온다. */
function search(stations,query){
const words=query.trim().split(/\s+/).filter(Boolean);
if(!words.length) return stations;
const score=station=>{
const number=String(station.stn);
if(!words.every(word=>station.name.includes(word) || number.startsWith(word) || numberOf(station).startsWith(word) || (station.address||'').includes(word))) return 0;
return words.some(word=>station.name===word || number===word)?3:words.some(word=>station.name.startsWith(word) || number.startsWith(word))?2:1;
};
return stations.map((station,k)=>({station,k,score:score(station)})).filter(item=>item.score).sort((a,b)=>b.score-a.score || a.k-b.k).map(item=>item.station);
}

const api={mergeStations,search,kindOf,inKind,heightOf};
if(typeof module!=='undefined' && module.exports){module.exports=api;return;}

function node(tag,attrs,children){
const item=document.createElement(tag);
Object.entries(attrs||{}).forEach(([key,value])=>{if(key==='text') item.textContent=value; else item.setAttribute(key,value);});
(children||[]).forEach(child=>item.appendChild(child));
return item;
}

/* options: stations(), current() → {type,id}, office(group) → 지방청 이름, onStation(id).
   돌려주는 button을 지점 칸에 넣고, 위치나 목록이 바뀌면 refresh()를 부른다. */
function create(options){
const value=node('span',{class:'mg-pick-value'});
const button=node('button',{type:'button',class:'mg-pick mg-station-button','aria-haspopup':'dialog','aria-expanded':'false','aria-label':'지점 고르기'},[value]);
const input=node('input',{type:'search',class:'mg-station-search',placeholder:'이름, 번호, 주소로 찾기','aria-label':'지점 찾기',autocomplete:'off',spellcheck:'false'});
const tabs=KINDS.map(name=>node('button',{type:'button',class:'mg-station-tab',role:'tab','data-kind':name}));
const offices=node('div',{class:'mg-station-offices',role:'group','aria-label':'지방청'});
const list=node('div',{class:'mg-station-list',role:'listbox','aria-label':'지점'});
const close=node('button',{type:'button',class:'mg-map-close mg-station-close',text:'닫기'});
const kinds=node('div',{class:'mg-station-kinds'},[node('div',{class:'mg-station-tabs',role:'tablist','aria-label':'지점 종류'},tabs)]);
const panel=node('div',{class:'mg-map mg-stations',role:'dialog','aria-label':'지점 고르기',hidden:''},[node('div',{class:'mg-station-top'},[input,close]),kinds,offices,list]);
const phone=()=>global.matchMedia('(max-width:760px)').matches;
let active=null,kind='지상',office='';   // office: 고른 지방청의 대표 지점, 빈 글자는 전체

function point(row,scroll){
if(active) active.classList.remove('active');
active=row||null;
if(!active) return;
active.classList.add('active');
if(scroll) active.scrollIntoView({block:scroll});
}

/* 지방청·지청 고르기(12-31 사용자: 목록이 길어 찾기 어려움). */
function fillOffices(found){
offices.hidden=SHORT.includes(kind);
const some=new Set(found.map(station=>station.group));
if(offices.hidden || !some.has(office)) office='';
offices.replaceChildren(...['',...new Set(options.stations().map(station=>station.group))].map(group=>{
const item=node('button',{type:'button','data-office':group,'aria-pressed':String(group===office),text:group?options.office(group):'전체'});
item.disabled=Boolean(group) && !some.has(group);
return item;
}));
return office?found.filter(station=>station.group===office):found;
}

function fill(){
const query=input.value,all=search(options.stations(),query),now=options.current();
const counts=Object.fromEntries(KINDS.map(name=>[name,all.filter(station=>inKind(station,name)).length]));
// 찾은 지점이 다른 쪽에만 있으면 그쪽을 연다.
if(!counts[kind] && all.length) kind=kindOf(all[0]);
tabs.forEach(tab=>{
const name=tab.dataset.kind;
tab.replaceChildren(document.createTextNode(name),node('i',{text:counts[name]}));
tab.setAttribute('aria-selected',String(name===kind));
});
const found=fillOffices(all.filter(station=>inKind(station,kind)));
const plain=Boolean(query.trim()) || Boolean(office) || SHORT.includes(kind);
if(SHORT.includes(kind) && !query.trim()) found.sort((a,b)=>a.stn-b.stn);
const rows=[];
let group=null,chosen=null;
found.forEach(station=>{
if(!plain && station.group!==group){
group=station.group;
rows.push(node('div',{class:'mg-station-office',text:options.office(group)}));
}
const mine=Boolean(now) && now.type==='station' && now.id===station.id;
const row=node('div',{class:'mg-station-row',role:'option','data-id':station.id,'aria-selected':String(mine)},[
node('b',{text:numberOf(station)}),node('span',{text:station.name}),node('em',{text:heightOf(station)}),
node('i',{text:station.address||'',title:station.address||''})]);
if(mine) chosen=row;
rows.push(row);
});
list.replaceChildren(...(rows.length?rows:[node('div',{class:'mg-station-none',text:'찾는 지점이 없습니다'})]));
list.scrollTop=0;
active=null;
if(query.trim()) point(list.querySelector('.mg-station-row')); else point(chosen,'center');
}

function choose(row){
if(!row) return;
hide();
button.focus();
options.onStation(row.dataset.id);
}

function place(){
if(phone()){panel.style.top=panel.style.left='';return;}
const at=button.getBoundingClientRect();
panel.style.top=`${Math.round(at.bottom+10)}px`;
panel.style.left=`${Math.round(Math.max(12,Math.min(at.left-14,global.innerWidth-panel.offsetWidth-12)))}px`;
}

const outside=event=>{if(!panel.contains(event.target) && !button.contains(event.target)) hide();};

function show(){
panel.hidden=false;
button.setAttribute('aria-expanded','true');
input.value='';
const now=options.current(),station=now && now.type==='station'?options.stations().find(item=>item.id===now.id):null;
if(station){if(!inKind(station,kind)) kind=kindOf(station);office=station.group;}   // 지금 지점의 지방청부터 보여 준다
place();
fill();
// 휴대폰에서는 자판이 목록을 가리므로 누를 때만 연다.
if(!phone()) input.focus();
document.addEventListener('pointerdown',outside);
global.addEventListener('resize',place);
}

function hide(){
panel.hidden=true;
button.setAttribute('aria-expanded','false');
document.removeEventListener('pointerdown',outside);
global.removeEventListener('resize',place);
}

// 찾을 때는 모든 지방청에서 찾는다. 찾은 뒤 지방청을 고르면 그 안으로 좁힌다.
input.addEventListener('input',()=>{office='';fill();});
offices.addEventListener('click',event=>{
const item=event.target.closest('button');
if(!item) return;
office=item.dataset.office;
fill();
if(phone()) return;
input.focus();
});
tabs.forEach(tab=>tab.addEventListener('click',()=>{kind=tab.dataset.kind;fill();if(!phone()) input.focus();}));
panel.addEventListener('keydown',event=>{
if(event.key==='Escape'){hide();button.focus();}
else if(event.target===close || tabs.includes(event.target) || offices.contains(event.target) || kinds.contains(event.target)) return;
else if(event.key==='Enter'){event.preventDefault();choose(active);}
else if(event.key==='ArrowDown' || event.key==='ArrowUp'){
event.preventDefault();
const rows=[...list.querySelectorAll('.mg-station-row')],k=rows.indexOf(active);
point(rows[Math.min(rows.length-1,Math.max(0,k+(event.key==='ArrowDown'?1:-1)))],'nearest');
}
});
close.addEventListener('click',()=>{hide();button.focus();});
list.addEventListener('click',event=>choose(event.target.closest('.mg-station-row')));
button.addEventListener('click',()=>{if(panel.hidden) show(); else hide();});

return {button,panel,hide,addTool(tool){kinds.append(tool);},refresh(){
const now=options.current(),station=now && now.type==='station'?options.stations().find(item=>item.id===now.id):null;
value.textContent=station?`${numberOf(station)} ${station.name}`:now && now.type==='point'?'사용자 지점':options.stations().length?'지점 선택':'지점 목록 없음';
if(!panel.hidden) fill();
}};
}

global.MeteogramStations={...api,create};
})(typeof window!=='undefined'?window:globalThis);
