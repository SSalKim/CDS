(function(global){
'use strict';
// 차트 이미지 위의 원형 돋보기. 비교 모드에서는 모든 차트가 같은
// 상대 위치에 돋보기를 보여 주어, 같은 지점을 모델끼리 한눈에 비교할 수 있다.
// 겨울철 강수 합성도(한 장 안에 패널 3개)는 패널마다 같은 위치에 돋보기를 띄운다.
// 이미지를 클릭하면 돋보기 위치가 고정되고, 고정된 돋보기는 캡처에도 그려진다.
const BASE_SIZE=190,MIN_ZOOM=1.5,MAX_ZOOM=6,STORE='cds.viewer.magnifier-zoom';
// 겨울철 강수 합성도 파일명: acptot/acrain(가로 3패널), acptot1/acrain1/prcp3h1(세로 3패널).
// 48시간이 지난 UKMO처럼 기상청 1패널 이미지로 돌아오는 경우는 가로세로 비율로 걸러 낸다.
const WINTER_COMPOSITE=/_(?:acptot|acrain|prcp3h)1?_/;
const PANELS=3,HORIZONTAL_MIN_RATIO=1.8,VERTICAL_MIN_RATIO=2.4;
let active=false,zoom=2.5,lenses=new Map(),last=null,pinned=false,buttons=new Set(),zoomBar=null;
try{const saved=Number(localStorage.getItem(STORE));if(saved>=MIN_ZOOM&&saved<=MAX_ZOOM)zoom=saved;}catch{}

function root(){return document.getElementById('chartImages');}
function images(){
const container=root();
if(!container)return [];
return [...container.querySelectorAll('img')].filter(img=>img.complete&&img.naturalWidth&&img.getBoundingClientRect().width>8&&getComputedStyle(img).visibility!=='hidden');
}
function isCompare(){return !!root()?.classList.contains('compare-images');}

// 이미지 안의 패널 배치: {count, vertical}. 겨울철 3패널 합성도가 아니면 패널 1개.
function layoutFor(img){
// 화면에서 쌓은 세로 합성도는 blob 주소라 원래 주소를 따로 적어 둔다(chart-utils.js).
const src=img.dataset?.chartUrl||img.currentSrc||img.src||'',w=img.naturalWidth,h=img.naturalHeight;
if(!w||!h||!WINTER_COMPOSITE.test(src.split('?')[0].split('/').pop()))return {count:1,vertical:false};
if(h/w>=VERTICAL_MIN_RATIO)return {count:PANELS,vertical:true};
if(w/h>=HORIZONTAL_MIN_RATIO)return {count:PANELS,vertical:false};
return {count:1,vertical:false};
}
// 패널 k 안의 상대 위치(px, py)를 이미지 전체 기준 비율로 바꾼다.
function toImageFraction(layout,panel,px,py){
if(layout.count<=1)return {fx:px,fy:py};
return layout.vertical?{fx:px,fy:(panel+py)/layout.count}:{fx:(panel+px)/layout.count,fy:py};
}
// 이미지 전체 기준 비율(fx, fy)을 패널 번호와 패널 안의 상대 위치로 바꾼다.
function toPanelFraction(layout,fx,fy){
if(layout.count<=1)return {panel:0,px:fx,py:fy};
const along=layout.vertical?fy:fx;
const panel=Math.min(layout.count-1,Math.max(0,Math.floor(along*layout.count)));
const inside=along*layout.count-panel;
return layout.vertical?{panel,px:fx,py:inside}:{panel,px:inside,py:fy};
}

function lensFor(img,panel){
let list=lenses.get(img);
if(!list){list=[];lenses.set(img,list);}
let lens=list[panel];
if(!lens){
lens=document.createElement('div');lens.className='chart-magnifier-lens';lens.setAttribute('aria-hidden','true');
document.body.appendChild(lens);list[panel]=lens;
}
return lens;
}
function eachLens(fn){for(const list of lenses.values())for(const lens of list)if(lens)fn(lens);}
function hide(){eachLens(lens=>{lens.hidden=true;});}
function clear(){eachLens(lens=>lens.remove());lenses=new Map();}

// 돋보기 지름: 큰 화면일수록 키우고, 휴대폰의 PC 버전은 화면 전체가 줄어 보이는 만큼 키운다.
// 비교 모드의 작은 그림에서는 그림(패널)을 다 가리지 않게 짧은 변의 65%까지만 쓴다.
function lensSize(rect,layout){
const view=Math.min(global.innerWidth||0,global.innerHeight||0)||800;
const shrink=parseFloat(document.documentElement.style?.getPropertyValue?.('--phone-view-px'))||1;
const wanted=shrink>1?Math.min(BASE_SIZE*shrink,view*.45):Math.min(300,Math.max(BASE_SIZE,view*.235));
const panels=layout?.count||1;
const side=Math.min(rect.width/(layout?.vertical?1:panels),rect.height/(layout?.vertical?panels:1));
return Math.round(Math.max(110,Math.min(wanted,side*.65)));
}

// fx, fy: 표시된 이미지 크기에 대한 비율로 나타낸 이미지 안의 위치.
function place(img,panel,fx,fy,touch){
const rect=img.getBoundingClientRect(),lens=lensFor(img,panel);
const SIZE=lensSize(rect,layoutFor(img));
let x=rect.left+fx*rect.width;const y=rect.top+fy*rect.height;
let offsetY=0;
if(touch){
// 돋보기가 손가락에 가리지 않도록 위쪽에 둔다. 위가 모자라면 아래에 두고, 좌우로 화면을 벗어나지 않게 한다.
offsetY=SIZE*.75;
if(y-SIZE/2-offsetY<4)offsetY=-offsetY;
const width=global.innerWidth||0;
if(width>SIZE)x=Math.min(width-SIZE/2-4,Math.max(SIZE/2+4,x));
}
lens.style.width=lens.style.height=SIZE+'px';
lens.style.left=(x-SIZE/2)+'px';lens.style.top=(y-SIZE/2-offsetY)+'px';
lens.style.backgroundImage=`url("${(img.currentSrc||img.src).replace(/"/g,'%22')}")`;
lens.style.backgroundSize=`${rect.width*zoom}px ${rect.height*zoom}px`;
lens.style.backgroundPosition=`${SIZE/2-fx*rect.width*zoom}px ${SIZE/2-fy*rect.height*zoom}px`;
lens.classList.toggle('pinned',pinned);
lens.hidden=false;
}

function pointFrom(event){
const target=event.target instanceof Element?event.target.closest('img'):null;
const container=root();
if(!target||!container||!container.contains(target))return null;
const rect=target.getBoundingClientRect();
const fx=(event.clientX-rect.left)/rect.width,fy=(event.clientY-rect.top)/rect.height;
if(fx<0||fx>1||fy<0||fy>1)return null;
const {panel,px,py}=toPanelFraction(layoutFor(target),fx,fy);
return {target,targetIndex:images().indexOf(target),panel,px,py,touch:event.pointerType==='touch'&&event.type!=='click'};
}
function update(event){
if(!active)return;
if(pinned&&event.pointerType!=='touch')return;
const point=pointFrom(event);
if(!point){if(!pinned){hide();last=null;}return;}
last=point;
render();
}
// 지금 돋보기가 떠야 할 이미지 목록. 단일 화면에서 이미지가 바뀌면(예보시간 이동)
// 같은 순서의 새 이미지로 옮겨 고정 위치를 유지한다.
function shownImages(){
if(!last)return [];
const all=images();
if(isCompare())return all;
if(last.target?.isConnected&&all.includes(last.target))return [last.target];
const replacement=all[last.targetIndex]||all[0];
if(replacement)last.target=replacement;
return replacement?[replacement]:[];
}
function render(){
if(!last)return;
const shown=shownImages();
const keep=new Map();
for(const img of shown){
const layout=layoutFor(img);
keep.set(img,layout.count);
for(let panel=0;panel<layout.count;panel++){
const {fx,fy}=toImageFraction(layout,panel,last.px,last.py);
place(img,panel,fx,fy,last.touch&&img===last.target&&panel===last.panel);
}
}
for(const [img,list] of lenses){
const count=img.isConnected?(keep.get(img)||0):0;
list.forEach((lens,panel)=>{if(lens&&panel>=count){lens.remove();list[panel]=null;}});
if(!count)lenses.delete(img);
}
}
function wheel(event){
// 고정된 돋보기는 배율도 고정한다(휠은 평소처럼 화면을 스크롤한다).
if(!active||!last||pinned||!(event.target instanceof Element)||!root()?.contains(event.target))return;
event.preventDefault();
setZoom(zoom*(event.deltaY<0?1.15:1/1.15));
}
function setZoom(value){
zoom=Math.min(MAX_ZOOM,Math.max(MIN_ZOOM,value));
try{localStorage.setItem(STORE,String(zoom));}catch{}
if(zoomBar)zoomBar.querySelector('output').textContent=zoom.toFixed(1)+'배';
render();
}
// 휠이 없는 터치 화면용 배율 단추. 돋보기를 켠 동안만 화면 오른쪽 아래에 둔다.
function showZoomBar(show){
zoomBar?.remove();zoomBar=null;
if(!show||!global.matchMedia?.('(any-pointer:coarse)').matches)return;
zoomBar=document.createElement('div');zoomBar.className='chart-magnifier-zoom';
zoomBar.setAttribute('role','group');zoomBar.setAttribute('aria-label','돋보기 배율');
const step=(text,label,factor)=>{
const button=document.createElement('button');button.type='button';button.textContent=text;button.setAttribute('aria-label',label);
button.onclick=()=>setZoom(zoom*factor);return button;
};
const value=document.createElement('output');value.textContent=zoom.toFixed(1)+'배';
zoomBar.append(step('−','배율 줄이기',1/1.25),value,step('+','배율 키우기',1.25));
document.body.appendChild(zoomBar);
}
// 마우스: 클릭으로 고정/해제. 터치: 탭한 위치에 고정(손가락을 떼도 남는다).
function click(event){
if(!active)return;
const point=pointFrom(event);
if(!point)return;
if(pinned&&event.pointerType!=='touch'){pinned=false;last=point;render();return;}
last=point;pinned=true;render();
}
function unpin(){pinned=false;hide();last=null;}
function setActive(value){
active=!!value;
document.documentElement.classList.toggle('magnifier-active',active);
for(const button of buttons){
if(!button.isConnected){buttons.delete(button);continue;}
button.setAttribute('aria-pressed',String(active));button.classList.toggle('active',active);
}
if(!active){clear();last=null;pinned=false;}
showZoomBar(active);
}
function iconButton(){
const button=document.createElement('button');
button.type='button';button.className='viewer-icon-button chart-magnifier-button';
button.title='돋보기 (휠로 배율 조절, 클릭으로 위치·배율 고정, Esc로 끄기)';button.setAttribute('aria-label','돋보기');
button.setAttribute('aria-pressed',String(active));button.classList.toggle('active',active);
button.append(CDSViewerIcons('ZoomIn'));
button.onclick=()=>setActive(!active);
buttons.add(button);
return button;
}

// 캡처용: 이 이미지에 그릴 고정된 돋보기 목록. 위치·지름은 이미지 크기에 대한 비율이라
// 원본 해상도에 그대로 곱해 쓸 수 있다.
function lensSpecs(img){
if(!active||!pinned||!last||!img)return [];
if(!shownImages().includes(img))return [];
const rect=img.getBoundingClientRect();
if(!rect.width)return [];
const layout=layoutFor(img),out=[];
for(let panel=0;panel<layout.count;panel++){
const {fx,fy}=toImageFraction(layout,panel,last.px,last.py);
out.push({fx,fy,diameter:lensSize(rect,layout)/rect.width,zoom});
}
return out;
}

let renderQueued=false;
function scheduleRender(){
if(!active||!last||renderQueued)return;
renderQueued=true;
(global.requestAnimationFrame||setTimeout)(()=>{renderQueued=false;render();});
}

document.addEventListener('pointermove',update,{passive:true});
document.addEventListener('pointerdown',event=>{if(active&&event.pointerType==='touch')update(event);},{passive:true});
// 손가락을 떼면 가릴 것이 없으므로 돋보기를 짚은 자리로 옮긴다(캡처에 그려지는 자리와 같다).
for(const type of ['pointerup','pointercancel'])document.addEventListener(type,()=>{if(active&&last?.touch){last.touch=false;render();}},{passive:true});
document.addEventListener('click',click);
document.addEventListener('pointerleave',()=>{if(!pinned)hide();},{passive:true});
document.addEventListener('wheel',wheel,{passive:false});
document.addEventListener('keydown',event=>{if(!active||event.key!=='Escape')return;if(pinned)unpin();else setActive(false);});
// 예보시간을 넘기는 등 이미지가 새로 그려지면 고정된 돋보기를 다시 놓는다.
document.addEventListener('load',event=>{if(event.target?.tagName==='IMG'&&root()?.contains(event.target))scheduleRender();},true);
global.addEventListener('scroll',()=>{if(active)render();},{passive:true,capture:true});
global.addEventListener('resize',()=>{if(active)render();},{passive:true});
if(global.MutationObserver){
const observe=()=>{const container=root();if(container)new MutationObserver(scheduleRender).observe(container,{childList:true,subtree:true});};
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',observe);else observe();
}

global.CDSChartMagnifier={button:iconButton,setActive,lensSpecs,get active(){return active;},get zoom(){return zoom;},
get pinned(){return pinned;},_place:place,_render:render,_layoutFor:layoutFor};
})(window);
