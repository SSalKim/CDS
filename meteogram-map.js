/* 주간예보가이던스의 작은 지도(12-22 사용자): 지점 칸 옆 아이콘을 누르면 열린다. 지점을 누르면 그 지점, 빈 곳을 누르면 그 위경도를 고른다.
   지도 자료(meteogram-map.json)는 처음 열 때 한 번만 읽는다. 외부 지도 서비스는 쓰지 않는다.
   좌표는 등장방형(가로는 범위 가운데 위도의 cos를 곱함)이고 자료의 1단위는 위도 0.001도다. */
(function(global){
'use strict';

const DATA_URL='meteogram-map.json';
const SVG_NS='http://www.w3.org/2000/svg';
// 이 거리(px) 안에서는 가장 가까운 지점을 고른 것으로 본다. 손가락은 더 넓게.
const REACH={mouse:9,touch:15};
const ON_DOT=4;   // px, 점 위로 보는 거리

function projection(box,width){
const shrink=Math.cos((box.south+box.north)/2*Math.PI/180);
const scale=width/((box.east-box.west)*shrink);
return {width,height:(box.north-box.south)*scale,scale,
x:lon=>(lon-box.west)*shrink*scale,
y:lat=>(box.north-lat)*scale,
lon:x=>box.west+x/(shrink*scale),
lat:y=>box.north-y/scale};
}

function nearest(places,view,x,y,reach){
let best=null,distance=reach;
places.forEach(place=>{
const d=Math.hypot(view.x(place.lon)-x,view.y(place.lat)-y);
if(d<=distance && (!place.aws || d<=reach*AWS.reach)){best=place;distance=d;}
});
return best;
}

/* 그 자리에 적힌 이름의 지점(12-31 사용자: 점이 아니라 글자를 눌러도 고르게). names: [{item, box}], 겹치면 나중에 그린 것. */
function named(names,x,y){
const found=names.filter(({box})=>x>=box.x && x<=box.x+box.width && y>=box.y && y<=box.y+box.height).pop();
return found?found.item:null;
}

/* 0.01도(약 1 km)로 맞춘 위치. 범위 밖으로는 나가지 않는다. */
function positionAt(box,view,x,y){
const fit=(value,low,high)=>Math.min(high,Math.max(low,Math.round(value*100)/100));
return {lat:fit(view.lat(y),box.south,box.north),lon:fit(view.lon(x),box.west,box.east)};
}

const ZOOM_MAX=12;
// 이 배율부터 보이는 지점의 이름을 모두 적는다.
const NAMES_FROM=3;
/* 방재(AWS) 지점(12-31 사용자)은 600곳이 넘어, 전체 지도에서는 빈 곳을 누를 자리가 없다. 확대하면 작은 점으로 나오고, 더 확대하면 이름을 적는다. */
const AWS={from:2,namesFrom:7,reach:.7};
const shownAt=(places,k)=>k>=AWS.from?places:places.filter(place=>!place.aws);

/* 확대한 지도(12-30 사용자). base는 전체 지도, k는 배율, (ox,oy)는 화면 왼쪽 위가 확대한 지도에서 놓인 자리(px). */
function zoomed(base,k,ox,oy){
const size=Math.min(ZOOM_MAX,Math.max(1,k));
const fit=(value,length)=>Math.min(length*(size-1),Math.max(0,value));
const x0=fit(ox,base.width),y0=fit(oy,base.height);
return {width:base.width,height:base.height,scale:base.scale*size,k:size,ox:x0,oy:y0,
x:lon=>base.x(lon)*size-x0,
y:lat=>base.y(lat)*size-y0,
lon:x=>base.lon((x+x0)/size),
lat:y=>base.lat((y+y0)/size)};
}

/* 화면의 (x,y)에 있던 곳을 그 자리에 둔 채 factor배 */
function zoomAt(base,view,factor,x,y){
const k=Math.min(ZOOM_MAX,Math.max(1,view.k*factor)),ratio=k/view.k;
return zoomed(base,k,(view.ox+x)*ratio-x,(view.oy+y)*ratio-y);
}

/* 시도 이름과 적을 자리(12-31 사용자). 인천·부산·울산은 지점의 점과 겹치지 않게 앞바다에 적는다.
   전남과 광주는 2026년에 합친 전남광주통합특별시다(경계 자료도 같다). */
const REGIONS=[['서울',37.68,127.02],['인천',37.45,126.42],['경기',37.27,127.38],['강원',37.72,128.4],['충북',36.83,127.83],['세종',36.6,127.24],['대전',36.32,127.42],['충남',36.45,126.72],
['전북',35.72,127.13],['전남광주',34.98,126.98],['경북',36.38,128.78],['대구',35.8,128.42],['울산',35.5,129.62],['경남',35.38,128.15],['부산',34.97,129.2],['제주',33.38,126.56]];

const api={projection,nearest,shownAt,REGIONS,positionAt,zoomed,zoomAt,ZOOM_MAX,REACH,named};
if(typeof module!=='undefined' && module.exports){module.exports=api;return;}

function node(tag,attrs,children){
const item=tag==='svg'||tag==='g'||tag==='path'||tag==='circle'||tag==='text'?document.createElementNS(SVG_NS,tag):document.createElement(tag);
Object.entries(attrs||{}).forEach(([key,value])=>{if(key==='text') item.textContent=value; else item.setAttribute(key,value);});
(children||[]).forEach(child=>item.appendChild(child));
return item;
}

let shapes=null;
function loadShapes(){
if(!shapes) shapes=fetch(DATA_URL).then(response=>{
if(!response.ok) throw new Error(`HTTP ${response.status}`);
return response.json();
}).catch(error=>{shapes=null;throw error;});
return shapes;
}

/* options: box(), stations(), current() → {type:'station',id} 또는 {type:'point',lat,lon}, onStation(id), onPoint(lat,lon).
   돌려주는 button을 지점 칸에 넣고, 위치가 바뀌면 refresh()를 부른다. */
function create(options){
const icon=node('svg',{viewBox:'0 0 20 20',width:20,height:20,'aria-hidden':'true'},[
node('path',{d:'M2.8 5.2 7.6 3.3 12.4 5.2 17.2 3.3V14.8L12.4 16.7 7.6 14.8 2.8 16.7Z'}),node('path',{d:'M7.6 3.3V14.8M12.4 5.2V16.7'})]);
const button=node('button',{type:'button',class:'mg-map-button','aria-label':'지도에서 고르기','aria-haspopup':'dialog','aria-expanded':'false',title:'지도에서 고르기'},[icon]);
const stage=node('div',{class:'mg-map-stage'});
const zoomIn=node('button',{type:'button','aria-label':'지도 확대',title:'확대',text:'+'});
const zoomOut=node('button',{type:'button','aria-label':'지도 축소',title:'축소',text:'−'});
const zoomBox=node('div',{class:'mg-map-zoom'},[zoomIn,zoomOut]);
const where=node('span',{class:'mg-map-where'});
const close=node('button',{type:'button',class:'mg-map-close',text:'닫기'});
const panel=node('div',{class:'mg-map',role:'dialog','aria-label':'지도에서 지점 고르기',hidden:''},[stage,node('div',{class:'mg-map-foot'},[where,close])]);
let view=null,marks=null,data=null,base=null,place=null;
let written=[],marked=[];   // 지도에 적힌 이름과 그 자리
const phone=()=>global.matchMedia('(max-width:760px)').matches;
const stationById=id=>options.stations().find(place=>place.id===id);
const nameOf=place=>`${String(place.stn).padStart(3,'0')} ${place.name}`;
const coordinates=(lat,lon,digits)=>`${lat.toFixed(digits)}N ${lon.toFixed(digits)}E`;

function describe(target){
const now=target||options.current();
if(!now) return '지점이나 빈 곳을 누르세요';
const place=now.type==='station'?stationById(now.id):now.name?now:null;
return place?`${place.airport?'항공':place.aws?'방재':'지상'} ${nameOf(place)}`+(place.address?` · ${place.address}`:''):coordinates(now.lat,now.lon,2);
}

function label(place,className){
const x=view.x(place.lon),y=view.y(place.lat),right=x<view.width-64;
return node('text',{class:className,x:(right?x+8:x-8).toFixed(1),y:(y+4).toFixed(1),'text-anchor':right?'start':'end',text:place.name});
}

/* 지금 위치와 마우스 아래 지점. 이름은 이 둘만 적는다. */
function mark(hover){
if(!marks) return;
const now=options.current(),items=[],labels=[];
const write=(item,className)=>{const text=label(item,className);items.push(text);labels.push({item,text});};
const place=now&&now.type==='station'?stationById(now.id):null;
const spot=place||(now&&now.type==='point'?now:null);
if(spot){
const at={cx:view.x(spot.lon).toFixed(1),cy:view.y(spot.lat).toFixed(1)};
items.push(node('circle',{class:'mg-map-ring',r:7.5,...at}),node('circle',{class:'mg-map-now',r:3.6,...at}));
if(place && !(hover && hover!==place)) write(place,'mg-map-name now');
}
if(hover && hover!==place){
items.push(node('circle',{class:'mg-map-hover',r:4.4,cx:view.x(hover.lon).toFixed(1),cy:view.y(hover.lat).toFixed(1)}));
write(hover,'mg-map-name');
}
marks.replaceChildren(...items);
marked=labels.map(({item,text})=>({item,box:text.getBBox()}));
}

function draw(){
const box=options.box(),small=phone();
// 휴대폰은 화면 폭에 맞추고, PC는 창 높이에 맞춰 400px까지.
const top=small?0:button.getBoundingClientRect().bottom+10;
const room=small?{width:global.innerWidth-24,height:global.innerHeight-76}:{width:400,height:global.innerHeight-top-64};
const ratio=projection(box,1).height;
base=projection(box,Math.round(Math.max(240,Math.min(room.width,room.height/ratio))));
view=zoomed(base,1,0,0);
// 표시는 마우스가 움직일 때마다 새로 그린다. 눌린 대상이 되면 손이 조금만 흔들려도 클릭이 사라지므로 마우스를 받지 않는다.
marks=node('g',{'pointer-events':'none'});
const land=node('g',{},[node('path',{class:'mg-map-far',d:data.neighbors}),node('path',{class:'mg-map-land',d:data.land}),node('path',{class:'mg-map-district',d:data.districts}),node('path',{class:'mg-map-border',d:data.borders})]);
const regions=node('g',{'pointer-events':'none'}),dots=node('g'),names=node('g',{'pointer-events':'none'});
const svg=node('svg',{class:'mg-map-svg',width:view.width,height:Math.round(view.height)},[
land,regions,dots,names,marks]);
let boxes=()=>[];
// 배율이나 위치가 바뀌면 지도와 지점만 옮긴다. 점과 글자의 크기, 선의 굵기는 그대로다.
place=next=>{
view=next;
land.setAttribute('transform',`translate(${(-view.ox).toFixed(2)} ${(-view.oy).toFixed(2)}) scale(${(view.scale/data.units_per_degree).toFixed(6)})`);
const shown=shownAt(options.stations(),view.k).filter(item=>{const x=view.x(item.lon),y=view.y(item.lat);return x>=-4 && y>=-4 && x<=view.width+4 && y<=view.height+4;});
regions.replaceChildren(...REGIONS.map(([name,lat,lon])=>node('text',{class:'mg-map-region','text-anchor':'middle',x:view.x(lon).toFixed(1),y:(view.y(lat)+4).toFixed(1),text:name})));
dots.replaceChildren(...shown.map(item=>node('circle',{class:item.aws?'mg-map-dot aws':'mg-map-dot',r:item.aws?1.9:2.6,cx:view.x(item.lon).toFixed(1),cy:view.y(item.lat).toFixed(1)})));
const texts=shown.filter(item=>view.k>=(item.aws?AWS.namesFrom:NAMES_FROM)).map(item=>({item,text:label(item,item.aws?'mg-map-name all aws':'mg-map-name all')}));
names.replaceChildren(...texts.map(({text})=>text));
written=null;
boxes=()=>written||(written=texts.map(({item,text})=>({item,box:text.getBBox()})));
zoomIn.disabled=view.k>=ZOOM_MAX;
zoomOut.disabled=view.k<=1;
svg.classList.toggle('zoomed',view.k>1);
mark(null);
};
const at=event=>{
const rect=svg.getBoundingClientRect(),x=event.clientX-rect.left,y=event.clientY-rect.top;
const places=shownAt(options.stations(),view.k);
// 점 바로 위가 아니면 글자가 먼저다. 글자 옆에 다른 지점의 점이 있어도 읽은 이름의 지점을 고른다.
const place=nearest(places,view,x,y,ON_DOT)||named([...boxes(),...marked],x,y)||nearest(places,view,x,y,event.pointerType==='touch'?REACH.touch:REACH.mouse);
return place||{type:'point',...positionAt(box,view,x,y)};
};
// 끌어 옮기기와 두 손가락 확대. 조금이라도 끌었으면 손을 뗄 때 지점을 고르지 않는다.
const fingers=new Map();
let dragged=false;
const local=event=>{const rect=svg.getBoundingClientRect();return {x:event.clientX-rect.left,y:event.clientY-rect.top};};
svg.addEventListener('wheel',event=>{
event.preventDefault();
const {x,y}=local(event);
place(zoomAt(base,view,Math.exp(-event.deltaY*(event.deltaMode===1?.05:.002)),x,y));
},{passive:false});
svg.addEventListener('pointerdown',event=>{
if(!fingers.size) dragged=false;
fingers.set(event.pointerId,{...local(event),from:local(event)});
});
const drag=event=>{
const last=fingers.get(event.pointerId);
if(!last) return false;
const now=local(event),others=[...fingers.entries()].filter(([id])=>id!==event.pointerId);
if(!dragged && !others.length && Math.hypot(now.x-last.from.x,now.y-last.from.y)<(event.pointerType==='touch'?8:4)) return false;
if(!dragged){dragged=true;svg.setPointerCapture(event.pointerId);}
if(others.length){
const other=others[0][1],span=point=>Math.max(1,Math.hypot(point.x-other.x,point.y-other.y));
place(zoomAt(base,view,span(now)/span(last),(now.x+other.x)/2,(now.y+other.y)/2));
}
place(zoomed(base,view.k,view.ox-(now.x-last.x)/(others.length?2:1),view.oy-(now.y-last.y)/(others.length?2:1)));
fingers.set(event.pointerId,{...now,from:last.from});
return true;
};
['pointerup','pointercancel'].forEach(type=>svg.addEventListener(type,event=>fingers.delete(event.pointerId)));
svg.addEventListener('pointermove',event=>{
if(drag(event) || dragged && fingers.size || event.pointerType==='touch') return;
const target=at(event);
svg.classList.toggle('on-station',!target.type);
mark(target.type?null:target);
where.textContent=describe(target);
});
svg.addEventListener('pointerleave',event=>{
if(!svg.hasPointerCapture(event.pointerId)) fingers.delete(event.pointerId);
mark(null);where.textContent=describe();});
svg.addEventListener('click',event=>{
if(dragged){dragged=false;return;}
const target=at(event);
if(target.type) options.onPoint(target.lat,target.lon); else options.onStation(target.id);
// 휴대폰에서는 지도가 화면을 덮으므로 고르면 닫는다. PC에서는 이어서 고를 수 있게 둔다.
if(phone()) hide();
});
stage.replaceChildren(svg,zoomBox);
place(view);
if(!small){
const left=button.getBoundingClientRect().left-20;
panel.style.top=`${Math.round(top)}px`;
panel.style.left=`${Math.round(Math.max(12,Math.min(left,global.innerWidth-view.width-26)))}px`;
}
else panel.style.top=panel.style.left='';
mark(null);
where.textContent=describe();
}

const outside=event=>{if(!panel.contains(event.target) && !button.contains(event.target)) hide();};
const escape=event=>{if(event.key==='Escape'){hide();button.focus();}};
const resize=()=>{if(data && !panel.hidden) draw();};

function show(){
panel.hidden=false;
button.setAttribute('aria-expanded','true');
document.addEventListener('pointerdown',outside);
document.addEventListener('keydown',escape);
global.addEventListener('resize',resize);
if(data){draw();return;}
where.textContent='지도를 읽는 중…';
loadShapes().then(result=>{data=result;if(!panel.hidden) draw();})
.catch(error=>{where.textContent=`지도를 읽지 못했습니다(${error.message})`;});
}

function hide(){
panel.hidden=true;
button.setAttribute('aria-expanded','false');
document.removeEventListener('pointerdown',outside);
document.removeEventListener('keydown',escape);
global.removeEventListener('resize',resize);
}

// 단추로 확대할 때는 지금 고른 곳을 제자리에 둔다. 그곳이 보이지 않으면 가운데를 둔다.
const zoomBy=factor=>{
if(!place) return;
const now=options.current(),spot=now&&(now.type==='station'?stationById(now.id):now);
const x=spot?view.x(spot.lon):-1,y=spot?view.y(spot.lat):-1;
const inside=x>=0 && y>=0 && x<=view.width && y<=view.height;
place(zoomAt(base,view,factor,inside?x:view.width/2,inside?y:view.height/2));
};
zoomIn.addEventListener('click',()=>zoomBy(1.6));
zoomOut.addEventListener('click',()=>zoomBy(1/1.6));
button.addEventListener('click',()=>{if(panel.hidden) show(); else hide();});
close.addEventListener('click',()=>{hide();button.focus();});
return {button,panel,refresh(){if(!panel.hidden && view){mark(null);where.textContent=describe();}}};
}

global.MeteogramMap={...api,create};
})(typeof window!=='undefined'?window:globalThis);
