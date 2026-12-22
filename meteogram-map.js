/* 주간예보가이던스의 작은 지도(12-22 사용자): 지점 칸 옆 아이콘을 누르면 열린다. 지점을 누르면 그 지점, 빈 곳을 누르면 그 위경도를 고른다.
   지도 자료(meteogram-map.json)는 처음 열 때 한 번만 읽는다. 외부 지도 서비스는 쓰지 않는다.
   좌표는 등장방형(가로는 범위 가운데 위도의 cos를 곱함)이고 자료의 1단위는 위도 0.001도다. */
(function(global){
'use strict';

const DATA_URL='meteogram-map.json';
const SVG_NS='http://www.w3.org/2000/svg';
// 이 거리(px) 안에서는 가장 가까운 지점을 고른 것으로 본다. 손가락은 더 넓게.
const REACH={mouse:9,touch:15};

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
if(d<=distance){best=place;distance=d;}
});
return best;
}

/* 0.01도(약 1 km)로 맞춘 위치. 범위 밖으로는 나가지 않는다. */
function positionAt(box,view,x,y){
const fit=(value,low,high)=>Math.min(high,Math.max(low,Math.round(value*100)/100));
return {lat:fit(view.lat(y),box.south,box.north),lon:fit(view.lon(x),box.west,box.east)};
}

const api={projection,nearest,positionAt,REACH};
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
const where=node('span',{class:'mg-map-where'});
const close=node('button',{type:'button',class:'mg-map-close',text:'닫기'});
const panel=node('div',{class:'mg-map',role:'dialog','aria-label':'지도에서 지점 고르기',hidden:''},[stage,node('div',{class:'mg-map-foot'},[where,close])]);
let view=null,marks=null,data=null;
const phone=()=>global.matchMedia('(max-width:760px)').matches;
const stationById=id=>options.stations().find(place=>place.id===id);
const nameOf=place=>`${String(place.stn).padStart(3,'0')} ${place.name}`;
const coordinates=(lat,lon,digits)=>`${lat.toFixed(digits)}N ${lon.toFixed(digits)}E`;

function describe(target){
const now=target||options.current();
if(!now) return '지점이나 빈 곳을 누르세요';
const place=now.type==='station'?stationById(now.id):now.name?now:null;
return place?nameOf(place):coordinates(now.lat,now.lon,2);
}

function label(place,className){
const x=view.x(place.lon),y=view.y(place.lat),right=x<view.width-64;
return node('text',{class:className,x:(right?x+8:x-8).toFixed(1),y:(y+4).toFixed(1),'text-anchor':right?'start':'end',text:place.name});
}

/* 지금 위치와 마우스 아래 지점. 이름은 이 둘만 적는다. */
function mark(hover){
if(!marks) return;
const now=options.current(),items=[];
const place=now&&now.type==='station'?stationById(now.id):null;
const spot=place||(now&&now.type==='point'?now:null);
if(spot){
const at={cx:view.x(spot.lon).toFixed(1),cy:view.y(spot.lat).toFixed(1)};
items.push(node('circle',{class:'mg-map-ring',r:7.5,...at}),node('circle',{class:'mg-map-now',r:3.6,...at}));
if(place && !(hover && hover!==place)) items.push(label(place,'mg-map-name now'));
}
if(hover && hover!==place) items.push(node('circle',{class:'mg-map-hover',r:4.4,cx:view.x(hover.lon).toFixed(1),cy:view.y(hover.lat).toFixed(1)}),label(hover,'mg-map-name'));
marks.replaceChildren(...items);
}

function draw(){
const box=options.box(),small=phone();
// 휴대폰은 화면 폭에 맞추고, PC는 창 높이에 맞춰 400px까지.
const top=small?0:button.getBoundingClientRect().bottom+10;
const room=small?{width:global.innerWidth-24,height:global.innerHeight-76}:{width:400,height:global.innerHeight-top-64};
const ratio=projection(box,1).height;
view=projection(box,Math.round(Math.max(240,Math.min(room.width,room.height/ratio))));
const zoom=`scale(${(view.scale/data.units_per_degree).toFixed(6)})`;
// 표시는 마우스가 움직일 때마다 새로 그린다. 눌린 대상이 되면 손이 조금만 흔들려도 클릭이 사라지므로 마우스를 받지 않는다.
marks=node('g',{'pointer-events':'none'});
const svg=node('svg',{class:'mg-map-svg',width:view.width,height:Math.round(view.height)},[
node('g',{transform:zoom},[node('path',{class:'mg-map-far',d:data.neighbors}),node('path',{class:'mg-map-land',d:data.land}),node('path',{class:'mg-map-border',d:data.borders})]),
node('g',{},options.stations().map(place=>node('circle',{class:'mg-map-dot',r:2.6,cx:view.x(place.lon).toFixed(1),cy:view.y(place.lat).toFixed(1)}))),marks]);
const at=event=>{
const rect=svg.getBoundingClientRect(),x=event.clientX-rect.left,y=event.clientY-rect.top;
const place=nearest(options.stations(),view,x,y,event.pointerType==='touch'?REACH.touch:REACH.mouse);
return place||{type:'point',...positionAt(box,view,x,y)};
};
svg.addEventListener('pointermove',event=>{
if(event.pointerType==='touch') return;
const target=at(event);
svg.classList.toggle('on-station',!target.type);
mark(target.type?null:target);
where.textContent=describe(target);
});
svg.addEventListener('pointerleave',()=>{mark(null);where.textContent=describe();});
svg.addEventListener('click',event=>{
const target=at(event);
if(target.type) options.onPoint(target.lat,target.lon); else options.onStation(target.id);
// 휴대폰에서는 지도가 화면을 덮으므로 고르면 닫는다. PC에서는 이어서 고를 수 있게 둔다.
if(phone()) hide();
});
stage.replaceChildren(svg);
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

button.addEventListener('click',()=>{if(panel.hidden) show(); else hide();});
close.addEventListener('click',()=>{hide();button.focus();});
return {button,panel,refresh(){if(!panel.hidden && view){mark(null);where.textContent=describe();}}};
}

global.MeteogramMap={...api,create};
})(typeof window!=='undefined'?window:globalThis);
