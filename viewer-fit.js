(function(global){
'use strict';
// 맞춤 방향: auto(스크롤바 없이 화면 안에 전부), height(높이를 채우고 가로 스크롤), width(폭을 채우고 세로 스크롤).
let axis='auto',closeMenu=null,frame=0;
try{const saved=localStorage.getItem('cds.viewer.fit-axis');if(['auto','height','width'].includes(saved))axis=saved;}catch{}
function sync(){
const root=document.getElementById('chartImages'),viewer=root?.closest('.viewer-wrap');
if(!viewer)return;
// 휴대폰 비교 모드는 세로 합성도를 두 장씩 폭에 맞추므로 상하 맞춤을 쓰지 않는다.
const phoneCompare=root.classList.contains('compare-images')&&typeof usesMobileCompareLayout==='function'&&usesMobileCompareLayout();
// 비율 기반 자동 배치(compare-auto-layout.js)는 칸 크기를 직접 정한다.
const justified=root.classList.contains('justified-layout');
// 상하와 자동은 높이 기준으로 그린다. 자동은 칸 폭도 넘지 않게 줄여 가로 스크롤바가 생기지 않는다.
// 휴대폰에서 PC 버전으로 볼 때 그림 하나의 자동 맞춤은 폭을 채운다(가로로 들면 높이에 맞춘 그림이 너무 작다).
const phonePcSingle=axis==='auto'&&root.classList.contains('single-images')&&document.documentElement.classList.contains('phone-pc');
const heightFit=root.classList.contains('fit-screen')&&(axis==='height'||axis==='auto')&&!phoneCompare&&!justified&&!phonePcSingle;
root.classList.toggle('fit-height',heightFit);
root.classList.toggle('fit-width',root.classList.contains('fit-screen')&&root.classList.contains('single-images')&&!heightFit);
if(!heightFit)return;
const contain=axis==='auto';
const cells=[...root.children].filter(cell=>cell.matches('.compare-image-item,.single-image-item'));
const columns=root.classList.contains('compare-images')?getActiveCompareLayout().cols:1;
const rows=Math.max(1,Math.ceil(cells.length/columns));
const height=Math.max(80,Math.floor((viewer.clientHeight-24-3*(rows-1))/rows));
const cellWidth=Math.max(80,Math.floor((viewer.clientWidth-24-3*(columns-1))/columns));
root.style.setProperty('--fit-columns',String(columns));
for(const cell of cells){
const notice=cell.querySelector('.winter-product-notice');
let imageHeight=Math.max(40,height-8-(notice?notice.getBoundingClientRect().height+24:0));
const images=[...cell.querySelectorAll('img')];
if(contain){
// 한 칸 안 이미지들(겨울철 가로 패널 등)을 나란히 놓았을 때 칸 폭을 넘지 않는 높이까지만 쓴다.
const aspect=images.reduce((sum,img)=>sum+(img.naturalWidth&&img.naturalHeight?img.naturalWidth/img.naturalHeight:0),0);
if(aspect>0)imageHeight=Math.max(40,Math.min(imageHeight,(cellWidth-8-3*(images.length-1))/aspect));
}
cell.style.setProperty('--fit-cell-height',height+'px');
for(const img of images){
img.style.setProperty('--fit-image-height',imageHeight+'px');
img.style.setProperty('--fit-image-width',(imageHeight*(img.naturalWidth||1)/(img.naturalHeight||1))+'px');
}
}
}
function schedule(){cancelAnimationFrame(frame);frame=requestAnimationFrame(sync);}
function control(label,{onChange}){
closeMenu?.();
const wrap=document.createElement('div');wrap.className='viewer-fit-control';wrap.append(label);
const arrow=document.createElement('button');arrow.type='button';arrow.className='viewer-fit-direction';arrow.title='맞춤 방향';arrow.setAttribute('aria-label','맞춤 방향');arrow.setAttribute('aria-expanded','false');arrow.append(CDSViewerIcons('ChevronDown'));
const menu=document.createElement('div');menu.className='fit-direction-menu';menu.hidden=true;menu.setAttribute('role','group');menu.setAttribute('aria-label','맞춤 방향');
for(const [value,text]of [['auto','자동'],['height','상하'],['width','좌우']]){
const option=document.createElement('label'),radio=document.createElement('input');
radio.type='radio';radio.name='viewer-fit-direction';radio.value=value;radio.checked=axis===value;
radio.onchange=()=>{axis=value;try{localStorage.setItem('cds.viewer.fit-axis',axis);}catch{}onChange(true);schedule();};
option.append(radio,document.createTextNode(text));menu.append(option);
}
const close=()=>{menu.hidden=true;arrow.setAttribute('aria-expanded','false');document.removeEventListener('pointerdown',outside);document.removeEventListener('keydown',escape);if(closeMenu===close)closeMenu=null;};
const outside=event=>{if(!wrap.contains(event.target))close();};
const escape=event=>{if(event.key==='Escape'){event.preventDefault();close();arrow.focus();}};
arrow.onclick=()=>{if(!menu.hidden){close();return;}closeMenu?.();closeMenu=close;menu.hidden=false;arrow.setAttribute('aria-expanded','true');document.addEventListener('pointerdown',outside);document.addEventListener('keydown',escape);};
wrap.append(arrow,menu);return wrap;
}
const viewer=document.querySelector('.viewer-wrap'),root=document.getElementById('chartImages');
if(viewer&&root){
new ResizeObserver(schedule).observe(viewer);
new MutationObserver(schedule).observe(root,{childList:true,subtree:true});
root.addEventListener('load',schedule,true);
}
global.CDSViewerFit={control,sync,schedule,get axis(){return axis;}};
})(window);
