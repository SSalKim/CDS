(function(global){
'use strict';
/*
마우스를 올리면 바로 뜨는 툴팁. 브라우저 기본 툴팁(title)은 잠깐 기다려야 떠서,
data-tip="설명"을 단 요소에는 이 툴팁을 쓴다. data-tip-placement="right"면 요소 오른쪽, 아니면 아래에 띄운다.
키보드로 포커스해도 뜬다. 터치에서는 띄우지 않는다(누르는 동작과 겹치지 않게).
*/
let tip=null;
let owner=null;

function ensureTip(){
if(tip?.isConnected) return tip;
tip=document.createElement('div');
tip.className='instant-tip';
tip.setAttribute('role','tooltip');
tip.hidden=true;
document.body.appendChild(tip);
return tip;
}

function show(element){
let text=element.dataset.tip;
if(!text) return;
owner=element;
let box=ensureTip();
box.textContent=text;
box.hidden=false;
let rect=element.getBoundingClientRect();
let tipRect=box.getBoundingClientRect();
let right=element.dataset.tipPlacement==='right';
let left=right?rect.right+8:rect.left;
let top=right?rect.top+(rect.height-tipRect.height)/2:rect.bottom+6;
left=Math.max(8,Math.min(left,global.innerWidth-tipRect.width-8));
top=Math.max(8,Math.min(top,global.innerHeight-tipRect.height-8));
box.style.left=left+'px';
box.style.top=top+'px';
}

function hide(){
owner=null;
if(tip) tip.hidden=true;
}

function targetOf(event){
return event.target instanceof Element?event.target.closest('[data-tip]'):null;
}

document.addEventListener('pointerover',event=>{
if(event.pointerType==='touch') return;
let target=targetOf(event);
if(target && target!==owner) show(target);
else if(!target && owner) hide();
});
document.addEventListener('pointerout',event=>{
if(owner && !owner.contains(event.relatedTarget)) hide();
});
document.addEventListener('focusin',event=>{
let target=targetOf(event);
if(target && target.matches(':focus-visible')) show(target);
});
document.addEventListener('focusout',hide);
document.addEventListener('pointerdown',hide,true);
global.addEventListener('scroll',hide,true);

global.CDSInstantTip={show,hide};
})(window);
