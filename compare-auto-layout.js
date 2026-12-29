(function(global){
'use strict';
/*
여러 장 보기(모델비교·종합분석·예측경향 달력)의 '자동' 배치.
이미지 비율과 화면(뷰어) 크기를 보고, 순서를 바꾸지 않은 채 줄을 나눈다.
한 줄의 이미지는 높이를 맞춰 화면 폭을 채우고, 모든 줄이 화면에 들어가도록 줄이면서
이미지가 가장 크게 보이는(보이는 면적이 가장 넓은) 줄 나눔을 고른다.
- 가로로 긴 이미지(겨울철 3패널 가로 합성도 등)는 자연스럽게 한 줄을 혼자 차지하고 나머지는 다음 줄로 간다.
- 원본보다 크게 늘리지 않는다.
- PC의 '화면에 맞춤' + '자동'일 때만 쓴다(휴대폰, 직접 고른 레이아웃, 원본 크기는 기존 방식).
*/
const EXHAUSTIVE_LIMIT=12;  // 이 개수까지는 모든 줄 나눔을 따져 본다(2^11=2048가지).
const MIN_TARGET_HEIGHT=60;
const WIDE_RATIO=1.8;            // 가운데 비율의 이만큼 이상이면 '가로로 긴' 이미지
const WIDE_SHARE_PENALTY=0.85;
const ROW_BALANCE_POWER=0.5;      // 줄 높이 차이를 얼마나 싫어할지(0이면 무시)
const PAIRED_BONUS=1.15;          // 가로로 긴 이미지 한 장 + 일반 이미지가 줄마다 같은 구성으로 놓일 때 점수 비율

// 줄 나눔 후보: 각 줄의 시작 번호 목록.
function* allPartitions(n){
const total=1<<(n-1);
for(let mask=0;mask<total;mask++){
let starts=[0];
for(let i=1;i<n;i++) if(mask & (1<<(i-1))) starts.push(i);
yield starts;
}
}

// 항목이 많으면 목표 줄 높이를 바꿔 가며 앞에서부터 채우는 후보만 본다.
function greedyPartitions(items,{width,height,gap}){
let seen=new Set();
let out=[];
let maxTarget=Math.max(MIN_TARGET_HEIGHT+1,height);
for(let step=0;step<=48;step++){
let target=MIN_TARGET_HEIGHT*Math.pow(maxTarget/MIN_TARGET_HEIGHT,step/48);
let starts=[0];
let rowWidth=0;
items.forEach((item,index)=>{
let itemWidth=item.aspect*target+item.extraW;
let next=rowWidth+(rowWidth?gap:0)+itemWidth;
if(rowWidth && next>width && (next-width)>(width-rowWidth)){
starts.push(index);
rowWidth=itemWidth;
}
else rowWidth=next;
});
let key=starts.join(',');
if(!seen.has(key)){seen.add(key);out.push(starts);}
}
return out;
}

// 가로로 긴 이미지: 비율이 뚜렷이 두 무리로 갈릴 때(가장 큰 틈이 WIDE_RATIO배 이상) 위쪽 무리.
// 비율이 고르게 퍼져 있으면 아무것도 '가로로 긴' 것으로 보지 않는다.
function wideFlags(items){
let sorted=items.map(item=>item.aspect).sort((a,b)=>a-b);
let cut=Infinity,jump=WIDE_RATIO;
for(let i=1;i<sorted.length;i++){
if(sorted[i]/sorted[i-1]>=jump){jump=sorted[i]/sorted[i-1];cut=sorted[i];}
}
return items.map(item=>item.aspect>=cut);
}

// 줄마다 '가로로 긴 이미지 한 장 + 일반 이미지 같은 수'인 배치인지(예: 합성도2+일반2 → 3+1 / 3+1).
function isPairedRows(rows,wide){
if(rows.length<2) return false;
let size=rows[0].indices.length;
return size>=2 && rows.every(row=>row.indices.length===size && row.indices.filter(i=>wide[i]).length===1);
}

// 가로로 긴 이미지가 2장 이상이고 일반 이미지가 그만큼 이상이면, 순서를 바꿔 줄마다 한 장씩 짝지은 후보를 만든다.
// 각 종류 안의 순서는 그대로 두고, 일반 이미지는 앞줄부터 고르게 나눈다.
function pairedCandidates(items){
let wide=wideFlags(items);
let wides=[],narrows=[];
items.forEach((_,i)=>(wide[i]?wides:narrows).push(i));
let rowCount=wides.length;
if(rowCount<2 || narrows.length<rowCount || narrows.length%rowCount) return [];
let per=narrows.length/rowCount;
let wideFirst=wides[0]<narrows[0];
let order=[],starts=[];
for(let r=0;r<rowCount;r++){
starts.push(order.length);
let chunk=narrows.slice(r*per,(r+1)*per);
order.push(...(wideFirst?[wides[r],...chunk]:[...chunk,wides[r]]));
}
return [{starts,order}];
}

function evaluate(items,starts,{width,height,gap,contain},order=null){
let rows=[];
let at=position=>order?order[position]:position;
for(let r=0;r<starts.length;r++){
let indices=[];
for(let i=starts[r];i<(starts[r+1] ?? items.length);i++) indices.push(at(i));
let aspect=indices.reduce((sum,i)=>sum+items[i].aspect,0);
let fixed=indices.reduce((sum,i)=>sum+items[i].extraW,0)+gap*(indices.length-1);
let fill=(width-fixed)/aspect;
if(!(fill>0)) return null;
let cap=Math.min(...indices.map(i=>items[i].maxHeight || Infinity));
let content=Math.min(fill,cap);
let extra=Math.max(...indices.map(i=>items[i].extraH));
rows.push({indices,content,extra,aspect});
}
let gaps=gap*(rows.length-1);
let natural=rows.reduce((sum,row)=>sum+row.content,0);
let fixedHeight=rows.reduce((sum,row)=>sum+row.extra,0)+gaps;
let scale=contain?Math.min(1,(height-fixedHeight)/natural):1;
if(!(scale>0)) return null;
let area=rows.reduce((sum,row)=>sum+row.aspect*Math.pow(row.content*scale,2),0);
// 줄마다 높이가 크게 다르면(한 줄은 빽빽, 한 줄은 큼직) 보기 불편하므로 고른 높이를 선호한다.
let heights=rows.map(row=>row.content);
area*=Math.pow(Math.min(...heights)/Math.max(...heights),ROW_BALANCE_POWER);
// 가로로 긴 합성도와 일반 이미지가 줄마다 같은 구성(3+1 / 3+1)이면 정돈돼 보이므로 선호한다.
if(isPairedRows(rows,wideFlags(items))) area*=PAIRED_BONUS;
else{
// 다른 것보다 훨씬 가로로 긴 이미지(겨울철 3패널 가로 합성도 등)는 한 줄을 혼자 쓰는 쪽을 조금 더 선호한다.
let aspects=items.map(item=>item.aspect).sort((a,b)=>a-b);
let median=aspects[Math.floor(aspects.length/2)];
for(let row of rows){
if(row.indices.length>1 && row.indices.some(i=>items[i].aspect>=median*WIDE_RATIO)) area*=WIDE_SHARE_PENALTY;
}
}
let result={rows:rows.map(row=>({indices:row.indices,height:row.content*scale})),scale,area};
if(order) result.order=order.slice();
return result;
}

// 줄 수 k마다 줄별 비율 합이 가장 고르게 되도록 나눈다(가장 큰 줄 합을 최소로, 순서 유지).
function balancedPartitions(items){
let n=items.length;
let prefix=[0];
items.forEach(item=>prefix.push(prefix.at(-1)+item.aspect));
let sum=(i,j)=>prefix[j]-prefix[i];
let out=[];
for(let k=2;k<=n;k++){
// cost[j][m]: 앞 j개를 m줄로 나눴을 때 가장 큰 줄 합, cut[j][m]: 마지막 줄 시작
let cost=Array.from({length:n+1},()=>new Array(k+1).fill(Infinity));
let cut=Array.from({length:n+1},()=>new Array(k+1).fill(0));
cost[0][0]=0;
for(let m=1;m<=k;m++){
for(let j=m;j<=n;j++){
for(let i=m-1;i<j;i++){
let value=Math.max(cost[i][m-1],sum(i,j));
if(value<cost[j][m]){cost[j][m]=value;cut[j][m]=i;}
}
}
}
let starts=[];
for(let j=n,m=k;m>0;m--){starts.unshift(cut[j][m]);j=cut[j][m];}
out.push(starts);
}
return out;
}

/*
items: [{aspect: 내용 가로/세로, maxHeight: 늘리지 않을 최대 내용 높이, extraW/extraH: 테두리·안내문 등 고정 크기}]
options: {width, height, gap, contain: 모든 줄을 화면 높이에 맞출지}
결과: {rows:[{indices, height(내용 높이)}], scale, area}
*/
function plan(items,options){
let n=items.length;
if(!n) return {rows:[],scale:1,area:0};
let partitions=n<=EXHAUSTIVE_LIMIT?allPartitions(n):
[[0],...balancedPartitions(items),...greedyPartitions(items,options)];
let candidates=function*(){
for(let starts of partitions) yield {starts,order:null};
yield* pairedCandidates(items);
};
let best=null;
for(let {starts,order} of candidates()){
let result=evaluate(items,starts,options,order);
if(!result) continue;
// 면적이 거의 같으면 줄이 적은 쪽(덜 쪼개진 배치)을 고른다.
if(!best || result.area>best.area*1.0001 ||
(result.area>best.area*0.9999 && result.rows.length<best.rows.length)) best=result;
}
return best || evaluate(items,items.map((_,i)=>i),options);
}

/* ---------- 화면에 적용 ---------- */

const ITEM_CHROME=6;      // 칸 안쪽 여백(2px×2) + 테두리(1px×2)
const STACK_GAP=3;        // 한 칸 안 이미지 사이 간격
const GAP=2;              // 칸 사이 간격
const BOTTOM_SPACE=0;     // 맨 아래 줄 밑 추가 여백(줄 아래 간격·안쪽 여백만으로 위쪽과 비슷하게 남는다)
const PLACEHOLDER_ASPECT=4/3;
let frame=0;

function isEnabled(root){
return root?.classList.contains('compare-images') && root.classList.contains('fit-screen') &&
typeof compareLayoutMode!=='undefined' && compareLayoutMode==='auto' &&
!(typeof usesMobileCompareLayout==='function' && usesMobileCompareLayout());
}

function clear(root){
if(!root) return;
root.classList.remove('justified-layout');
root.style.removeProperty('width');root.style.removeProperty('max-width');
root.querySelectorAll(':scope > .compare-row-break').forEach(el=>el.remove());
root.querySelectorAll(':scope > .compare-image-item').forEach(item=>{
item.style.removeProperty('width');item.style.removeProperty('height');item.style.removeProperty('order');
item.classList.remove('justified-placeholder');
item.querySelectorAll('img').forEach(img=>{img.style.removeProperty('width');img.style.removeProperty('height');img.style.removeProperty('filter');});
});
}

function measure(item){
let images=[...item.querySelectorAll('.compare-image-stack img')].filter(img=>img.naturalWidth && img.naturalHeight);
let notice=[...item.children].filter(el=>!el.matches('.compare-image-stack,.compare-placeholder'))
.reduce((sum,el)=>sum+el.getBoundingClientRect().height,0);
let warn=item.querySelector('.compare-inline-warning')?.getBoundingClientRect().height || 0;
// 빈 칸의 안내문은 칸 안(내용 높이)에 넣는다. 배치 전 좁은 칸에서 잰 안내문 높이를 더하면
// 같은 줄 이미지 전체가 그만큼 낮아져 좌우 여백이 생긴다.
if(!images.length){
return {aspect:PLACEHOLDER_ASPECT,maxHeight:420,extraW:ITEM_CHROME,extraH:ITEM_CHROME,images,placeholder:true};
}
return {
aspect:images.reduce((sum,img)=>sum+img.naturalWidth/img.naturalHeight,0),
maxHeight:Math.min(...images.map(img=>img.naturalHeight)),
extraW:ITEM_CHROME+STACK_GAP*(images.length-1),
extraH:ITEM_CHROME+notice+warn,
images
};
}

// 이미지가 없는 안내 칸(예측시간 미지원 등)은 옆 이미지들과 같은 모양·크기로 둔다.
// 4:3·최대 높이 고정이면 같은 줄의 진짜 이미지까지 그 높이로 줄어든다.
function fitPlaceholders(measured){
let aspects=measured.filter(info=>!info.placeholder).map(info=>info.aspect).sort((a,b)=>a-b);
if(!aspects.length) return measured;
let aspect=aspects[Math.floor((aspects.length-1)/2)];
let maxHeight=Math.max(...measured.filter(info=>!info.placeholder).map(info=>info.maxHeight));
return measured.map(info=>info.placeholder?{...info,aspect,maxHeight}:info);
}

// 높이가 조금만 다른 그림(기상청 KIM 661과 ECMWF 652, 714와 자체 생산 715 등)은 같은 높이로 본다. 낮은 쪽에
// 맞춰 1%만 줄여도 글자와 선이 다시 계산돼 그 그림만 흐려진다. 원본 크기로 보일 때는 각자 제 크기 그대로 두고,
// 줄일 때는 같은 비율로 줄인다. 가장 높은 그림이 더 쓰는 높이(over)는 배치를 고를 때 미리 뺀다.
const SAME_HEIGHT=12;
function shareHeights(measured){
let heights=measured.flatMap(info=>(info.images || []).map(img=>img.naturalHeight));
return measured.map(info=>{
if(info.placeholder || !info.images?.length) return info;
let base=img=>Math.min(...heights.filter(height=>height<=img.naturalHeight && img.naturalHeight-height<=SAME_HEIGHT));
let over=Math.max(...info.images.map(img=>img.naturalHeight-base(img)));
return {...info,
over,
extraH:info.extraH+over,
aspect:info.images.reduce((sum,img)=>sum+img.naturalWidth/base(img),0),
maxHeight:Math.min(...info.images.map(base)),
bases:info.images.map(base)
};
});
}

// 화면 크기: 원본 그대로거나, 같은 비율로 줄여 화소 단위로 맞춘 크기(소수점 크기는 가장자리를 더 흐린다).
function imageSize(img,base,content){
let ratio=content/base;
return Math.abs(content-base)<.01?[img.naturalWidth,img.naturalHeight]:
[Math.floor(img.naturalWidth*ratio),Math.floor(img.naturalHeight*ratio)];
}

// 줄여 보이는 그림은 선과 글자가 옅어지므로 약하게 선명 처리한다. 다른 사이트 그림이라 화소를 읽을 수는 없어
// SVG 필터를 건다(화면 화소에 적용되고 원본·저장 이미지는 그대로다).
const SHARPEN_ID='cdsChartSharpen';
const SHARPEN_BELOW=.99;
const SHARPEN=.18;
function sharpens(img,width){
return width*(global.devicePixelRatio || 1)<img.naturalWidth*SHARPEN_BELOW;
}
function addSharpenFilter(){
if(document.getElementById(SHARPEN_ID)) return;
let side=-SHARPEN,center=1+4*SHARPEN;
let box=document.createElement('div');
box.innerHTML=`<svg width="0" height="0" aria-hidden="true" style="position:absolute"><filter id="${SHARPEN_ID}" x="0" y="0" width="1" height="1" color-interpolation-filters="sRGB"><feConvolveMatrix order="3" kernelMatrix="0 ${side} 0 ${side} ${center} ${side} 0 ${side} 0" edgeMode="duplicate" preserveAlpha="true"/></filter></svg>`;
document.body.append(box.firstChild);
}

// 상하 맞춤: 고른 줄 나눔 그대로 줄 높이를 늘려 화면 높이를 채운다(원본보다 크게는 안 늘림).
function fillHeight(items,result,{height,gap}){
let rows=result.rows.map(row=>({
height:row.height,
extra:Math.max(...row.indices.map(i=>items[i].extraH)),
cap:Math.min(...row.indices.map(i=>items[i].maxHeight || Infinity))
}));
let content=rows.reduce((sum,row)=>sum+row.height,0);
let available=height-rows.reduce((sum,row)=>sum+row.extra,0)-gap*(rows.length-1);
if(!(content>0) || !(available>0)) return result;
let factor=Math.min(available/content,...rows.map(row=>row.cap/row.height));
if(!(factor>1.0001)) return result;
return {...result,rows:result.rows.map(row=>({...row,height:row.height*factor}))};
}

function widestRow(items,result,gap){
return Math.max(...result.rows.map(row=>
row.indices.reduce((sum,i)=>sum+items[i].aspect*row.height+items[i].extraW,0)+gap*(row.indices.length-1)));
}

let scrollbarSize=null;
function getScrollbarSize(){
if(scrollbarSize===null && typeof document!=='undefined' && document.body){
let probe=document.createElement('div');
probe.style.cssText='position:absolute;top:-9999px;width:100px;height:100px;overflow:scroll;';
document.body.appendChild(probe);
scrollbarSize=probe.offsetHeight-probe.clientHeight;
probe.remove();
}
return scrollbarSize || 0;
}

function apply(){
let root=document.getElementById('chartImages');
if(!isEnabled(root)){clear(root);return null;}
let items=[...root.querySelectorAll(':scope > .compare-image-item')];
if(!items.length){clear(root);return null;}
clear(root);
root.classList.add('justified-layout');
let viewer=root.closest('.viewer-wrap');
let style=getComputedStyle(root);
let width=root.clientWidth-parseFloat(style.paddingLeft||0)-parseFloat(style.paddingRight||0)-1;
// 높이: 뷰어 안쪽 여백 + 줄마다 붙는 아래 간격(GAP, 마지막 줄 포함)만 뺀다.
// (예전에는 24px를 고정으로 빼서 아래쪽에만 20px 넘게 비었다.)
let viewerStyle=viewer?getComputedStyle(viewer):null;
let viewerPad=viewerStyle?parseFloat(viewerStyle.paddingTop||0)+parseFloat(viewerStyle.paddingBottom||0):0;
let height=Math.max(160,(viewer?.clientHeight || global.innerHeight)-viewerPad-GAP-BOTTOM_SPACE);
// 줄 나눔은 언제나 '화면 안에 다 들어올 때 가장 크게 보이는' 기준으로 고른다.
// 맞춤 방향과 연동한다.
// - 자동: 고른 배치 그대로(스크롤바 없이 화면 안에 전부). 폭·높이 중 먼저 차는 쪽에 맞춘다.
// - 좌우: 높이에 막혀 폭이 남으면 같은 줄 나눔으로 폭을 채운다(세로 스크롤).
// - 상하: 폭에 막혀 아래가 남으면 같은 줄 나눔으로 높이를 채운다(가로 스크롤).
let axis=(global.CDSViewerFit && global.CDSViewerFit.axis) || 'auto';
let measured=fitPlaceholders(shareHeights(items.map(measure)));
let result=plan(measured,{width,height,gap:GAP,contain:true});
if(!result) return null;
if(axis==='width' && result.scale<1){
let positions=[],flat=result.rows.flatMap(row=>row.indices);
result.rows.forEach(row=>positions.push(flat.indexOf(row.indices[0])));
result=evaluate(measured,positions,{width,height,gap:GAP,contain:false},result.order || null) || result;
}
else if(axis==='height'){
let filled=fillHeight(measured,result,{height,gap:GAP});
// 폭이 넘쳐 가로 스크롤바가 생기면 그만큼 높이를 덜 써서 세로 스크롤까지 생기지 않게 한다.
if(widestRow(measured,filled,GAP)>width) filled=fillHeight(measured,result,{height:height-getScrollbarSize(),gap:GAP});
result=filled;
let widest=widestRow(measured,result,GAP);
if(widest>width){
let pad=parseFloat(style.paddingLeft||0)+parseFloat(style.paddingRight||0);
root.style.setProperty('width',Math.ceil(widest+pad+1)+'px','important');
root.style.setProperty('max-width','none','important');
}
}
// 짝지은 배치는 DOM은 그대로 두고 flex order로만 보이는 순서를 바꾼다(이미지를 옮기면 다시 그려져 깜빡인다).
let position=0;
result.rows.forEach((row,rowIndex)=>{
row.indices.forEach(index=>{
let item=items[index];
if(result.order) item.style.setProperty('order',String(2*position));
position++;
let info=measured[index];
let content=row.height;
item.classList.toggle('justified-placeholder',!!info.placeholder);
item.style.setProperty('width',(info.aspect*content+info.extraW)+'px','important');
let sizes=info.images.map((img,i)=>imageSize(img,info.bases[i],content));
item.style.setProperty('height',(Math.max(content,...sizes.map(size=>size[1]))+info.extraH-(info.over || 0))+'px','important');
info.images.forEach((img,i)=>{
img.style.setProperty('width',sizes[i][0]+'px','important');
img.style.setProperty('height',sizes[i][1]+'px','important');
if(sharpens(img,sizes[i][0])){addSharpenFilter();img.style.setProperty('filter',`url(#${SHARPEN_ID})`);}
});
});
if(rowIndex<result.rows.length-1){
let last=items[row.indices.at(-1)];
let rowBreak=document.createElement('div');
rowBreak.className='compare-row-break';
rowBreak.setAttribute('aria-hidden','true');
if(result.order) rowBreak.style.order=String(2*position-1);
last.after(rowBreak);
}
});
return result;
}

function schedule(){
cancelAnimationFrame(frame);
frame=requestAnimationFrame(()=>apply());
}

if(typeof document!=='undefined' && typeof ResizeObserver!=='undefined'){
let start=()=>{
let viewer=document.querySelector('.viewer-wrap');
if(viewer) new ResizeObserver(schedule).observe(viewer);
};
if(document.readyState==='loading') document.addEventListener('DOMContentLoaded',start);
else start();
}

global.CDSCompareAutoLayout={plan,evaluate,fitPlaceholders,shareHeights,imageSize,sharpens,fillHeight,apply,schedule,clear,isEnabled};
})(typeof window!=='undefined'?window:globalThis);
