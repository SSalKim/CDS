(function(global){
'use strict';
/*
분류·산출물 드롭다운의 목록. 기존 <select>는 그대로 두어 모양과 배치(PC/모바일)를 유지하고,
열릴 때 기본 목록 대신 이 목록을 띄운다. 항목을 고르면 select 값을 바꾸고 change 이벤트를 보내
기존 처리(모델 전환 안내 등)를 그대로 탄다.
- 현재 모델이 지원하는 항목은 앞쪽에 파란 점으로 표시한다. 그중 자체 생산이라 보관 기간이 지나면
  사라지는 항목(등록할 때 넘긴 temporaryNote()가 문구를 주는 항목)은 하늘색 점이다.
- 여러 개 고르기(종합분석)는 등록할 때 넘긴 multi() 설정으로 켠다: 체크박스는 오른쪽 끝,
  목록 위에는 지금 펼친 목록 밖에서 고른 항목을 한 줄씩 보여 주고 x로 뺄 수 있다.
- 목록 높이는 창 높이의 70%까지. 휴대폰 세로 화면에서는 아래에서 올라오는 시트로 연다.
- 휴대폰에서 여러 개 고르기는 아래 '확인' 버튼으로만 닫는다. 시트가 커서 바깥을 누르려다
  뒤의 다른 버튼이 눌리는 일이 잦았다. 그 밖의 휴대폰 목록도 바깥 누름이 뒤 버튼으로 새지 않게 한다.
*/
const MOBILE_QUERY='(max-width: 700px) and (orientation: portrait)';
const MAX_HEIGHT_RATIO=.7;
const registry=new WeakMap();
let current=null;

function isMobile(){
return typeof global.matchMedia==='function' && global.matchMedia(MOBILE_QUERY).matches;
}

function isOpen(select){
return !!current?.layer?.isConnected && (!select || current.select===select);
}

function close({focus=true}={}){
if(!current) return;
let {layer,select,cleanup}=current;
current=null;
cleanup();
layer.remove();
select.setAttribute('aria-expanded','false');
if(focus) select.focus({preventScroll:true});
}

function isSeparator(option){
return option.disabled && /^[─\s]+$/.test(option.textContent || '');
}

function readOptions(select){
return [...select.options].filter(option=>!option.hidden).map(option=>({
value:option.value,
label:(option.textContent || '').trim(),
header:option.classList.contains('group-header'),
separator:isSeparator(option),
disabled:option.disabled,
supported:option.dataset.supported==='true',
marked:option.dataset.supported==='true' || option.dataset.unsupported==='true',
title:option.title || '',
selected:option.selected
}));
}

function makeRow(item,{multi,showDots,temporaryNote}){
let row=document.createElement('div');
row.className='select-picker-option';
row.setAttribute('role','option');
row.tabIndex=-1;
row.dataset.value=item.value;
let note=item.supported?temporaryNote?.(item.value) || '':'';
if(note || item.title) row.title=note || item.title;
let checked=multi?multi.isChecked(item.value):item.selected;
row.setAttribute('aria-selected',String(!!checked));
row.classList.toggle('selected',!!checked);
if(showDots){
let dot=document.createElement('span');
dot.className='select-picker-dot'+(item.supported?' supported':'')+(note?' temporary':'');
dot.setAttribute('aria-hidden','true');
row.appendChild(dot);
}
let text=document.createElement('span');
text.className='select-picker-label';
text.textContent=item.label;
row.appendChild(text);
if(multi){
let box=document.createElement('span');
box.className='select-picker-check'+(checked?' checked':'');
box.setAttribute('aria-hidden','true');
row.appendChild(box);
}
return row;
}

function render(){
if(!current) return;
let {select,panel,list,head,pinned,foot,config}=current;
let multi=config.multi?.() || null;
current.multiActive=!!multi;
panel.classList.toggle('multi',!!multi);
foot.hidden=!(multi && isMobile());

head.replaceChildren();
pinned.replaceChildren();
head.hidden=pinned.hidden=!multi;
if(multi){
let title=document.createElement('strong');
title.textContent=multi.title;
let count=document.createElement('span');
count.className='select-picker-count';
count.textContent=multi.count || '';
head.append(title,count);
for(let item of multi.pinned?.() || []){
let row=document.createElement('div');
row.className='select-picker-pinned';
let text=document.createElement('span');
text.className='select-picker-pinned-label';
text.textContent=item.label;
text.title=item.label;
let remove=document.createElement('button');
remove.type='button';
remove.className='select-picker-remove';
remove.textContent='✕';
remove.title='선택 해제';
remove.setAttribute('aria-label',item.label+' 선택 해제');
remove.disabled=!!item.locked;
remove.onclick=async event=>{
event.stopPropagation();
await item.onRemove();
render();
};
row.append(text,remove);
pinned.appendChild(row);
}
pinned.hidden=!pinned.childElementCount;
}

let items=readOptions(select);
let showDots=items.some(item=>item.marked);
let focusedValue=document.activeElement?.closest?.('.select-picker-option')?.dataset.value;
list.replaceChildren();
for(let item of items){
if(item.separator){
let line=document.createElement('div');
line.className='select-picker-separator';
list.appendChild(line);
continue;
}
if(item.header){
let header=document.createElement('div');
header.className='select-picker-header';
header.textContent=item.label.replace(/─/g,'').trim();
list.appendChild(header);
continue;
}
if(item.disabled || (multi && !item.value)) continue;
list.appendChild(makeRow(item,{multi,showDots,temporaryNote:config.temporaryNote}));
}
if(focusedValue){
list.querySelector(`.select-picker-option[data-value="${CSS.escape(focusedValue)}"]`)?.focus({preventScroll:true});
}
position();
}

function position(){
if(!current) return;
let {panel,select}=current;
let mobile=isMobile();
panel.classList.toggle('sheet',mobile);
current.layer.classList.toggle('sheet',mobile);
if(mobile){
panel.style.left=panel.style.top=panel.style.width=panel.style.minWidth=panel.style.maxWidth=panel.style.maxHeight='';
return;
}
let rect=select.getBoundingClientRect();
// PC에서는 항목이 줄바꿈되지 않게 가장 긴 항목에 맞춘다(드롭다운 폭보다 좁아지지는 않는다).
panel.style.width='max-content';
panel.style.minWidth=Math.max(rect.width,current.multiActive?300:0)+'px';
panel.style.maxWidth=(global.innerWidth-16)+'px';
let width=panel.getBoundingClientRect().width;
let left=Math.min(Math.max(8,rect.left),global.innerWidth-width-8);
let top=rect.bottom+4;
panel.style.left=left+'px';
panel.style.top=top+'px';
panel.style.maxHeight=Math.max(160,Math.min(global.innerHeight*MAX_HEIGHT_RATIO,global.innerHeight-top-8))+'px';
}

async function activate(row){
if(!current || !row) return;
let {select}=current;
let value=row.dataset.value;
let multi=current.config.multi?.();
if(multi){
await multi.onToggle(value);
render();
return;
}
close();
if(select.value!==value){
select.value=value;
select.dispatchEvent(new Event('change',{bubbles:true}));
}
}

function moveFocus(delta){
let rows=[...current.list.querySelectorAll('.select-picker-option')];
if(!rows.length) return;
let index=rows.indexOf(document.activeElement);
let next=index<0?(delta>0?0:rows.length-1):Math.max(0,Math.min(rows.length-1,index+delta));
rows[next].focus();
rows[next].scrollIntoView({block:'nearest'});
}

function open(select){
let config=registry.get(select);
if(!config || select.disabled) return;
if(isOpen(select)){close({focus:false});return;}
close({focus:false});
let layer=document.createElement('div');
layer.className='select-picker-layer';
let backdrop=document.createElement('div');
backdrop.className='select-picker-backdrop';
let panel=document.createElement('div');
panel.className='select-picker';
panel.setAttribute('role','dialog');
panel.setAttribute('aria-label',config.label || '목록');
let head=document.createElement('div');
head.className='select-picker-head';
let pinned=document.createElement('div');
pinned.className='select-picker-pinned-list';
let list=document.createElement('div');
list.className='select-picker-list';
list.setAttribute('role','listbox');
let foot=document.createElement('div');
foot.className='select-picker-foot';
foot.hidden=true;
let done=document.createElement('button');
done.type='button';
done.className='select-picker-done';
done.textContent='확인';
done.addEventListener('click',event=>{event.stopPropagation();close({focus:false});});
foot.appendChild(done);
panel.append(head,pinned,list,foot);
layer.append(backdrop,panel);

// 휴대폰: 여러 개 고르기는 바깥을 눌러도 닫지 않고(확인 버튼으로 닫음), 한 개 고르기는
// 누름이 끝난(click) 뒤에 닫아 그 누름이 뒤에 있던 버튼으로 넘어가지 않게 한다.
backdrop.addEventListener('click',event=>{
event.preventDefault();
event.stopPropagation();
if(!isMobile() || !current || current.layer!==layer) return;
if(current.multiActive) return;
close({focus:false});
});
// PC: 바깥을 누르면 닫는다. 누른 곳이 다른 드롭다운이면 한 번에 그 목록을 연다.
backdrop.addEventListener('pointerdown',event=>{
event.preventDefault();
if(isMobile()) return;
close({focus:false});
let target=document.elementFromPoint(event.clientX,event.clientY);
let next=target?.closest?.('select') || target?.closest?.('.trend-valid')?.querySelector('select');
if(next && next!==select && registry.has(next)){
next.focus({preventScroll:true});
open(next);
}
});
list.addEventListener('click',event=>{
let row=event.target.closest?.('.select-picker-option');
if(row) void activate(row);
});
panel.addEventListener('keydown',event=>{
// 목록 안의 키 입력이 예측시간 이동 같은 화면 단축키로 번지지 않게 한다.
event.stopPropagation();
if(event.key==='Escape' || event.key==='Tab'){event.preventDefault();close({focus:event.key==='Escape'});return;}
if(event.key==='ArrowDown'){event.preventDefault();moveFocus(1);return;}
if(event.key==='ArrowUp'){event.preventDefault();moveFocus(-1);return;}
if(event.key==='Home'){event.preventDefault();moveFocus(-1e6);return;}
if(event.key==='End'){event.preventDefault();moveFocus(1e6);return;}
if((event.key==='Enter' || event.key===' ') && event.target.closest?.('.select-picker-option')){
event.preventDefault();
void activate(event.target.closest('.select-picker-option'));
}
});
let onResize=()=>position();
global.addEventListener('resize',onResize,{passive:true});
document.body.appendChild(layer);
current={layer,panel,head,pinned,list,foot,select,config,multiActive:false,cleanup:()=>{
global.removeEventListener('resize',onResize);
}};
select.setAttribute('aria-expanded','true');
render();
let target=list.querySelector('.select-picker-option.selected') || list.querySelector('.select-picker-option');
target?.focus({preventScroll:true});
target?.scrollIntoView({block:'center'});
}

// select에 목록을 연결한다. config: {label, multi?: ()=>설정|null, temporaryNote?: value=>문구|''}
function register(select,config={}){
if(!select) return;
registry.set(select,config);
if(select.dataset.selectPickerBound) return;
select.dataset.selectPickerBound='true';
select.setAttribute('aria-haspopup','listbox');
select.setAttribute('aria-expanded','false');
let openFromPointer=event=>{
if(event.button!==undefined && event.button!==0) return;
event.preventDefault();
select.focus({preventScroll:true});
open(select);
};
select.addEventListener('mousedown',openFromPointer);
// 터치 기기는 touchend 뒤 click에서 기본 목록을 연다. touchend를 막으면 기본 목록이 뜨지 않는다.
select.addEventListener('touchend',openFromPointer,{passive:false});
select.addEventListener('keydown',event=>{
if(['ArrowDown','ArrowUp',' ','Enter','F4'].includes(event.key)){
event.preventDefault();
event.stopPropagation();
open(select);
}
});
}

global.CDSSelectPicker={register,open,close,isOpen,refresh:render,_readOptions:readOptions};
})(window);
