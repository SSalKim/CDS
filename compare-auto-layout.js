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
const ROW_BALANCE_POWER=0.5;      // 줄 높이 차이를 얼마나 싫어할지(0이면 무시)    // 가로로 긴 이미지가 다른 이미지와 한 줄을 나눌 때 점수 비율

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

function evaluate(items,starts,{width,height,gap,contain}){
let rows=[];
for(let r=0;r<starts.length;r++){
let indices=[];
for(let i=starts[r];i<(starts[r+1] ?? items.length);i++) indices.push(i);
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
// 다른 것보다 훨씬 가로로 긴 이미지(겨울철 3패널 가로 합성도 등)는 한 줄을 혼자 쓰는 쪽을 조금 더 선호한다.
let aspects=items.map(item=>item.aspect).sort((a,b)=>a-b);
let median=aspects[Math.floor(aspects.length/2)];
for(let row of rows){
if(row.indices.length>1 && row.indices.some(i=>items[i].aspect>=median*WIDE_RATIO)) area*=WIDE_SHARE_PENALTY;
}
return {rows:rows.map(row=>({indices:row.indices,height:row.content*scale})),scale,area};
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
let candidates=n<=EXHAUSTIVE_LIMIT?allPartitions(n):
[[0],...balancedPartitions(items),...greedyPartitions(items,options)];
let best=null;
for(let starts of candidates){
let result=evaluate(items,starts,options);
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
root.querySelectorAll(':scope > .compare-row-break').forEach(el=>el.remove());
root.querySelectorAll(':scope > .compare-image-item').forEach(item=>{
item.style.removeProperty('width');item.style.removeProperty('height');
item.querySelectorAll('img').forEach(img=>{img.style.removeProperty('width');img.style.removeProperty('height');});
});
}

function measure(item){
let images=[...item.querySelectorAll('.compare-image-stack img')].filter(img=>img.naturalWidth && img.naturalHeight);
let notice=[...item.children].filter(el=>!el.matches('.compare-image-stack,.compare-placeholder'))
.reduce((sum,el)=>sum+el.getBoundingClientRect().height,0);
let warn=item.querySelector('.compare-inline-warning')?.getBoundingClientRect().height || 0;
if(!images.length){
return {aspect:PLACEHOLDER_ASPECT,maxHeight:420,extraW:ITEM_CHROME,extraH:ITEM_CHROME+notice,images,placeholder:true};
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
let height=Math.max(160,(viewer?.clientHeight || global.innerHeight)-24);
// 줄 나눔은 언제나 '화면 안에 다 들어올 때 가장 크게 보이는' 기준으로 고른다.
// 맞춤 방향이 좌우면 고른 줄을 화면 폭에 꽉 채우고(세로 스크롤 허용), 상하면 화면 높이에 맞춰 줄인다.
let fillWidth=!!(global.CDSViewerFit && global.CDSViewerFit.axis==='width');
let measured=fitPlaceholders(items.map(measure));
let result=plan(measured,{width,height,gap:GAP,contain:true});
if(!result) return null;
if(fillWidth && result.scale<1){
result=evaluate(measured,result.rows.map(row=>row.indices[0]),{width,height,gap:GAP,contain:false}) || result;
}
result.rows.forEach((row,rowIndex)=>{
row.indices.forEach(index=>{
let item=items[index];
let info=measured[index];
let content=row.height;
item.style.setProperty('width',(info.aspect*content+info.extraW)+'px','important');
item.style.setProperty('height',(content+info.extraH)+'px','important');
info.images.forEach(img=>{
img.style.setProperty('height',content+'px','important');
img.style.setProperty('width',(content*img.naturalWidth/img.naturalHeight)+'px','important');
});
});
if(rowIndex<result.rows.length-1){
let last=items[row.indices.at(-1)];
let rowBreak=document.createElement('div');
rowBreak.className='compare-row-break';
rowBreak.setAttribute('aria-hidden','true');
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

global.CDSCompareAutoLayout={plan,evaluate,fitPlaceholders,apply,schedule,clear,isEnabled};
})(typeof window!=='undefined'?window:globalThis);
