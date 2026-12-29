(function(global){

// 차트 URL은 data.kma.go.kr 기준으로 만들지만 이미지는 dmdw에서 먼저 불러온다. dmdw는 같은
// 파일을 약 0.15초에 내주고 없는 차트는 바로 404로 답하는데, data.kma.go.kr은 최근에 아무도
// 받지 않은 차트에 몇 초가 걸린다. data.kma.go.kr은 예비로 남겨 둔다.
const DEFAULT_CHART_BASE_URL='https://data.kma.go.kr/CHT';
const DEFAULT_CHART_PRIMARY_BASE_URL='https://dmdw.kma.go.kr/map/data/CHT';
const DEFAULT_CHART_BACKUP_BASE_URLS=[
DEFAULT_CHART_BASE_URL
];
const DEFAULT_CHART_BASE_URLS=[
DEFAULT_CHART_PRIMARY_BASE_URL,
...DEFAULT_CHART_BACKUP_BASE_URLS
];

function getChartBaseUrls(){
return [...DEFAULT_CHART_BASE_URLS];
}

function splitChartUrl(url){

if(typeof url!=='string' || !url){
return null;
}

try{
let parsed=new URL(url,typeof window!=='undefined'?window.location.href:undefined);
let roots=[
{host:'dmdw.kma.go.kr',path:'/map/data/CHT/'},
{host:'data.kma.go.kr',path:'/CHT/'},
// 예전 AFSO URL은 AFSO에 요청하지 않고 현재 소스로 바꾼다.
{host:'afso.kma.go.kr',path:'/data/CHT/'}
];
let matched=roots.find(root=>
parsed.hostname===root.host && parsed.pathname.startsWith(root.path)
);

if(!matched){
return null;
}

return {
relativePath:parsed.pathname.slice(matched.path.length),
search:parsed.search || '',
hash:parsed.hash || ''
};
}
catch(e){
return null;
}

}

function getChartUrlCandidates(url){

let parts=splitChartUrl(url);

if(!parts){
return [url];
}

let candidates=DEFAULT_CHART_BASE_URLS.map(base=>
`${base}/${parts.relativePath}${parts.search}${parts.hash}`
);

return [...new Set(candidates)];
}


function normalizePatternList(pattern){

if(!pattern){
return [];
}

return Array.isArray(pattern)
?pattern
:[pattern];

}


function isWinterSeasonRunDate(runUTC){

if(!(runUTC instanceof Date) || Number.isNaN(runUTC.getTime())){
return false;
}

let month=runUTC.getUTCMonth()+1;
return month>=11 || month<=4;

}

function getUTCDateKey(runUTC){

if(!(runUTC instanceof Date) || Number.isNaN(runUTC.getTime())){
return '';
}

return [
runUTC.getUTCFullYear(),
String(runUTC.getUTCMonth()+1).padStart(2,'0'),
String(runUTC.getUTCDate()).padStart(2,'0')
].join('-');

}

function getDatedPatternForModel(product,modelId,runUTC){

let rules=product?.datedPatternByModel?.[modelId];

if(!rules){
return null;
}

let dateKey=getUTCDateKey(runUTC);

if(!dateKey){
return null;
}

let ruleList=Array.isArray(rules) ? rules : [rules];
let matched=ruleList.find(rule=>{

if(!rule){
return false;
}

let from=rule.from || rule.start || '';
let until=rule.until || rule.end || '';

return (!from || dateKey>=from) && (!until || dateKey<=until);

});

return matched?.pattern ?? matched?.patterns ?? null;

}

function getSeasonalPatternForModel(product,modelId,runUTC){

let seasonal=product?.seasonalPatternByModel?.[modelId];

if(!seasonal){
return null;
}

return isWinterSeasonRunDate(runUTC)
?seasonal.winter || seasonal.summer || null
:seasonal.summer || seasonal.winter || null;

}

function getProductPatternsForDetail(product,modelId,detailToken,runUTC=null){

let basePattern=
getDatedPatternForModel(product,modelId,runUTC) ||
getSeasonalPatternForModel(product,modelId,runUTC) ||
product?.patternByModel?.[modelId];

if(!product?.detailPatternByModel){
return basePattern;
}

if(!detailToken || detailToken==='base'){
return basePattern;
}

return product.detailPatternByModel?.[modelId]?.[detailToken] || null;

}

function getProductFolderForModel(product,modelId,models){

return product?.folderByModel?.[modelId] || models?.[modelId]?.folder || '';

}

function getChartUrlParts(runUTC,formatUTCStampFromDate){

let run=formatUTCStampFromDate(runUTC);
let runmin=[
runUTC.getUTCFullYear(),
String(runUTC.getUTCMonth()+1).padStart(2,'0'),
String(runUTC.getUTCDate()).padStart(2,'0'),
String(runUTC.getUTCHours()).padStart(2,'0'),
String(runUTC.getUTCMinutes()).padStart(2,'0')
].join('');

return {
run,
runmin,
ym:run.slice(0,6),
day:run.slice(6,8),
hour:run.slice(8,10)
};

}

function applyChartPatternTokens(pattern,{
run,
runmin=null,
ym=null,
day=null,
hour=null,
forecastHour=0,
detailToken=null
}={}){

let file=pattern.replaceAll('{run}',run);

if(file.includes('{runmin}')){
file=file.replaceAll('{runmin}',runmin || (run ? run+'00' : ''));
}

if(file.includes('{ym}')){
file=file.replaceAll('{ym}',ym || '');
}

if(file.includes('{day}')){
file=file.replaceAll('{day}',day || '');
}

if(file.includes('{hour}')){
file=file.replaceAll('{hour}',hour || '');
}

if(file.includes('{fh}')){
file=file.replaceAll(
'{fh}',
String(Number(forecastHour || 0)).padStart(3,'0')
);
}

if(file.includes('{detail}')){
file=file.replaceAll('{detail}',detailToken || '');
}

return file;

}

function isAbsoluteUrlPattern(pattern){

return /^https?:\/\//i.test(pattern);

}

function makeChartImageUrls({
product,
modelId,
runUTC,
patterns,
forecastHour=0,
detailToken=null,
requireDetailToken=true,
checkAvailability=false,
models,
formatUTCStampFromDate,
parseDateOnly,
formatDateInputFromUTCParts,
getEffectiveModelStatus,
getProductArchiveStatus,
baseUrl=DEFAULT_CHART_BASE_URL
}={}){

if(!product || !models?.[modelId] || !runUTC || !formatUTCStampFromDate){
return [];
}

let patternList=normalizePatternList(
patterns ?? getProductPatternsForDetail(product,modelId,detailToken,runUTC)
).filter(pattern=>typeof pattern==='string');

if(!patternList.length){
return [];
}

let hasRelativePattern=patternList.some(pattern=>!isAbsoluteUrlPattern(pattern));
let folder=getProductFolderForModel(product,modelId,models);

if(hasRelativePattern && !folder){
return [];
}

if(checkAvailability){

let modelStatus=getEffectiveModelStatus?.(
modelId,
runUTC,
product
);

if(!modelStatus?.available){
return [];
}

let runDateOnly=parseDateOnly(
formatDateInputFromUTCParts(runUTC)
);

let productStatus=getProductArchiveStatus?.(
product,
modelId,
runDateOnly
);

if(!productStatus?.available){
return [];
}

}

if(
requireDetailToken &&
patternList.some(pattern=>pattern.includes('{detail}')) &&
!detailToken
){
return [];
}

let {run,runmin,ym,day,hour}=getChartUrlParts(runUTC,formatUTCStampFromDate);

return patternList.map(pattern=>{

let file=applyChartPatternTokens(pattern,{
run,
runmin,
ym,
day,
hour,
forecastHour:forecastHour/(product.forecastHourDivisorByModel?.[modelId] || 1),
detailToken
});

if(isAbsoluteUrlPattern(file)){
return file;
}

return `${baseUrl}/${folder}/${ym}/${day}/${file}`;

});

}

function loadImage(url,timeoutMs){

return new Promise(resolve=>{

let done=false;
let img=new Image();

let timer=setTimeout(()=>{
if(done){return;}
done=true;
resolve(false);
},timeoutMs);

img.onload=()=>{
if(done){return;}
done=true;
clearTimeout(timer);
resolve(true);
};

img.onerror=()=>{
if(done){return;}
done=true;
clearTimeout(timer);
resolve(false);
};

img.src=url;

});

}

/*
가로 3패널 합성도(1752x666)를 모델비교용 세로 3패널(584x1998)로 다시 쌓는 표시. 주소 끝에 붙인다.
생산 쪽은 같은 패널을 가로·세로 두 벌로 올렸는데, R2 쓰기를 줄이려고 가로 한 벌만 올린다(12-22).
*/
const STACKED_PANELS=3;
const STACKED_SUFFIX='#stack3';
const STACKED_CACHE_LIMIT=80;

function isStackedUrl(url){
return typeof url==='string' && url.endsWith(STACKED_SUFFIX);
}

/*
R2에는 그림을 여러 장씩 이어 붙인 묶음으로도 올라온다(쓰기 횟수를 줄이려고, 12-23). 그중 한 장만 읽어 blob 주소로 만든다.
브라우저는 읽은 구간을 따로 저장해 두므로 다시 볼 때는 내려받지 않는다. 다만 저장하면서는 같은 파일을 한 번에 하나씩만
읽어서, 같은 묶음의 여러 장을 함께 볼 때는(종합분석 등) 첫 장만 저장하고 나머지는 저장 없이 동시에 받는다.
*/
const packsBeingRead=new Set();

async function readPackedImage({url,offset,length}){
let first=!packsBeingRead.has(url);
packsBeingRead.add(url);
let response,blob;
try{
response=await fetch(url,{credentials:'omit',cache:first ? 'default' : 'no-store',headers:{Range:`bytes=${offset}-${offset+length-1}`}});
if(!response.ok) throw new Error('HTTP '+response.status);
blob=await response.blob();
}
finally{
if(first) packsBeingRead.delete(url);
}
// 중간의 프록시가 구간 요청을 무시하고 전체를 주면(200) 여기서 잘라 낸다.
let start=response.status===206 ? 0 : offset;
blob=blob.slice(start,start+length,'image/webp');
if(blob.size!==length) throw new Error('size');
return URL.createObjectURL(blob);
}

/*
브라우저는 이미지를 저장할 때 이름을 주소에서 가져오는데, 쌓거나 묶음에서 읽은 이미지의 blob 주소에는 임의의 문자열뿐이다.
마우스를 올려 두면 원래 파일 이름(쌓은 것은 예전 세로 파일의 이름 acptot1·acrain1)으로 임시 파일을 만들어 두고, 누르는 순간 그 주소로 바꾼다.
서비스 워커가 만든 주소는 저장할 때 서버로 바로 요청돼 실패하므로 쓸 수 없다.
임시 파일을 지원하지 않는 브라우저(Firefox·Safari)에서는 아무것도 하지 않는다.
*/
const NAMED_COPY_DELAY_MS=150;
const NAMED_COPY_KEEP_MS=24*60*60*1000;
let namedCopyFolder=null;

function savedFileName(url){
let ensemble=/\/(aifs_ens_[a-z0-9_]+\.webp)(?:[?#]|$)/.exec(url || '');
if(ensemble) return ensemble[1];
let match=/\/([a-z0-9]+_[a-z]+_[a-z0-9]+(?:_\d+K)?)(_s\d{3}_\d{10}_[a-f0-9]+\.webp)(?:[?#]|$)/.exec(url || '');
return match ? `${match[1]}${isStackedUrl(url) ? '1' : ''}${match[2]}` : '';
}

function openNamedCopyFolder(){
namedCopyFolder??=new Promise((resolve,reject)=>{
global.webkitRequestFileSystem(0,200*1024*1024,fileSystem=>resolve(fileSystem.root),reject);
}).then(folder=>{
removeOldNamedCopies(folder);
return folder;
});
return namedCopyFolder;
}

function removeOldNamedCopies(folder){
let reader=folder.createReader(),ignore=()=>{};
let next=()=>reader.readEntries(entries=>{
if(!entries.length) return;
for(const entry of entries){
entry.getMetadata(meta=>{
if(Date.now()-meta.modificationTime.getTime()>NAMED_COPY_KEEP_MS) entry.remove(ignore,ignore);
},ignore);
}
next();
},ignore);
next();
}

async function drawnFile(img){
let canvas=document.createElement('canvas');
canvas.width=img.naturalWidth;
canvas.height=img.naturalHeight;
canvas.getContext('2d').drawImage(img,0,0);
let blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/webp',1)); // 1이면 무손실
canvas.width=canvas.height=0;
if(blob?.type!=='image/webp') throw new Error('webp');
return blob;
}

async function writeNamedCopy(img,name){
let folder=await openNamedCopyFolder();
// 묶음에서 읽은 그림은 받은 파일 그대로, 쌓은 그림은 새로 만들어 저장한다.
let blob=isStackedUrl(img.dataset.chartUrl) ? await drawnFile(img) : await (await fetch(img.src)).blob();
return new Promise((resolve,reject)=>folder.getFile(name,{create:true},entry=>entry.createWriter(writer=>{
writer.onerror=reject;
writer.onwriteend=()=>{
if(writer.length===blob.size) return resolve(entry.toURL());
// 같은 이름의 더 긴 파일이 있었으면 남은 뒷부분을 잘라 낸다.
writer.truncate(blob.size);
};
writer.write(blob);
},reject),reject));
}

function nameBlobImage(img){
let name=savedFileName(img.dataset.chartUrl);
if(!name || img._cdsNamedCopy || typeof global.webkitRequestFileSystem!=='function') return;
img._cdsNamedCopy=true;
let timer=0,preparing=null,named=null;
let prepare=()=>{
preparing??=writeNamedCopy(img,name).then(async address=>{
let copy=new Image();
copy.src=address;
await copy.decode(); // 미리 읽어 두어야 바꿀 때 깜빡이지 않는다.
named=copy;
}).catch(()=>{});
};
let swap=()=>{
if(!named){ prepare(); return; }
if(img.src===named.src) return;
img.dataset.stackedSrc=img.src;
img.src=named.src;
};
img.addEventListener('pointerenter',()=>{ timer=setTimeout(prepare,NAMED_COPY_DELAY_MS); });
img.addEventListener('pointerleave',()=>clearTimeout(timer));
img.addEventListener('pointerdown',swap);
img.addEventListener('contextmenu',swap);
}

function createImageLoader({
decodeTimeoutMs=20000,
cacheLimit=500,
trimTo=250
}={}){

let decodedImageCache=new Map();
let packedAddresses=new Map(); // 묶음에서 읽은 그림의 blob 주소 -> 원래 주소
let stackedImageCache=new Map();

// 쌓거나 묶음에서 읽은 이미지는 blob 주소라 직접 풀어 줘야 한다. 화면에 붙은 것(사본 포함)은 확대·캡처가 주소를 쓰므로 남긴다.
function shownAddresses(){
return new Set([...document.images].map(imageAddress));
}

function trimStackedCache(){
if(stackedImageCache.size<=STACKED_CACHE_LIMIT) return;
let shown=shownAddresses();
for(const [url,entry] of [...stackedImageCache].slice(0,-STACKED_CACHE_LIMIT/2)){
let address=entry.image && imageAddress(entry.image);
if(!address || shown.has(address)) continue;
stackedImageCache.delete(url);
URL.revokeObjectURL(address);
}
}

// 저장하려고 임시 파일 주소로 바꿔 둔 동안에도 원래 주소를 돌려준다.
function imageAddress(img){
return img.dataset?.stackedSrc || img.src;
}

// 패널을 원본 화소 그대로 위에서 아래로 옮긴다. 쌓지 못하면 null.
async function stackPanels(source,url){
let width=source.naturalWidth/STACKED_PANELS;
let height=source.naturalHeight;
if(!Number.isInteger(width) || !height || source.naturalWidth<height*1.8) return null; // 이미 패널 1개짜리
let canvas=document.createElement('canvas');
canvas.width=width;
canvas.height=height*STACKED_PANELS;
let context=canvas.getContext('2d');
for(let panel=0;panel<STACKED_PANELS;panel++){
context.drawImage(source,panel*width,0,width,height,0,panel*height,width,height);
}
let blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'));
canvas.width=canvas.height=0;
if(!blob) return null;
let img=new Image();
img.src=URL.createObjectURL(blob);
try{ await img.decode(); }catch(e){ URL.revokeObjectURL(img.src); return null; }
img.dataset.chartUrl=url;
return img;
}

function getStackedImage(source,url){
let entry=stackedImageCache.get(url);
if(!entry){
entry={image:null};
entry.promise=stackPanels(source,url).catch(()=>null).then(img=>{
if(img) entry.image=img;
else stackedImageCache.delete(url);
trimStackedCache();
return img;
});
stackedImageCache.set(url,entry);
}
return entry.promise;
}

function resetCacheIfLarge(){

if(decodedImageCache.size<=cacheLimit){
return;
}

decodedImageCache=new Map(
[...decodedImageCache.entries()].slice(-trimTo)
);

let shown=shownAddresses();
for(const [address,url] of packedAddresses){
if(decodedImageCache.has(url) || shown.has(address)) continue;
packedAddresses.delete(address);
URL.revokeObjectURL(address);
}

}

function getDecodedImage(url,timeoutMs=decodeTimeoutMs){

let cached=decodedImageCache.get(url);
if(cached){
// 다시 찾은 그림은 맨 뒤로 옮긴다. 곧 화면에 붙을 그림의 blob 주소가 정리되지 않는다.
decodedImageCache.delete(url);
decodedImageCache.set(url,cached);
return cached;
}

let stacked=isStackedUrl(url);
let source=stacked ? url.slice(0,-STACKED_SUFFIX.length) : url;
let packed=global.CDSPublicCharts?.packedImage?.(source);
// 묶음에서 읽은 그림은 CORS와 상관없이 캔버스로 옮길 수 있어, 쌓을 때도 같은 한 장을 쓴다.
if(packed && stacked) return getDecodedImage(source,timeoutMs);

let promise=new Promise(resolve=>{
let done=false;
let img=new Image();
// 캔버스로 옮기려면 CORS로 받아야 한다. 실패하면 가로 그림을 그대로 쓴다.
if(stacked) img.crossOrigin=global.CDSPublicCharts?.isPrivateImageUrl?.(source) ? 'use-credentials' : 'anonymous';
img.decoding='async';
img.loading='eager';

let timer=setTimeout(()=>{
if(done){return;}
done=true;
resolve({ok:false,url,img:null});
},timeoutMs);

img.onload=async()=>{
if(done){return;}

try{
if(typeof img.decode==='function'){
await img.decode();
}
}
catch(e){}

if(done){return;}
done=true;
clearTimeout(timer);
resolve({ok:true,url,img});
};

img.onerror=()=>{
if(packed && img.src) URL.revokeObjectURL(img.src);
if(done){return;}
done=true;
clearTimeout(timer);
resolve({ok:false,url,img:null});
};

if(!packed){ img.src=source; return; }
img.dataset.chartUrl=url;
readPackedImage(packed).then(address=>{
if(done) URL.revokeObjectURL(address);
else img.src=address;
},img.onerror);
});

if(stacked) promise=promise.then(result=>result.ok ? result : getDecodedImage(source,timeoutMs));

decodedImageCache.set(url,promise);

promise.then(result=>{
if(!result?.ok){
decodedImageCache.delete(url);
}
else if(packed) packedAddresses.set(result.img.src,url);
});

resetCacheIfLarge();
return promise;

}

// 쌓기는 한 장에 수십 ms가 걸려, 곧 볼 시간의 그림을 한 장씩 미리 쌓아 둔다. 새 요청이 오면 앞 요청은 멈춘다.
let prepareSeq=0;
async function prepareStackedImages(urls){
let seq=++prepareSeq;
for(const url of urls){
if(!isStackedUrl(url) || stackedImageCache.has(url)) continue;
let result=await getDecodedImage(url);
if(seq!==prepareSeq) return;
if(result.ok && result.img) await getStackedImage(result.img,url);
if(seq!==prepareSeq) return;
}
}

async function createDecodedDisplayImage(url){

let result=await getDecodedImage(url);

if(!result.ok || !result.img){
return null;
}

let img=result.img;
if(isStackedUrl(url)){
img=await getStackedImage(img,url) || img;
}
// 저장하려고 임시 파일 주소로 바꾼 것은 다시 쓰기 전에 되돌린다.
if(img.dataset?.stackedSrc && !img.parentNode){
img.src=img.dataset.stackedSrc;
delete img.dataset.stackedSrc;
try{ if(typeof img.decode==='function') await img.decode(); }catch(e){}
}
// 캐시된 <img>가 이미 화면(또는 다른 칸)에 붙어 있으면 그대로 옮기지 않고 사본을 쓴다.
// 옮기면 새 배치를 붙이기 전까지 지금 보이는 이미지가 사라져 화면이 하얗게 깜빡인다.
if(img.parentNode){
let copy=img.cloneNode(false);
copy.removeAttribute('style');
copy.classList.remove('image-fade-in','is-visible');
if(copy.dataset?.stackedSrc){
copy.src=copy.dataset.stackedSrc;
delete copy.dataset.stackedSrc;
}
try{ if(typeof copy.decode==='function') await copy.decode(); }catch(e){}
img=copy;
}
// 다른 배치(비율 기반 자동 배치·높이 맞춤)에서 붙인 크기는 지운다. 기본 보기에서는 원본 크기로 나와야 한다.
else img.removeAttribute('style');
img.alt='chart';
img.decoding='async';
img.loading='eager';
img.classList.add('prepared-chart-image');
if(imageAddress(img)?.startsWith('blob:')) nameBlobImage(img);

if(typeof url==='string' && url.includes('nmsc.kma.go.kr/IMG/GK2A')){
img.classList.add('nmsc-chart-image');

if(url.includes('/EA/') || url.includes('_ea020lc_')){
img.classList.add('nmsc-ea-image');
}

if(url.includes('/KO/') || url.includes('_ko020lc_')){
img.classList.add('nmsc-ko-image');
}

if(
url.includes('/L2/mT_DAI/') ||
url.includes('gk2a_ami_le2_dai_') ||
url.includes('gk2a_ami_le2_dab-')
){
img.classList.add('nmsc-mt-image');
}
}

return img;

}

function revealPreparedImages(root){

let images=[...root.querySelectorAll('.prepared-chart-image')];

images.forEach(img=>{
img.classList.remove('image-fade-in','is-visible');
img.style.opacity='';
img.style.transition='';
});

}

return {
getDecodedImage,
prepareStackedImages,
createDecodedDisplayImage,
revealPreparedImages,
resetCacheIfLarge
};

}

global.CDSChartUtils={
DEFAULT_CHART_BASE_URL,
DEFAULT_CHART_PRIMARY_BASE_URL,
DEFAULT_CHART_BACKUP_BASE_URLS,
getChartBaseUrls,
getChartUrlCandidates,
normalizePatternList,
getUTCDateKey,
getDatedPatternForModel,
isWinterSeasonRunDate,
getSeasonalPatternForModel,
getProductPatternsForDetail,
getProductFolderForModel,
getChartUrlParts,
applyChartPatternTokens,
makeChartImageUrls,
loadImage,
createImageLoader
};

})(window);
