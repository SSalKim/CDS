(function(global){
'use strict';

// 스크롤 영역 아래에 내용이 더 있으면 하단에 ▼ 버튼을 보여 준다.
// 데스크톱 사이드바와 모바일 모델 독은 서로 다른 요소에서 스크롤되므로 각각 하나씩 두고,
// CSS는 현재 크기에서 실제로 스크롤되는 영역의 안내만 보여 준다.
function attach(container,className){
if(!container) return;
const hint=document.createElement('button');
hint.type='button';
hint.className='scroll-hint '+className;
hint.setAttribute('aria-label','아래 항목 더 보기');
hint.title='아래 항목 더 보기 (드래그 또는 휠)';
const arrow=document.createElement('span');
arrow.className='scroll-hint-arrow';
arrow.setAttribute('aria-hidden','true');
arrow.textContent='▼';
hint.append(arrow);
let frame=0;
const update=()=>{
cancelAnimationFrame(frame);
frame=requestAnimationFrame(()=>{
const scrollable=/(auto|scroll)/.test(getComputedStyle(container).overflowY);
const below=container.scrollHeight-container.clientHeight-container.scrollTop;
container.classList.toggle('has-more-below',scrollable&&below>6);
});
};
hint.addEventListener('click',()=>{
container.scrollBy({top:Math.max(80,container.clientHeight*.6),behavior:'smooth'});
});
container.append(hint);
container.addEventListener('scroll',update,{passive:true});
new ResizeObserver(update).observe(container);
new MutationObserver(update).observe(container,{childList:true,subtree:true,attributes:true,attributeFilter:['class','hidden']});
global.addEventListener('resize',update,{passive:true});
update();
}

// 데스크톱 도구 모음: 산출물 줄이 시간 줄 옆에 들어가는 동안은 한 줄로 유지하고
// (선택 상자는 최소 폭까지 줄 수 있음), 아니면 산출물 줄을 따로 한 줄에 둔다.
const MOBILE=global.matchMedia?.('(max-width: 700px) and (orientation: portrait)');
const SELECT_MINIMUM=120+150+8;
function fitToolbar(){
const left=document.querySelector('.app-shell .toolbar-left');
const time=left?.querySelector('.toolbar-time-row');
const controls=document.getElementById('timelineTopControls');
const source=document.getElementById('ecmwfSourceControls');
if(!left || !time || !controls) return;
let frame=0;
const update=()=>{
cancelAnimationFrame(frame);
frame=requestAnimationFrame(()=>{
if(MOBILE?.matches){left.classList.remove('is-stacked','is-tight');return;}
const style=getComputedStyle(left);
const gap=parseFloat(style.columnGap)||10;
const timeWidth=[...time.children].reduce((sum,child)=>sum+child.getBoundingClientRect().width,0)+
Math.max(0,time.children.length-1)*(parseFloat(getComputedStyle(time).columnGap)||8);
const tools=controls.firstElementChild||controls;
const toolGap=parseFloat(getComputedStyle(tools).columnGap)||8;
const toolsWidth=[...tools.children].reduce((sum,child)=>sum+child.getBoundingClientRect().width,0)+
Math.max(0,tools.children.length-1)*toolGap;
const sourceWidth=source&&!source.hidden?source.getBoundingClientRect().width+8:0;
const productWidth=SELECT_MINIMUM+8+sourceWidth+toolsWidth;
left.classList.toggle('is-stacked',timeWidth+gap+productWidth>left.clientWidth+1);
// 따로 한 줄로도 좁으면: 선택 상자가 한 줄을 채우고 도구는 다음 줄에 펼친다.
left.classList.toggle('is-tight',productWidth>left.clientWidth+1);
});
};
new ResizeObserver(update).observe(left);
const changes=new MutationObserver(update);
changes.observe(controls,{childList:true,subtree:true});
if(source) changes.observe(source,{childList:true});
MOBILE?.addEventListener?.('change',update);
update();
}

function init(){
attach(document.querySelector('.app-shell > .sidebar'),'scroll-hint-sidebar');
attach(document.querySelector('.app-shell .model-box'),'scroll-hint-dock');
fitToolbar();
}

if(document.readyState==='loading') document.addEventListener('DOMContentLoaded',init,{once:true});
else init();
})(window);
