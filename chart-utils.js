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

function createImageLoader({
decodeTimeoutMs=20000,
cacheLimit=500,
trimTo=250
}={}){

let decodedImageCache=new Map();

function resetCacheIfLarge(){

if(decodedImageCache.size<=cacheLimit){
return;
}

decodedImageCache=new Map(
[...decodedImageCache.entries()].slice(-trimTo)
);

}

function getDecodedImage(url,timeoutMs=decodeTimeoutMs){

if(decodedImageCache.has(url)){
return decodedImageCache.get(url);
}

let promise=new Promise(resolve=>{
let done=false;
let img=new Image();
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
if(done){return;}
done=true;
clearTimeout(timer);
resolve({ok:false,url,img:null});
};

img.src=url;
});

decodedImageCache.set(url,promise);

promise.then(result=>{
if(!result?.ok){
decodedImageCache.delete(url);
}
});

resetCacheIfLarge();
return promise;

}

async function createDecodedDisplayImage(url){

let result=await getDecodedImage(url);

if(!result.ok || !result.img){
return null;
}

let img=result.img;
// 캐시된 <img>가 이미 화면(또는 다른 칸)에 붙어 있으면 그대로 옮기지 않고 사본을 쓴다.
// 옮기면 새 배치를 붙이기 전까지 지금 보이는 이미지가 사라져 화면이 하얗게 깜빡인다.
if(img.parentNode){
let copy=img.cloneNode(false);
copy.removeAttribute('style');
copy.classList.remove('image-fade-in','is-visible');
try{ if(typeof copy.decode==='function') await copy.decode(); }catch(e){}
img=copy;
}
// 다른 배치(비율 기반 자동 배치·높이 맞춤)에서 붙인 크기는 지운다. 기본 보기에서는 원본 크기로 나와야 한다.
else img.removeAttribute('style');
img.alt='chart';
img.decoding='async';
img.loading='eager';
img.classList.add('prepared-chart-image');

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
