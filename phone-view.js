(function(global){
'use strict';
/*
휴대폰에서 PC 버전으로 보기(12-23 사용자). 메인·레이더·태풍·주간예보가이던스·검증 페이지가 함께 쓴다.
- 휴대폰으로 열면 PC 버전을 권하는 팝업이 뜬다. 「모바일로 계속 보기」는 그날 하루, 「다시 보지 않기」는 계속 모든 페이지에서 쉰다.
- 「PC 버전으로 보기」를 고르면 화면 폭을 PC처럼 잡는다. 두 화면은 폭으로만 갈리므로(760px 이하가 모바일) 그대로 PC 화면이 된다.
  고른 것은 모든 페이지에서 이어지고, 아래 가운데 「모바일 버전」 단추로(오른쪽 아래는 태풍 페이지의 상세보기 자리) 되돌린다.
태블릿과 PC(창을 좁힌 경우 포함), 휴대폰 브라우저의 「데스크톱 사이트」에서는 아무 일도 하지 않는다.
폭은 화면이 그려지기 전에 정해야 하므로 head의 viewport 바로 다음에서 읽는다. 페이지마다 스타일시트가 달라 모양도 여기서 넣는다.
*/
const STORE='cdsPhoneView';
// PC 화면의 폭. 세로로 들면 1280은 글자가 너무 작아(0.3배) 모바일 화면이 되지 않는 가장 좁은 쪽(761px 이상)으로 줄인다.
const PC_WIDTH=1280;
const PC_WIDTH_PORTRAIT=800;
const STYLE=`
.phone-view-ask{width:min(320px,calc(100vw - 40px));margin:auto;padding:22px 20px 10px;border:0;border-radius:12px;background:#fff;color:#1b2429;font-family:inherit;box-shadow:0 12px 36px rgba(15,23,42,.3);word-break:keep-all;}
.phone-view-ask::backdrop{background:rgba(15,23,42,.45);}
.phone-view-ask h2{margin:0 0 8px;font-size:17px;font-weight:700;line-height:1.4;letter-spacing:-.02em;}
.phone-view-ask p{margin:0 0 18px;color:#4b555c;font-size:14px;line-height:1.6;}
.phone-view-ask button{display:block;width:100%;height:44px;margin:8px 0 0;padding:0;border:1px solid #c5cccf;border-radius:8px;background:#fff;color:#1b2429;font:inherit;font-size:14px;cursor:pointer;}
.phone-view-ask button[value=pc]{border-color:#0b6b57;background:#0b6b57;color:#fff;font-weight:700;}
.phone-view-ask button[value=never]{height:38px;margin-top:4px;border-color:transparent;color:#5d6970;font-size:13px;}
.phone-view-back{--u:var(--phone-view-px,2px);position:fixed;left:50%;transform:translateX(-50%);bottom:calc(8*var(--u));z-index:9000;height:calc(28*var(--u));padding:0 calc(12*var(--u));border:0;border-radius:calc(14*var(--u));background:rgba(27,36,41,.68);color:#fff;font-family:inherit;font-size:calc(11*var(--u));font-weight:600;line-height:1;cursor:pointer;}`;

/* cds-usage.js의 기기 구분과 같은 기준에서 휴대폰만. */
function isPhone(nav){
const agent=nav.userAgent||'';
if(/iPad|Tablet/i.test(agent)) return false;
if(/Android/i.test(agent)) return /Mobi/i.test(agent);
return Boolean(nav.userAgentData&&nav.userAgentData.mobile) || /Mobi|iPhone|iPod/i.test(agent);
}

function dayKey(date){
return `${date.getFullYear()}-${date.getMonth()+1}-${date.getDate()}`;
}

/* 저장된 값: 'pc', 'never', 모바일로 보기로 한 날짜, 없음 */
function decide(stored,today){
if(stored==='pc') return 'pc';
return stored==='never' || stored===today?'mobile':'ask';
}

function read(){
try{return global.localStorage.getItem(STORE);}
catch(error){return null;}
}

/* 저장소를 못 쓰면 false. PC 버전은 저장한 뒤 다시 읽어야 하므로 그때는 전환하지 않는다. */
function write(value){
try{global.localStorage.setItem(STORE,value);return true;}
catch(error){return false;}
}

function addStyle(){
const style=document.createElement('style');
style.textContent=STYLE;
document.head.appendChild(style);
}

function ask(){
const dialog=document.createElement('dialog');
if(typeof dialog.showModal!=='function') return;
addStyle();
dialog.className='phone-view-ask';
dialog.setAttribute('aria-labelledby','phoneViewTitle');
dialog.innerHTML='<h2 id="phoneViewTitle">PC 버전을 권장합니다</h2>'+
'<p>PC 버전에서는 일기도와 그래프를 더 넓게 볼 수 있습니다. 휴대폰을 가로로 돌리면 더 크게 보입니다.</p>'+
'<button type="button" value="pc" autofocus>PC 버전으로 보기</button>'+
'<button type="button" value="mobile">모바일로 계속 보기</button>'+
'<button type="button" value="never">다시 보지 않기</button>';
dialog.addEventListener('click',event=>{
const button=event.target.closest('button');
if(button) dialog.close(button.value);
});
// 뒤로 가기나 Esc로 닫으면 「모바일로 계속 보기」와 같다.
dialog.addEventListener('close',()=>{
const choice=dialog.returnValue;
const saved=write(choice==='pc' || choice==='never'?choice:dayKey(new Date()));
dialog.remove();
if(choice==='pc' && saved) global.location.reload();
});
document.body.appendChild(dialog);
dialog.showModal();
}

/* 지금 방향과 휴대폰 화면 폭(px). 아이폰은 가로로 돌려도 screen.width가 세로 폭 그대로라 방향을 따로 본다. */
function screenShape(win){
const {width,height,orientation}=win.screen;
const landscape=width>height || /^landscape/.test(orientation&&orientation.type || '') || Math.abs(win.orientation||0)===90;
return {landscape,width:landscape?Math.max(width,height):Math.min(width,height)};
}

/* 폭을 PC처럼 잡고 그 폭이 휴대폰 화면에 꼭 맞는 배율로 연다(배율을 적지 않으면 배율 1이 남아 왼쪽 위만 보인다).
   방향을 돌리면 폭과 배율을 다시 맞춘다. 휴대폰에서 볼 때의 배치는 phone-pc.css에 있다. 「모바일 버전」 단추는 배율과 관계없이 같은 크기로 보이게 한다. */
function usePcWidth(){
const meta=document.querySelector('meta[name=viewport]');
const root=document.documentElement;
// 넣은 스타일을 다 읽은 뒤에 페이지 스크립트가 크기를 재도록 문서에 직접 쓴다(appendChild로 넣으면 스크립트가 기다리지 않는다).
document.write('<link rel="stylesheet" href="phone-pc.css?v=1">');
root.classList.add('phone-pc');
const fit=()=>{
const shape=screenShape(global);
const width=shape.landscape?PC_WIDTH:PC_WIDTH_PORTRAIT;
const scale=Math.min(1,shape.width/width);
const content=`width=${width},initial-scale=${scale.toFixed(4)}`;
root.classList.toggle('phone-pc-portrait',!shape.landscape);
if(meta.getAttribute('content')===content) return;
meta.setAttribute('content',content);
root.style.setProperty('--phone-view-px',`${(1/scale).toFixed(3)}px`);
};
fit();
global.addEventListener('orientationchange',fit);
if(global.screen.orientation&&global.screen.orientation.addEventListener) global.screen.orientation.addEventListener('change',fit);
}

function addBackButton(){
addStyle();
const button=document.createElement('button');
button.type='button';
button.className='phone-view-back';
button.textContent='모바일 버전';
button.addEventListener('click',()=>{
if(write(dayKey(new Date()))) global.location.reload();
});
document.body.appendChild(button);
}

const api={isPhone,dayKey,decide,screenShape,PC_WIDTH,PC_WIDTH_PORTRAIT};
if(typeof module!=='undefined' && module.exports){module.exports=api;return;}
if(!isPhone(global.navigator)) return;
const mode=decide(read(),dayKey(new Date()));
if(mode==='mobile') return;
if(mode==='pc') usePcWidth();
document.addEventListener('DOMContentLoaded',mode==='pc'?addBackButton:ask);
})(typeof window!=='undefined'?window:globalThis);
