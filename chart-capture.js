(function(global){
'use strict';
// 캡처 창에서 미리보기 그림을 뺀 높이(style.css .capture-preview와 같은 값)
const CAPTURE_CHROME=200;
function iconButton(icon,label){
const button=document.createElement('button');
button.type='button';button.className='viewer-icon-button';button.title=label;button.setAttribute('aria-label',label);
button.append(CDSViewerIcons(icon));return button;
}
function rowsFor(items){
const rows=[];
for(const item of items){
let row=rows.at(-1);
if(!row || item.left<=row.at(-1).left+1){row=[];rows.push(row);}
row.push(item);
}
return rows;
}
function packRows(rows,gap=3){
let y=0;const placements=[];
// 격자(마지막 줄만 덜 찬 경우 포함)면 열을 맞춘다. 아니면(비율 기반 자동 배치) 줄마다 따로 채우고 가운데 정렬한다.
const full=rows[0]?.length||0;
const sameLength=rows.every((row,index)=>index<rows.length-1?row.length===full:row.length<=full);
const widths=Array.from({length:Math.max(0,...rows.map(row=>row.length))},(_,index)=>Math.max(...rows.map(row=>row[index]?.width||0)));
const rowWidth=row=>sameLength?widths.reduce((total,width)=>total+width+gap,0)-(widths.length?gap:0):
row.reduce((total,item)=>total+item.width+gap,0)-(row.length?gap:0);
const totalWidth=Math.max(0,...rows.map(rowWidth));
for(const row of rows){
let x=sameLength?0:Math.round((totalWidth-rowWidth(row))/2);const height=Math.max(...row.map(item=>item.height));
for(const [index,item] of row.entries()){
const cell=sameLength?widths[index]:item.width;
placements.push({...item,x:x+Math.round((cell-item.width)/2),y:y+(item.align==='top'?0:Math.round((height-item.height)/2))});x+=cell+gap;
}
y+=height+gap;
}
return {width:totalWidth,height:Math.max(0,y-gap),placements};
}
function snapshot(root){
let cells=[...root.children].filter(el=>el.matches('.compare-image-item,.single-image-item'));
if(!cells.length) cells=[root];
return cells.map(cell=>({left:cell.getBoundingClientRect().left,align:cell.matches('.compare-top-aligned,.has-winter-product-notice')?'top':'center',
images:[...cell.querySelectorAll('img')].filter(img=>img.complete && img.naturalWidth && img.getBoundingClientRect().width>0)
.map(img=>({url:img.dataset?.stackedSrc||img.currentSrc||img.src,left:img.getBoundingClientRect().left,align:getComputedStyle(img.parentElement).alignItems==='flex-start'?'top':'center',
lenses:global.CDSChartMagnifier?.lensSpecs?.(img)||[]})),
message:cell.querySelector('.compare-placeholder')?.textContent || ''}));
}
async function bitmap(url,signal){
const proxy=new URL('/chart-image',global.CDS_USAGE_CONFIG?.endpoint || 'https://cds-usage-analytics.kwj1407.workers.dev');
proxy.searchParams.set('url',url);
// 로그인해야 열리는 그림은 다른 서버를 거치지 않는다.
const own=!!global.CDSPublicCharts?.isPrivateImageUrl?.(url);
for(const candidate of own?[url]:[url,proxy.href]){
try{
const response=await fetch(candidate,{mode:'cors',credentials:own?'include':'omit',signal:AbortSignal.any([signal,AbortSignal.timeout(20000)])});
if(!response.ok) continue;
const blob=await response.blob();
return await createImageBitmap(blob);
}catch(error){if(signal.aborted)throw error;}
}
throw new Error('원본 이미지를 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.');
}
// 고정된 돋보기를 원본 해상도로 그린다. 화면에서 보던 것과 같은 영역을 같은 배율로 확대한다.
function drawLenses(ctx,image,x,y){
for(const lens of image.lenses||[]){
const diameter=Math.max(8,Math.round(lens.diameter*image.width));
const cx=x+lens.fx*image.width,cy=y+lens.fy*image.height;
const sourceSize=diameter/lens.zoom;
const border=Math.max(2,Math.round(diameter/95));
ctx.save();
ctx.beginPath();ctx.arc(cx,cy,diameter/2,0,Math.PI*2);ctx.closePath();
ctx.fillStyle='#fff';ctx.fill();ctx.clip();
ctx.drawImage(image.source,lens.fx*image.width-sourceSize/2,lens.fy*image.height-sourceSize/2,sourceSize,sourceSize,
cx-diameter/2,cy-diameter/2,diameter,diameter);
ctx.restore();
ctx.save();
ctx.beginPath();ctx.arc(cx,cy,diameter/2-border/2,0,Math.PI*2);
ctx.lineWidth=border;ctx.strokeStyle='#d97706';ctx.stroke();
ctx.restore();
}
}
function hasLenses(cells){return cells.some(cell=>cell.images.some(image=>image.lenses?.length));}
function withoutLenses(cells){return cells.map(cell=>({...cell,images:cell.images.map(image=>({...image,lenses:[]}))}));}
async function compose(cells,signal){
const resources=[];
try{
const prepared=[];
for(const cell of cells){
const images=[];
for(const image of cell.images){
const source=await bitmap(image.url,signal);resources.push(source);
images.push({...image,width:source.width,height:source.height,source});
}
const block=images.length?packRows(rowsFor(images)):null;
prepared.push({...cell,block});
}
const exemplar=prepared.find(cell=>cell.block)?.block;
if(!exemplar)throw new Error('캡처할 일기도 이미지가 없습니다.');
const layout=packRows(rowsFor(prepared.map(cell=>({...cell,width:cell.block?.width||exemplar.width,height:cell.block?.height||exemplar.height}))));
if(layout.width>32760 || layout.height>32760 || layout.width*layout.height>100000000)
throw new Error('원본 이미지의 합성 크기가 너무 큽니다. 비교 모델 수를 줄여 주세요.');
const canvas=document.createElement('canvas');canvas.width=layout.width;canvas.height=layout.height;
const ctx=canvas.getContext('2d');ctx.fillStyle='white';ctx.fillRect(0,0,canvas.width,canvas.height);
for(const cell of layout.placements){
if(cell.block){
for(const image of cell.block.placements)ctx.drawImage(image.source,cell.x+image.x,cell.y+image.y);
for(const image of cell.block.placements)drawLenses(ctx,image,cell.x+image.x,cell.y+image.y);
}
else{
ctx.fillStyle='#f1f5f9';ctx.fillRect(cell.x,cell.y,cell.width,cell.height);
ctx.fillStyle='#64748b';ctx.font='14px sans-serif';ctx.textAlign='center';
(cell.message||'이미지 없음').split('\n').slice(0,6).forEach((line,index)=>ctx.fillText(line,cell.x+cell.width/2,cell.y+cell.height/2+index*22,cell.width-32));
}
}
const blob=await new Promise((resolve,reject)=>canvas.toBlob(value=>value?resolve(value):reject(new Error('이미지 저장에 실패했습니다.')),'image/png'));
canvas.width=canvas.height=0;
return blob;
}finally{resources.forEach(resource=>resource.close());}
}
async function captureCharts(){
const root=document.getElementById('chartImages');
const cells=snapshot(root);stopCompareAnimation();
const dialog=document.createElement('dialog');dialog.className='selection-confirmation chart-capture-dialog';dialog.setAttribute('aria-label','일기도 캡처');
const status=document.createElement('p');status.className='capture-status';status.setAttribute('role','status');status.textContent='캡처 이미지를 준비하고 있습니다.';
const preview=document.createElement('div');preview.className='capture-preview';
const actions=document.createElement('div');actions.className='selection-confirmation-actions';
const copy=iconButton('Copy','이미지 복사'),download=iconButton('Download','PNG 다운로드'),close=iconButton('X','닫기');
copy.disabled=download.disabled=true;actions.append(copy,download,close);dialog.append(status,preview,actions);
// 고정된 돋보기가 있으면 포함 여부를 고를 수 있다(기본: 포함).
let includeLenses=hasLenses(cells),lensToggle=null;
if(includeLenses){
const label=document.createElement('label');label.className='capture-lens-toggle';
lensToggle=document.createElement('input');lensToggle.type='checkbox';lensToggle.checked=true;
label.append(lensToggle,document.createTextNode(' 돋보기 포함'));actions.prepend(label);
}
// 창 폭은 미리보기 그림의 비율에 맞춘다: 높이가 화면에 들어오는 크기로 보여 줄 때의 폭(+좌우 여백).
const dialogWidth=()=>{
const image=preview.querySelector('img');
if(!image?.naturalHeight)return 480;
const height=Math.max(160,innerHeight-CAPTURE_CHROME);
return Math.max(480,Math.ceil(image.naturalWidth*Math.min(1,height/image.naturalHeight))+50);
};
const controller=new AbortController();let objectUrl='',blob=null,closed=false;const built=new Map();
const modal=openViewerDialog(dialog,{maxWidth:dialogWidth,onClose:()=>{closed=true;controller.abort();if(objectUrl)URL.revokeObjectURL(objectUrl);}});
close.onclick=()=>modal.close(false);
copy.onclick=async()=>{
try{await navigator.clipboard.write([new ClipboardItem({'image/png':blob})]);status.textContent='이미지를 복사했습니다.';}
catch{status.textContent='복사 권한이 없거나 지원되지 않는 브라우저입니다. 다운로드를 이용해 주세요.';}
};
download.onclick=()=>{
const a=document.createElement('a');a.href=objectUrl;
a.download='CDS-'+new Date().toISOString().replace(/[:.]/g,'-')+'.png';a.click();
};
let buildToken=0;
async function build(withLenses){
const token=++buildToken;
copy.disabled=download.disabled=true;if(lensToggle)lensToggle.disabled=true;
status.textContent='캡처 이미지를 준비하고 있습니다.';
try{
let result=built.get(withLenses);
if(!result){
result=await compose(withLenses?cells:withoutLenses(cells),controller.signal);
built.set(withLenses,result);
}
if(closed||token!==buildToken)return;
blob=result;
if(objectUrl)URL.revokeObjectURL(objectUrl);
objectUrl=URL.createObjectURL(blob);const image=new Image();image.alt='합성된 일기도';image.src=objectUrl;
await image.decode();if(closed||token!==buildToken)return;
preview.replaceChildren(image);status.textContent=`${image.naturalWidth} × ${image.naturalHeight} px`;
download.disabled=false;copy.disabled=!navigator.clipboard?.write || !global.ClipboardItem;modal.position();
}catch(error){if(!closed&&token===buildToken){status.textContent=error.message;modal.position();}}
finally{if(lensToggle&&token===buildToken)lensToggle.disabled=false;}
}
if(lensToggle)lensToggle.onchange=()=>void build(lensToggle.checked);
await build(includeLenses);
}
global.CDSChartCapture={packRows,rowsFor,compose,drawLenses,capture: captureCharts,button:()=>{
const button=iconButton('Camera','일기도 캡처');button.onclick=()=>void captureCharts();return button;
}};
})(window);
