/* 모델 비교 모드, 비교 타임라인, 비교 이미지 렌더링 도우미. 호출 시점에 app.js 전역값에 의존한다. */

const COMPARE_WINTER_VARIANT_ARCHIVE_START='2020-12-29';
const COMPARE_WINTER_VARIANT_CATEGORY='hkor';
const COMPARE_WINTER_VARIANT_PRODUCTS=new Set(['acptot','acrain','tmerge']);
const COMPARE_HKOR_ACPTOT_REGIONAL_MODELS=new Set(['kim_rdps','kim_ldps']);
const COMPARE_WINTER_VARIANT_UNSUPPORTED_MODELS=new Set(['ukmo','um_ldps','aigfs']);
// AIGFS는 2026-12-04 12UTC 사이클부터 상층 습도로 추정한 겨울철 합성도(세로 비교판 포함)를 만든다.
const AIGFS_WINTER_START_UTC=Date.UTC(2026,11,4,12);

function hasAigfsWinterCharts(runUTC){
return runUTC instanceof Date && Number.isFinite(runUTC.getTime()) && runUTC.getTime()>=AIGFS_WINTER_START_UTC;
}

let compareImageAvailabilitySeq=0;
let compareImageAvailabilityMap=new Map();
let compareImageRefreshTokens=new Map();
let compareImageAvailabilityContextKey='';
let compareImageRenderFrame=null;

/*
여러 칸(panel)을 격자로 보여 주는 화면의 공통 단위.
- 모델비교: 모델마다 1칸
- 종합분석: 고른 산출물마다 1칸 (view-modes.js)
- 예측경향(달력): 같은 유효시각을 예측한 cycle마다 1칸 (view-modes.js)
panel = {key, modelId, product, runUTC, leadOffset, label, timelineLabel, kind}
leadOffset: 타임라인 예측시간(선택한 자료시각 기준)에 더하면 이 칸의 예측시간이 된다.
*/
function isPanelGridMode(){
return !!modelCompareMode ||
(typeof isOverviewMode==='function' && isOverviewMode()) ||
(typeof isTrendCalendarMode==='function' && isTrendCalendarMode());
}

function makeModelComparePanel(modelId,runUTC=getSelectedUTCDate()){
return {
key:modelId,
kind:'model',
modelId,
product:getCompareProductForModel(modelId),
runUTC,
leadOffset:0,
label:getModelDisplayLabel(modelId),
timelineLabel:getModelTimelineLabel(modelId)
};
}

function getComparePanels(){
if(typeof isOverviewMode==='function' && isOverviewMode()){
return getOverviewPanels();
}
if(typeof isTrendCalendarMode==='function' && isTrendCalendarMode()){
return getTrendPanels();
}
let runUTC=getSelectedUTCDate();
return compareModels.map(modelId=>makeModelComparePanel(modelId,runUTC));
}

// 타임라인 줄과 이미지 존재 확인에 쓰는 칸. 예측경향 달력 보기는 cycle이 수십 개일 수 있어
// 선택한 자료시각 한 줄만 쓰고(유효시각 선택용), 나머지 칸은 이미지를 그릴 때 확인한다.
function getTimelinePanels(){
if(typeof isTrendCalendarMode==='function' && isTrendCalendarMode()){
return [getTrendTimelinePanel()];
}
let panels=getComparePanels();
return typeof nameEcmwfTimelinePanels==='function'?nameEcmwfTimelinePanels(panels):panels;
}

function getComparePanelCount(){
return getComparePanels().length;
}

function findComparePanel(key){
return getComparePanels().find(panel=>panel.key===key) || null;
}

function getPanelLeadHour(panel,axisHour){
return Number(axisHour || 0)+Number(panel?.leadOffset || 0);
}

// 이 칸의 자료시각을 자료시각 입력란(runDate)과 같은 기준(KST/UTC 표시 날짜)으로 바꾼다.
function getPanelRunDateOnly(panel){
let runUTC=panel?.runUTC;
if(!(runUTC instanceof Date) || runUTC.getTime()===getSelectedUTCDate().getTime()){
return parseDateOnly(runDate.value);
}
let display=timeMode==='KST'?new Date(runUTC.getTime()+9*60*60*1000):runUTC;
return parseDateOnly(formatDateInputFromUTCParts(display));
}

function panelsUsePublicCharts(check){
if(typeof CDSPublicCharts==='undefined' || !isPanelGridMode()){
return false;
}
return getComparePanels().some(panel=>check(panel));
}

const MOBILE_COMPARE_LAYOUT_QUERY='(max-width: 700px) and (orientation: portrait)';

function usesMobileCompareLayout(){

return typeof window.matchMedia==='function' && window.matchMedia(MOBILE_COMPARE_LAYOUT_QUERY).matches;

}

function supportsModelCompareInCurrentMenu(){

return !['edit','analysis'].includes(currentMainMenu);

}

function disableModelCompareMode(){

if(!modelCompareMode && !compareModels.length){
return;
}

modelCompareMode=false;
compareModels=[];
stopCompareAnimation();

}

function getCompareLayoutOptions(count=getComparePanelCount()){

let n=Math.max(1,Number(count)||1);

if(n===1){
return [{cols:1,rows:1,label:'1×1',filledCount:1}];
}

if(n===2){
return [
{cols:2,rows:1,label:'2×1',filledCount:2},
{cols:1,rows:2,label:'1×2',filledCount:2}
];
}

if(n===3){
return [
{cols:3,rows:1,label:'3×1',filledCount:3},
{cols:2,rows:2,label:'2×2',filledCount:3},
{cols:1,rows:3,label:'1×3',filledCount:3}
];
}

if(n===4){
return [
{cols:4,rows:1,label:'4×1',filledCount:4},
{cols:3,rows:2,label:'3×2',filledCount:4},
{cols:2,rows:2,label:'2×2',filledCount:4},
{cols:1,rows:4,label:'1×4',filledCount:4}
];
}

if(n===5){
return [
{cols:5,rows:1,label:'5×1',filledCount:5},
{cols:4,rows:2,label:'4×2',filledCount:5},
{cols:3,rows:2,label:'3×2',filledCount:5},
{cols:2,rows:3,label:'2×3',filledCount:5},
{cols:1,rows:5,label:'1×5',filledCount:5}
];
}

if(n===6){
return [
{cols:6,rows:1,label:'6×1',filledCount:6},
{cols:5,rows:2,label:'5×2',filledCount:6},
{cols:4,rows:2,label:'4×2',filledCount:6},
{cols:3,rows:2,label:'3×2',filledCount:6},
{cols:2,rows:3,label:'2×3',filledCount:6},
{cols:1,rows:6,label:'1×6',filledCount:6}
];
}

return [
{cols:Math.min(n,COMPARE_MAX_MODELS),rows:1,label:`${Math.min(n,COMPARE_MAX_MODELS)}×1`,filledCount:n},
{cols:5,rows:Math.ceil(n/5),label:`5×${Math.ceil(n/5)}`,filledCount:n},
{cols:4,rows:Math.ceil(n/4),label:`4×${Math.ceil(n/4)}`,filledCount:n},
{cols:3,rows:Math.ceil(n/3),label:`3×${Math.ceil(n/3)}`,filledCount:n},
{cols:2,rows:Math.ceil(n/2),label:`2×${Math.ceil(n/2)}`,filledCount:n},
{cols:1,rows:n,label:`1×${n}`,filledCount:n}
];

}

function normalizeCompareLayout(){

if(usesMobileCompareLayout()){
compareFitToScreen=true;
compareLayoutMode='auto';
compareManualLayout=null;
return;
}

let options=getCompareLayoutOptions(getComparePanelCount());

if(compareLayoutMode!=='manual'){
compareLayoutMode='auto';
compareManualLayout=null;
return;
}

if(
!compareManualLayout ||
!options.some(option=>
option.cols===compareManualLayout.cols &&
option.rows===compareManualLayout.rows
)
){
compareManualLayout=options[0] || {cols:1,rows:1,label:'1×1'};
}

}

function getAutoCompareColumns(){

// 휴대폰 세로 화면은 세로 비교판을 두 장씩 놓아 같은 패널을 좌우로 비교한다.
let count=getComparePanelCount();
if(usesMobileCompareLayout()){
return usesWinterPortraitLayout()?Math.min(2,Math.max(1,count)):1;
}
if(usesWinterPortraitLayout())return Math.min(COMPARE_MAX_MODELS,Math.max(1,count));

let n=Math.max(1,count || 1);
return Math.min(n,3);

}

function usesWinterPortraitLayout(){
if(typeof getCurrentProduct!=='function' || typeof getSelectedUTCDate!=='function') return false;
if(!isWinterSeasonRunDate(getSelectedUTCDate())) return false;
if(typeof isOverviewMode==='function' && isOverviewMode()) return false;
let panels=isPanelGridMode()?getComparePanels():[];
return panels.length
?panels.every(panel=>isHkorWinterVariantProduct(panel.product))
:isHkorWinterVariantProduct(getCurrentProduct());
}

function getMobileCompareImageColumns(items){

// PC에서는 자동이든 직접 고른 레이아웃이든 getActiveCompareLayout()의 열 수를 그대로 쓴다.
if(!usesMobileCompareLayout()){
return null;
}

let itemList=Array.isArray(items) ? items : [];
if(itemList.length<=1){
return 1;
}

let images=itemList.flatMap(item=>[...item.querySelectorAll('img')]);
let hasOnlyPortraitImages=images.length>0 && images.every(img=>{
let width=Number(img.naturalWidth || img.width || 0);
let height=Number(img.naturalHeight || img.height || 0);
return width>0 && height>width;
});

return hasOnlyPortraitImages ? 2 : 1;

}

function getActiveCompareLayout(){

normalizeCompareLayout();

if(compareLayoutMode==='manual' && compareManualLayout){
return compareManualLayout;
}

let cols=getAutoCompareColumns();
return {
cols,
rows:Math.ceil(Math.max(1,getComparePanelCount() || 1)/cols),
label:'자동'
};

}

function renderLayoutMiniGrid(cols,rows,filledCount=null){

let safeCols=Math.max(1,Number(cols)||1);
let safeRows=Math.max(1,Number(rows)||1);
let total=safeCols*safeRows;
let filled=Math.min(
total,
Math.max(0,Number(filledCount ?? total)||0)
);
let cellWidth=safeCols>=5?4:(safeCols>=4?5:6);
let cellHeight=safeRows>=4?3:(safeRows>=3?4:5);
let cells='';

for(let i=0;i<total;i++){
cells+=`<span class="${i<filled?'filled':'empty'}"></span>`;
}

return (
`<span class="layout-mini" `+
`style="--layout-cols:${safeCols};--layout-rows:${safeRows};`+
`--layout-cell-w:${cellWidth}px;--layout-cell-h:${cellHeight}px">`+
`${cells}</span>`
);

}

function isModelCompareActive(){

return !!modelCompareMode;

}

function getModelButtonAllowed(modelId){

if(isModelCompareActive()){
return isModelComparableForCurrentProduct(modelId);
}

return isModelAllowedByCurrentCategory(modelId);

}

function getModelDisplayLabel(modelId){

for(let group of modelGroups){
for(let model of group.models){
if(model[0]===modelId){
return model[1];
}
}
}

return MODELS[modelId]?.name || modelId;

}

function getModelTimelineLabel(modelId){
return MODELS[modelId]?.timelineName || getModelDisplayLabel(modelId);
}

function getCompareProductForModel(modelId){

let categoryId=getCategoryIdForModelFiltering(modelId);
let product=getProductByIdInCategory(
categoryId,
currentProduct
);

if(!product || !productSupportsModel(product,modelId)){
return null;
}

return product;

}

function isHkorAcptotCompareProduct(product){

return product?.category===COMPARE_WINTER_VARIANT_CATEGORY &&
product?.id==='acptot';

}

function isHkorWinterVariantProduct(product){

return product?.category===COMPARE_WINTER_VARIANT_CATEGORY &&
COMPARE_WINTER_VARIANT_PRODUCTS.has(product?.id);

}

function shouldUsePrcp3hForHkorAcptotCompare(modelId,product){

return isHkorAcptotCompareProduct(product) &&
COMPARE_HKOR_ACPTOT_REGIONAL_MODELS.has(modelId) &&
!isOnlyKimRegionalAcptotCompareSelection();

}

function isOnlyKimRegionalAcptotCompareSelection(){

// 종합분석·예측경향은 모델이 하나뿐이므로 대체하지 않는다.
if(typeof isOverviewMode==='function' && (isOverviewMode() || isTrendCalendarMode())){
return true;
}

return (
compareModels.length>0 &&
compareModels.every(modelId=>
COMPARE_HKOR_ACPTOT_REGIONAL_MODELS.has(modelId)
)
);

}

function getEffectivePanelProduct(panel){

let modelId=panel?.modelId;
let product=panel?.product;

if(!product){
return null;
}

if(shouldUsePrcp3hForHkorAcptotCompare(modelId,product)){
return getProductByIdInCategory(product.category,'prcp3h') || product;
}

return product;

}

function isWinterSeasonRunDate(runUTC){

if(!(runUTC instanceof Date) || Number.isNaN(runUTC.getTime())){
return false;
}

let month=runUTC.getUTCMonth()+1;

return month>=10 || month<=4;

}

function hasWinterVariantCompareArchiveStarted(runUTC){

let archiveStart=parseDateOnly(COMPARE_WINTER_VARIANT_ARCHIVE_START);

if(!archiveStart || !(runUTC instanceof Date) || Number.isNaN(runUTC.getTime())){
return false;
}

let runDate=parseDateOnly(formatDateInputFromUTCParts(runUTC));

return !!runDate && runDate>=archiveStart;

}

function shouldUseWinterCompareVariant(modelId,baseProduct,runUTC){

if(COMPARE_WINTER_VARIANT_UNSUPPORTED_MODELS.has(modelId) &&
!(modelId==='aigfs' && hasAigfsWinterCharts(runUTC)) &&
!(typeof CDSPublicCharts!=='undefined' && (CDSPublicCharts.supportsReplacement?.(modelId,baseProduct,runUTC) ||
modelId==='ukmo' && CDSPublicCharts.usesSource(modelId,runUTC)))){
return false;
}

return isHkorWinterVariantProduct(baseProduct) &&
isWinterSeasonRunDate(runUTC) &&
hasWinterVariantCompareArchiveStarted(runUTC);

}

function shouldTopAlignCompareImage(panel,loadedImages=null){

let modelId=panel.modelId;
let runUTC=panel.runUTC;

if(!['ukmo','aigfs'].includes(modelId)){
return false;
}

// UKMO는 겨울 합성도를 지원하더라도 KMA 단일 패널로 대체될 수 있다.
if(loadedImages && (loadedImages.length!==1 || loadedImages.some(img=>{
let width=Number(img.naturalWidth || img.width || 0);
let height=Number(img.naturalHeight || img.height || 0);
return width>0 && height>width*2;
}))){
return false;
}

return getComparePanels().some(other=>
other.key!==panel.key &&
shouldUseWinterCompareVariant(other.modelId,other.product,other.runUTC)
);

}

function getWinterPrecipitationUnsupportedNotice(modelId,product,runUTC){
if(modelId==='ukmo' && typeof CDSPublicCharts!=='undefined' && CDSPublicCharts.usesSource(modelId,runUTC)) return '';
if(typeof CDSPublicCharts!=='undefined' && CDSPublicCharts.supportsReplacement?.(modelId,product,runUTC)){
let hour=typeof currentForecastList!=='undefined'?Number(currentForecastList[Number(slider.value || 0)] || 0):0;
return CDSPublicCharts.resolveUrls({modelId,product,runUTC,forecastHour:hour}).length?'':'겨울철 산출물 준비 중입니다.';
}
if(modelId==='aigfs' && hasAigfsWinterCharts(runUTC)) return '';
if(!['ukmo','aigfs'].includes(modelId) || product?.category!=='hkor' ||
!['acptot','acrain'].includes(product?.id) || !isWinterSeasonRunDate(runUTC)){
return '';
}
return '겨울철 산출물(강설량/적설) 미지원 모델 입니다.';
}

function appendWinterPrecipitationNotice(item,modelId,product,runUTC){
if(typeof currentMainMenu==='string' && currentMainMenu!=='forecast') return;
let message=getWinterPrecipitationUnsupportedNotice(modelId,product,runUTC);
if(!message) return;
let notice=document.createElement('p');
notice.className='winter-product-notice';
notice.textContent=message;
item.classList.add('has-winter-product-notice');
item.appendChild(notice);
}

function getWinterCompareVariantPattern(pattern,productId){

if(typeof pattern!=='string'){
return pattern;
}

if(productId==='tmerge'){
if(pattern.includes('tmerge')){
return pattern.replace('tmerge','tmerge1');
}

return pattern.replace('merg','merg1');
}

let token=productId==='prcp3h'?'prcp3h':productId;

return pattern.replace(token,`${token}1`);

}

function getWinterCompareVariantPatterns(product,modelId){

let pattern=product?.patternByModel?.[modelId];
let patterns=Array.isArray(pattern)
?pattern
:[pattern];

return patterns.map(p=>getWinterCompareVariantPattern(p,product?.id));

}

function isModelComparableForCurrentProduct(modelId){

if(!isModelVisibleInCurrentMenu(modelId)){
return false;
}

/*
비교 가능 여부는 “현재 날짜에 실제 이미지가 있느냐”가 아니라
“현재 산출물의 파일 패턴을 이 모델이 지원하느냐”만 본다.
운영 종료, 보유기간 밖, 미지원 cycle, 아직 미생산 같은 상태는
비교 카드 안에서 구체적인 메시지로 표시한다.
*/
return !!getCompareProductForModel(modelId);

}

function getComparableModelsForCurrentProduct(){

let out=[];

getVisibleModelGroups().forEach(group=>{
if(group.hidden){
return;
}

group.models.forEach(model=>{
let modelId=model[0];
if(isModelComparableForCurrentProduct(modelId)){
out.push(modelId);
}
});
});

return out;

}

function normalizeCompareModels(){

// 종합분석·예측경향에서는 모델 목록을 건드리지 않는다.
if(!modelCompareMode){
normalizeCompareLayout();
return compareModels;
}

let comparable=getComparableModelsForCurrentProduct();
let comparableSet=new Set(comparable);

compareModels=compareModels.filter(modelId=>
comparableSet.has(modelId)
);

if(compareModels.length===0){
if(comparableSet.has(currentModel)){
compareModels=[currentModel];
}
else if(comparable.length){
compareModels=[comparable[0]];
}
}

if(compareModels.length>COMPARE_MAX_MODELS){
compareModels=compareModels.slice(0,COMPARE_MAX_MODELS);
}

normalizeCompareLayout();

return compareModels;

}

function toggleModelCompareMode(){

if(!supportsModelCompareInCurrentMenu()){
disableModelCompareMode();
return;
}

let previousForecastHour=getSelectedForecastHour();

invalidateSelectionAsyncWork({latest:false,aux:false});
let nextCompareMode=!modelCompareMode;
if(nextCompareMode && typeof turnOffOtherViewModes==='function'){
turnOffOtherViewModes('compare');
}
modelCompareMode=nextCompareMode;
stopCompareAnimation();

if(modelCompareMode){

compareModels=[];

if(isModelComparableForCurrentProduct(currentModel)){
compareModels.push(currentModel);
}

let comparable=getComparableModelsForCurrentProduct();

if(compareModels.length===0 && comparable.length){
compareModels.push(comparable[0]);
}

}

refreshView({
updateCategories:false,
updateProducts:true,
updateHours:true,
resetSlider:true,
preserveForecastHour:previousForecastHour,
updateChartAfter:true
});

}

function toggleCompareModel(modelId){

if(!isModelComparableForCurrentProduct(modelId)){
return;
}

let previousForecastHour=getSelectedForecastHour();
let idx=compareModels.indexOf(modelId);

if(idx>=0){
if(compareModels.length<=1){
return;
}
compareModels.splice(idx,1);
}
else{
if(compareModels.length>=COMPARE_MAX_MODELS){
showViewerNotice(`모델 비교는 최대 ${COMPARE_MAX_MODELS}개까지 선택할 수 있습니다.`);
return;
}
compareModels.push(modelId);
}

invalidateSelectionAsyncWork({latest:false,aux:false});

if(!compareModels.includes(currentModel)){
currentModel=compareModels[0] || currentModel;
}

refreshView({
updateCategories:false,
updateProducts:true,
updateHours:true,
resetSlider:true,
preserveForecastHour:previousForecastHour,
updateChartAfter:true
});

}

function renderModelCompareToggle(){

if(!supportsModelCompareInCurrentMenu()){
return null;
}

let section=document.createElement('div');
section.className='model-section model-compare-section';

let btn=document.createElement('button');
btn.type='button';
btn.className='model-compare-toggle'+(modelCompareMode?' active':'');
btn.textContent=modelCompareMode?'모델비교 ON':'모델비교 OFF';
btn.onclick=toggleModelCompareMode;

section.appendChild(btn);
return section;

}

function productUsesForecastHourForModel(product,modelId,runUTC=getSelectedUTCDate()){

if(typeof CDSPublicCharts!=='undefined' && CDSPublicCharts.usesSource(modelId,runUTC)){
return CDSPublicCharts.usesForecastHour(modelId,product);
}

let pattern=product?.patternByModel?.[modelId];
let patterns=Array.isArray(pattern)
?pattern
:[pattern];

return patterns.some(
p=>typeof p==='string' && p.includes('{fh}')
);

}

function getForecastHoursForPanel(panel){

let modelId=panel?.modelId;
let product=getEffectivePanelProduct(panel);

if(!product){
return [];
}

let runUTC=panel.runUTC;
let runDateOnly=getPanelRunDateOnly(panel);

let modelStatus=getEffectiveModelStatus(
modelId,
runUTC,
product
);

if(!modelStatus.available){
return [];
}

let productStatus=getProductArchiveStatus(
product,
modelId,
runDateOnly
);

if(!productStatus.available){
return [];
}

let cycleStatus=getCycleSupportStatus(
modelId,
product,
runUTC
);

if(!cycleStatus.supported){
return [];
}

if(typeof CDSPublicCharts!=='undefined' && CDSPublicCharts.usesSource(modelId,runUTC)){
return getPublicChartTimelineHours(modelId,product,runUTC);
}

if(!productUsesForecastHourForModel(product,modelId,runUTC)){
return [0];
}

let modelHours=getForecastHours(
modelId,
runDateOnly,
runUTC.getUTCHours()
) || [0];
let kmaLimit=getKmaOnlyLeadLimit(modelId,product,runUTC);
modelHours=modelHours.filter(hour=>hour<=kmaLimit);

let productScheme=product?.forecastStepByModel?.[modelId];

if(productScheme){
let maxLead=Math.max(...modelHours);
return expandProductSteps(productScheme,maxLead);
}

return modelHours;

}

function buildCompareForecastData(){

normalizeCompareModels();
compareForecastHourMap=new Map();

let union=new Set();

getTimelinePanels().forEach(panel=>{
let hours=getForecastHoursForPanel(panel).map(Number);
compareForecastHourMap.set(
panel.key,
new Set(hours)
);
// 타임라인은 선택한 자료시각 기준 예측시간이다. 이전 cycle 칸은 leadOffset만큼 뒤로 민다.
hours.forEach(h=>{
let axisHour=h-Number(panel.leadOffset || 0);
if(axisHour>=0) union.add(axisHour);
});
});

let list=[...union].sort((a,b)=>a-b);

if(!list.length){
list=[0];
}

return list;

}

function panelHasForecastHour(panel,forecastHour){

let set=compareForecastHourMap.get(panel?.key);

if(!set && panel){
set=new Set(getForecastHoursForPanel(panel).map(Number));
compareForecastHourMap.set(panel.key,set);
}

return set.has(getPanelLeadHour(panel,forecastHour));

}

function getCompareAvailabilityKey(panelKey,forecastHour){

return `${panelKey}|${Number(forecastHour)}`;

}

function getCompareAvailabilityContextKey(){

let categoryId=productCategory?.value || '';
let detailToken=typeof getCurrentAuxToken==='function'
?getCurrentAuxToken()
:'';
let runStamp=typeof getUTCStamp==='function'
?getUTCStamp()
:'';

return [
typeof getViewModeKey==='function'?getViewModeKey():'compare',
currentMainMenu,
categoryId,
currentProduct,
runStamp,
detailToken || '',
...(getTimelinePanels().some(panel=>panel.twoSources || (panel.kind==='trend' && hasEcmwfTwoSources(panel.modelId,panel.product,panel.runUTC)))?[ecmwfKoreaFine?'0.1':'0.25']:[]),
...(typeof CDSPublicCharts!=='undefined' && getComparePanels().some(panel=>CDSPublicCharts.usesSource(panel.modelId,panel.runUTC) ||
CDSPublicCharts.ownsProduct?.(panel.modelId,panel.product))
?[CDSPublicCharts.getRevision()]:[])
].join('|');

}

function getCompareImageAvailability(panel,forecastHour){

if(!panelHasForecastHour(panel,forecastHour)){
return 'unsupported';
}

return compareImageAvailabilityMap.get(
getCompareAvailabilityKey(panel.key,forecastHour)
) || 'loading';

}

// 고른 해상도가 없어 다른 해상도 그림이 대신 나오는 칸이면 그 해상도, 아니면 빈 문자열.
function getCompareStandIn(panel,forecastHour){
return panel.twoSources?getEcmwfStandIn(panel.product,panel.runUTC,Number(forecastHour)):'';
}

function setTimelineSegmentAvailability(segment,state,standIn=''){
let label={loading:'이미지 확인 중',available:'이미지 있음',missing:'이미지 없음',unsupported:'미지원 예측시간'}[state];
let replaced=state==='available' && !!standIn;
if(replaced) label+=` (${standIn}로 대신)`;
segment.classList.remove('state-loading','state-available','state-missing','state-unsupported','is-stand-in');
segment.classList.add('state-'+state);
if(replaced) segment.classList.add('is-stand-in');
segment.dataset.availability=state;
segment.title=label;
segment.setAttribute('aria-label',`${segment.dataset.time} / ${segment.dataset.lead} / ${label}`);
}

function updateCompareSegmentAvailability(panel,forecastHour){

if(!forecastTimeline){
return;
}

let row=[...forecastTimeline.querySelectorAll('.compare-timeline-row')]
.find(item=>item.dataset.panelKey===panel.key);

if(!row){
return;
}

let segment=[...row.querySelectorAll('.compare-segment')]
.find(item=>Number(item.dataset.forecastHour)===Number(forecastHour));

if(!segment){
return;
}

setTimelineSegmentAvailability(segment,getCompareImageAvailability(panel,forecastHour),getCompareStandIn(panel,forecastHour));

}

async function probeCompareImageAvailability({retryMissing=false,imageRefreshToken=''}={}){

let seq=retryMissing?compareImageAvailabilitySeq:++compareImageAvailabilitySeq;
let contextKey=getCompareAvailabilityContextKey();

if(contextKey!==compareImageAvailabilityContextKey){
if(retryMissing) return false;
compareImageAvailabilityContextKey=contextKey;
compareImageAvailabilityMap=new Map();
compareImageRefreshTokens=new Map();
}

let jobs=[];
let panels=getTimelinePanels();

currentForecastList.forEach(forecastHour=>{
panels.forEach(panel=>{
let key=getCompareAvailabilityKey(panel.key,forecastHour);

if(
panelHasForecastHour(panel,forecastHour) &&
(retryMissing ? compareImageAvailabilityMap.get(key)==='missing'
: !compareImageAvailabilityMap.has(key) || (panel.twoSources && compareImageAvailabilityMap.get(key)==='missing'))
){
jobs.push({
panel,
forecastHour:Number(forecastHour)
});
}
});
});

if(!retryMissing) renderCompareForecastTimeline();

if(!jobs.length){
return;
}

let changedCurrent=false;
await CDSImagePipeline.runConcurrentRange({
count:jobs.length,
concurrency:typeof getImagePreloadConcurrency==='function'?getImagePreloadConcurrency():IMAGE_PRELOAD_CONCURRENCY,
isCancelled:()=>seq!==compareImageAvailabilitySeq || (retryMissing && document.visibilityState==='hidden'),
task:async index=>{
let job=jobs[index];
let product=getEffectivePanelProduct(job.panel);
let urls=buildPanelImageUrls(job.panel,job.forecastHour);
let exists=false;

if(urls.length){
exists=await urlsExist(urls,{
existenceMode:getProductExistenceMode(product,job.panel.modelId),
imageRefreshToken
});
}

if(seq!==compareImageAvailabilitySeq || (retryMissing && document.visibilityState==='hidden')){
return false;
}

let key=getCompareAvailabilityKey(job.panel.key,job.forecastHour);
if(retryMissing && compareImageAvailabilityMap.get(key)==='available') return true;
compareImageAvailabilityMap.set(
key,
exists?'available':'missing'
);
if(retryMissing && exists){
compareImageRefreshTokens.set(key,imageRefreshToken);
if(Number(currentForecastList[Number(slider.value || 0)])===job.forecastHour) changedCurrent=true;
}
updateCompareSegmentAvailability(job.panel,job.forecastHour);
return true;
}
});

if(retryMissing && changedCurrent && seq===compareImageAvailabilitySeq){
await renderCompareImages();
}
return changedCurrent;
}

function rebuildCompareForecastAxis({
reset=true,
preserveForecastHour=null
}={}){

let oldValue=Number(slider.value || 0);
setCurrentForecastList(buildCompareForecastData());

slider.min=0;
slider.max=currentForecastList.length-1;
slider.step=1;
slider.disabled=currentForecastList.length<=0;

let preservedIndex=getForecastIndexByHour(preserveForecastHour);

if(preservedIndex>=0){
slider.value=String(preservedIndex);
}
else if(reset){
slider.value=0;
}
else{
slider.value=forecastTimelineState.clampIndex(oldValue);
}

updateForecastLabel();
probeCompareImageAvailability();

}

function getValidTimeLabelForForecastHour(forecastHour){

let h=Number(forecastHour || 0);
let utc=getSelectedUTCDate();
let validUTC=new Date(utc.getTime()+h*60*60*1000);
let display=timeMode==='KST'
?new Date(validUTC.getTime()+9*60*60*1000)
:new Date(validUTC.getTime());

let day=pad2(display.getUTCDate());
let hour=pad2(display.getUTCHours());
return `${day}.${hour}`;

}

function getForecastLeadLabelForHour(forecastHour){

if(isRunTimeSliderMode()){
return getRunTimeOffsetLabel(forecastHour);
}

if(!productUsesForecastHour()){
return '단일';
}

return '+'+String(Number(forecastHour || 0)).padStart(3,'0')+'h';

}

function setCompareForecastIndex(index,{
renderImages=true
}={}){

let next=forecastTimelineState.clampIndex(index);

slider.value=String(next);
// 예측경향 달력 보기: 타임라인 예측시간이 곧 기준 리드(유효시각)다.
if(typeof isTrendCalendarMode==='function' && isTrendCalendarMode()){
syncTrendBaseLeadFromTimeline();
}
updateForecastLabel();
updateCompareTimelineActiveLabels();

if(!renderImages){
return;
}

renderCompareImages();

}

function scheduleCompareImageRender(){

if(compareImageRenderFrame!==null){
return;
}

compareImageRenderFrame=requestAnimationFrame(()=>{
compareImageRenderFrame=null;
renderCompareImages();
});

}

function flushScheduledCompareImageRender(){

if(compareImageRenderFrame!==null){
cancelAnimationFrame(compareImageRenderFrame);
compareImageRenderFrame=null;
}

renderCompareImages();

}

function moveCompareForecastSelection(delta){

let max=(currentForecastList.length || 1)-1;

if(max<=0){
return;
}

let current=Number(slider.value || 0);
let next=current+delta;

if(next<0){
next=max;
}
else if(next>max){
next=0;
}

setCompareForecastIndex(next);

}

function stopCompareAnimation(){

if(comparePlayTimer){
clearInterval(comparePlayTimer);
comparePlayTimer=null;
}

updateTimelinePlaybackButtons();

}

function moveForecastSelectionLoop(delta){

let max=(currentForecastList.length || 1)-1;

if(max<=0 || slider.disabled){
return;
}

let current=Number(slider.value || 0);
let next=current+delta;

if(next<0){
next=max;
}
else if(next>max){
next=0;
}

setForecastIndex(next);

}

function moveTimelineSelection(delta){

if(isPanelGridMode()){
moveCompareForecastSelection(delta);
return;
}

moveForecastSelectionLoop(delta);

}

function playTimelineAnimation(){

stopCompareAnimation();

comparePlayTimer=setInterval(()=>{
moveTimelineSelection(1);
},COMPARE_PLAY_INTERVAL_MS);

updateTimelinePlaybackButtons();

}

function toggleTimelineAnimation(){

if(comparePlayTimer){
stopCompareAnimation();
return;
}

playTimelineAnimation();

}

function updateTimelinePlaybackButtons(){

document.querySelectorAll('.timeline-play-toggle').forEach(button=>{
button.textContent=comparePlayTimer?'Ⅱ':'▶';
button.title=comparePlayTimer?'정지':'재생';
button.classList.toggle('is-playing',!!comparePlayTimer);
});

}

// 이전·다음: 글꼴의 꺾쇠(‹ ›)는 작아서 화살표를 직접 그린다.
function setStepArrow(button,label,path){
button.title=label;
button.setAttribute('aria-label',label);
button.innerHTML=`<svg class="timeline-step-arrow" viewBox="0 0 24 24" aria-hidden="true"><path d="${path}"/></svg>`;
}

function renderTimelinePlaybackControls(){

let prev=document.createElement('button');
prev.type='button';
prev.className='timeline-step-button';
setStepArrow(prev,'이전 이미지','M20 12H4M11 5l-7 7 7 7');
prev.onclick=()=>moveTimelineSelection(-1);

let play=document.createElement('button');
play.type='button';
play.className='timeline-play-toggle';
play.textContent=comparePlayTimer?'Ⅱ':'▶';
play.title=comparePlayTimer?'정지':'재생';
play.classList.toggle('is-playing',!!comparePlayTimer);
play.onclick=toggleTimelineAnimation;

let next=document.createElement('button');
next.type='button';
next.className='timeline-step-button';
setStepArrow(next,'다음 이미지','M4 12h16M13 5l7 7-7 7');
next.onclick=()=>moveTimelineSelection(1);

let playback=document.createElement('div');
playback.className='compare-playback-controls timeline-playback-controls';
playback.appendChild(prev);
playback.appendChild(play);
playback.appendChild(next);

return playback;

}

function focusTimelineForKeyboardControl(){

let active=document.activeElement;
let tag=active?.tagName;

if(
tag==='INPUT' ||
tag==='SELECT' ||
tag==='TEXTAREA'
){
active.blur();
}

if(forecastTimeline){

if(!forecastTimeline.hasAttribute('tabindex')){
forecastTimeline.setAttribute('tabindex','-1');
}

try{
forecastTimeline.focus({preventScroll:true});
}
catch(e){
forecastTimeline.focus();
}

}

}

function bindCompareTimelinePointer(track){

let dragging=false;

function indexFromEvent(e){
let rect=track.getBoundingClientRect();
let x=Math.max(0,Math.min(e.clientX-rect.left,rect.width));
let count=currentForecastList.length || 1;
return Math.max(0,Math.min(count-1,Math.floor((x/rect.width)*count)));
}

function apply(e,{renderImages=false,scheduleImages=false}={}){
let index=indexFromEvent(e);
setCompareHoverIndex(index);
setCompareForecastIndex(index,{renderImages});

if(scheduleImages){
scheduleCompareImageRender();
}

}

track.onpointerdown=e=>{
e.preventDefault();
focusTimelineForKeyboardControl();
dragging=true;
track.setPointerCapture?.(e.pointerId);
apply(e,{renderImages:false,scheduleImages:true});
};

track.onpointermove=e=>{
if(!dragging){
return;
}
e.preventDefault();
apply(e,{renderImages:false,scheduleImages:true});
};

track.onpointerup=e=>{
dragging=false;
e.preventDefault();
apply(e,{renderImages:false});
flushScheduledCompareImageRender();
track.releasePointerCapture?.(e.pointerId);
};

track.onpointercancel=()=>{
dragging=false;
flushScheduledCompareImageRender();
};

}

function buildPanelImageUrls(panel,axisHour){

let modelId=panel.modelId;
let baseProduct=panel.product;
let product=getEffectivePanelProduct(panel);
let forecastHour=getPanelLeadHour(panel,axisHour);

if(!product){
return [];
}

let runUTC=panel.runUTC;
// 종합분석 칸은 고를 때의 보조 패널 값(지점 등)을 따로 가진다.
let detailToken=panel.detailToken!==undefined?panel.detailToken:getCurrentAuxToken();
// 종합분석은 다른 산출물과 함께 놓이므로 겨울철 합성도도 세로판 대신 가로 3패널 이미지를 쓴다.
let useWinterVariant=panel.kind!=='overview' && shouldUseWinterCompareVariant(modelId,baseProduct,runUTC);
let patterns=useWinterVariant && !(typeof CDSPublicCharts!=='undefined' && (CDSPublicCharts.usesSource(modelId,runUTC) ||
CDSPublicCharts.supportsReplacement?.(modelId,baseProduct,runUTC)))
?getWinterCompareVariantPatterns(product,modelId)
:null;

return makeChartImageUrls({
product,
modelId,
runUTC,
forecastHour,
detailToken,
patterns,
variant:useWinterVariant?'compare':'normal',
checkAvailability:true
});

}
function getCompareAvailableLeadSummary(panel){

let hours=getForecastHoursForPanel(panel).map(Number);

if(!hours.length){
return '지원 예측시간: 없음';
}

let min=Math.min(...hours);
let max=Math.max(...hours);
let count=hours.length;

return `지원 예측시간: +${String(min).padStart(3,'0')}h ~ +${String(max).padStart(3,'0')}h (${count}개)`;

}

function getCompareDisplayDateTimeForForecastHour(forecastHour,runUTC=getSelectedUTCDate()){

let h=Number(forecastHour || 0);
let validUTC=new Date(runUTC.getTime()+h*60*60*1000);
let display=timeMode==='KST'
?new Date(validUTC.getTime()+9*60*60*1000)
:new Date(validUTC.getTime());

return `${formatDateInputFromUTCParts(display)} ${pad2(display.getUTCHours())}:00 ${timeMode}`;

}

function makeCompareExpectedButMissingMessage(panel,axisHour){

let modelLabel=getPanelMessageTitle(panel);
let productLabel=getCurrentProductLabel(panel.product);
let lead=getPanelLeadHour(panel,axisHour);
let leadLabel=getForecastLeadLabelForHour(lead);
let validTime=getCompareDisplayDateTimeForForecastHour(lead,panel.runUTC);

return (
`${modelLabel}
`+
`${productLabel} / ${validTime} / ${leadLabel}
`+
`모델·산출물·자료시각 조합은 유효하지만 이미지 파일을 찾지 못했습니다.
`+
`가장 최근 cycle이라면 아직 생산 또는 업로드 전일 수 있습니다.`
);

}

// 메시지 첫 줄: 모델비교는 모델 이름, 종합분석은 모델·산출물, 예측경향은 모델·자료시각.
function getPanelMessageTitle(panel){
if(panel.kind==='model') return getModelDisplayLabel(panel.modelId);
return `${getModelDisplayLabel(panel.modelId)} · ${panel.label}`;
}

function getCompareBlockedMessage(panel,axisHour){

let modelId=panel.modelId;
let product=panel.product;
let modelLabel=getPanelMessageTitle(panel);

if(!product){
return `${modelLabel}
현재 선택한 산출자료를 지원하지 않습니다.`;
}

let runUTC=panel.runUTC;

let modelStatus=getEffectiveModelStatus(
modelId,
runUTC,
product
);

if(!modelStatus.available){
return `${modelLabel}
${modelStatus.message}`;
}

let productStatus=getProductArchiveStatus(
product,
modelId,
getPanelRunDateOnly(panel)
);

if(!productStatus.available){
return `${modelLabel}
${productStatus.message}`;
}

let cycleStatus=getCycleSupportStatus(
modelId,
product,
runUTC
);

if(!cycleStatus.supported){
return cycleStatus.message;
}

if(
productUsesForecastHourForModel(product,modelId,runUTC) &&
!panelHasForecastHour(panel,axisHour)
){
return (
`${modelLabel}
`+
`${getForecastLeadLabelForHour(getPanelLeadHour(panel,axisHour))} 예측시간을 지원하지 않습니다.
`+
getCompareAvailableLeadSummary(panel)
);
}

return '';

}


function setCompareLayout(mode,layout=null){

compareLayoutMode=mode==='manual'?'manual':'auto';
compareManualLayout=layout;
normalizeCompareLayout();
renderCompareForecastTimeline();
renderCompareImages();

}

function renderCompareLayoutControl(){

normalizeCompareLayout();

let wrap=document.createElement('div');
wrap.className='compare-layout-control';

let activeLayout=getActiveCompareLayout();
let panelCount=getComparePanelCount();
let btn=document.createElement('button');
btn.type='button';
btn.className='compare-layout-button';
btn.title='이미지 레이아웃 설정';
btn.innerHTML=(
(compareLayoutMode==='manual'
?renderLayoutMiniGrid(activeLayout.cols,activeLayout.rows,activeLayout.filledCount ?? panelCount)
:renderLayoutMiniGrid(getAutoCompareColumns(),Math.ceil(Math.max(1,panelCount||1)/getAutoCompareColumns()),panelCount))+
`<span>${compareLayoutMode==='manual'?activeLayout.label:'자동'}</span>`
);

let menu=document.createElement('div');
menu.className='compare-layout-menu hidden';

let auto=document.createElement('button');
auto.type='button';
auto.className='compare-layout-option'+(compareLayoutMode==='auto'?' active':'');
auto.innerHTML=renderLayoutMiniGrid(getAutoCompareColumns(),Math.ceil(Math.max(1,panelCount||1)/getAutoCompareColumns()),panelCount)+'<span>자동</span>';
auto.onclick=(event)=>{
event.stopPropagation();
setCompareLayout('auto',null);
};
menu.appendChild(auto);

getCompareLayoutOptions(panelCount).forEach(option=>{
let optionButton=document.createElement('button');
optionButton.type='button';
optionButton.className='compare-layout-option'+(
compareLayoutMode==='manual' &&
compareManualLayout &&
compareManualLayout.cols===option.cols &&
compareManualLayout.rows===option.rows
?' active':'');
optionButton.innerHTML=renderLayoutMiniGrid(option.cols,option.rows,option.filledCount ?? panelCount)+`<span>${option.label}</span>`;
optionButton.onclick=(event)=>{
event.stopPropagation();
setCompareLayout('manual',option);
};
menu.appendChild(optionButton);
});

btn.onclick=(event)=>{
event.stopPropagation();
menu.classList.toggle('hidden');
};

wrap.appendChild(btn);
wrap.appendChild(menu);

return wrap;

}

function renderFitToScreenToggle({checked,onChange}){

let fitLabel=document.createElement('label');
fitLabel.className='compare-fit-toggle';
let fitCheckbox=document.createElement('input');
fitCheckbox.type='checkbox';
fitCheckbox.checked=checked;
fitCheckbox.onchange=()=>onChange(fitCheckbox.checked);
let fitText=document.createElement('span');
fitText.textContent='화면에 맞춤';
fitLabel.appendChild(fitCheckbox);
fitLabel.appendChild(fitText);
return CDSViewerFit.control(fitLabel,{onChange:checked=>{fitCheckbox.checked=checked;onChange(checked);}});

}

function renderCompareControls(){

let controls=document.createElement('div');
controls.className='compare-controls';

let fitLabel=renderFitToScreenToggle({
checked:compareFitToScreen,
onChange:checked=>{
compareFitToScreen=checked;
renderCompareImages();
}
});

let layoutControl=renderCompareLayoutControl();

let playback=renderTimelinePlaybackControls();

controls.appendChild(CDSModelSchedule.button());
controls.appendChild(CDSChartMagnifier.button());
controls.appendChild(CDSChartCapture.button());
controls.appendChild(fitLabel);
controls.appendChild(layoutControl);
controls.appendChild(playback);

return controls;

}

function renderSingleTimelineControls(){

let controls=document.createElement('div');
controls.className='compare-controls single-controls';
controls.appendChild(CDSModelSchedule.button());
controls.appendChild(CDSChartMagnifier.button());
controls.appendChild(CDSChartCapture.button());

if(typeof renderAnalysisResolutionToggle==='function'){
let resolutionToggle=renderAnalysisResolutionToggle();

if(resolutionToggle){
controls.appendChild(resolutionToggle);
}
}

controls.appendChild(renderFitToScreenToggle({
checked:singleFitToScreen,
onChange:checked=>{
singleFitToScreen=checked;
syncSingleImageFitMode();
}
}));

controls.appendChild(renderTimelinePlaybackControls());

return controls;

}

function renderTimelineTopControls(){

if(!timelineTopControls){
return;
}

timelineTopControls.innerHTML='';
timelineTopControls.classList.remove('hidden');

timelineTopControls.appendChild(
isPanelGridMode()
?renderCompareControls()
:renderSingleTimelineControls()
);

}

function updateCompareHoverVisuals(){

if(!forecastTimeline){
return;
}

let list=forecastTimeline.querySelector('.compare-timeline-list');
let isHovering=compareHoverIndex!==null && compareHoverIndex!==undefined;
let activeIndex=Number(slider.value || 0);

if(list){
list.classList.toggle('is-hovering',isHovering);
}

let segments=[...forecastTimeline.querySelectorAll('.compare-segment')];

segments.forEach(seg=>{
seg.classList.remove('hover-sync','hover-time-label','hover-lead-label');
});

// 두 자료의 줄: 현재 위치에 손을 올려도 노란색은 보이는 자료의 줄 하나만 남긴다.
if(!isHovering || (list?.classList.contains('source-timeline-list') && Number(compareHoverIndex)===activeIndex)){
return;
}

let sameIndex=segments.filter(seg=>
Number(seg.dataset.index)===Number(compareHoverIndex)
);

sameIndex.forEach(seg=>{
seg.classList.add('hover-sync');
});

/*
현재 선택된 시각 라벨은 항상 노란색 active label로 유지한다.
따라서 hover가 active index 위에 있을 때는 lavender hover label을 별도로 만들지 않는다.
*/
if(Number(compareHoverIndex)===activeIndex){
return;
}

if(sameIndex.length){
sameIndex[0].classList.add('hover-time-label');
sameIndex[sameIndex.length-1].classList.add('hover-lead-label');
}

}

function setCompareHoverIndex(index){

if(index===null || index===undefined){
compareHoverIndex=null;
}
else{
compareHoverIndex=Number(index);
}

updateCompareHoverVisuals();

}

function getTimelineLabelLeftPercent(index,count){

if(count<=1){
return 50;
}

return ((Number(index)+0.5)/count)*100;

}

function createCompareTimelineLabel(type,index,count,forecastHour){

let label=document.createElement('div');
let isTime=type==='time';
label.className='compare-active-label '+(isTime?'compare-active-time':'compare-active-lead');

label.textContent=isTime
?getValidTimeLabelForForecastHour(forecastHour)
:getForecastLeadLabelForHour(forecastHour);

let leftPercent=getTimelineLabelLeftPercent(index,count)+'%';
label.style.left=leftPercent;
label.style.setProperty('--label-left',leftPercent);

return label;

}

function updateCompareTimelineActiveLabels(){

if(!forecastTimeline){
return;
}

let count=currentForecastList.length || 1;
let activeIndex=Number(slider.value || 0);
activeIndex=Math.max(0,Math.min(activeIndex,count-1));
let activeForecastHour=currentForecastList[activeIndex] ?? 0;

let rows=[...forecastTimeline.querySelectorAll('.compare-timeline-row')];

rows.forEach((row,rowIndex)=>{
let isFirstRow=rowIndex===0;
let isLastRow=rowIndex===rows.length-1;
let isShownRow=!row.dataset?.source || isShownTimelineRow(row.dataset.source);

row.querySelectorAll('.compare-segment').forEach(seg=>{
let isActive=isShownRow && Number(seg.dataset.index)===activeIndex;
seg.classList.toggle('active',isActive);
seg.classList.remove('active-time-label','active-lead-label');

if(isActive && isFirstRow){
seg.classList.add('active-time-label');
}

if(isActive && isLastRow){
seg.classList.add('active-lead-label');
}

});
});

forecastTimeline.querySelectorAll('.compare-active-label').forEach(label=>{
label.remove();
});

let tracks=[...forecastTimeline.querySelectorAll('.compare-track')];

if(tracks.length){
tracks[0].appendChild(
createCompareTimelineLabel('time',activeIndex,count,activeForecastHour)
);
tracks[tracks.length-1].appendChild(
createCompareTimelineLabel('lead',activeIndex,count,activeForecastHour)
);
}

if(typeof markShownEcmwfRow==='function') markShownEcmwfRow();
updateCompareHoverVisuals();

}

function renderCompareForecastTimeline(){

if(!forecastTimeline){
return;
}

let shell=forecastTimeline.closest('.forecast-shell');
let bar=forecastTimeline.closest('.forecast-bar');

if(shell){
shell.classList.add('compare-active');
}

if(bar){
bar.classList.add('compare-active');
}

forecastTimeline.classList.add('compare-timeline');
forecastTimeline.classList.remove('single-timeline');
forecastTimeline.innerHTML='';

let count=currentForecastList.length || 1;
let activeIndex=Number(slider.value || 0);
activeIndex=Math.max(0,Math.min(activeIndex,count-1));

let list=document.createElement('div');
list.className='compare-timeline-list';

renderTimelineTopControls();

compareHoverIndex=null;

let panels=getTimelinePanels();

panels.forEach((panel,rowIndex)=>{

let isFirstRow=rowIndex===0;
let isLastRow=rowIndex===panels.length-1;

let row=document.createElement('div');
row.className='compare-timeline-row';
row.dataset.panelKey=panel.key;
row.dataset.modelId=panel.modelId;
if(panel.twoSources) row.dataset.twoSources='true';

let info=document.createElement('div');
info.className='compare-row-info';
let rowLabel=document.createElement('div');
rowLabel.className='compare-row-model';
rowLabel.textContent=panel.timelineLabel;
info.appendChild(rowLabel);
info.title=panel.label;

let track=document.createElement('div');
track.className='compare-track';
track.style.gridTemplateColumns=`repeat(${count}, minmax(0, 1fr))`;

for(let i=0;i<count;i++){
let fh=currentForecastList[i] ?? 0;
let availability=getCompareImageAvailability(panel,fh);
let seg=document.createElement('button');
seg.type='button';

let classes=[
'compare-segment',
'state-'+availability
];

if(i===activeIndex){
classes.push('active');
if(isFirstRow){classes.push('active-time-label');}
if(isLastRow){classes.push('active-lead-label');}
}

if(i===0){classes.push('edge-start');}
if(i===count-1){classes.push('edge-end');}

seg.className=classes.join(' ');
seg.dataset.index=String(i);
seg.dataset.forecastHour=String(Number(fh));
seg.dataset.time=getValidTimeLabelForForecastHour(fh);
seg.dataset.lead=getForecastLeadLabelForHour(fh);
setTimelineSegmentAvailability(seg,availability,getCompareStandIn(panel,fh));
seg.onclick=()=>{
focusTimelineForKeyboardControl();
setCompareForecastIndex(i);
};
seg.onmouseenter=()=>setCompareHoverIndex(i);
track.appendChild(seg);
}

let activeForecastHour=currentForecastList[activeIndex] ?? 0;

if(isFirstRow){
track.appendChild(
createCompareTimelineLabel('time',activeIndex,count,activeForecastHour)
);
}

if(isLastRow){
track.appendChild(
createCompareTimelineLabel('lead',activeIndex,count,activeForecastHour)
);
}

track.onmouseleave=()=>setCompareHoverIndex(null);
bindCompareTimelinePointer(track);

row.appendChild(info);
row.appendChild(track);
list.appendChild(row);

});

syncCompareRowLabelWidth(list,panels);
forecastTimeline.appendChild(list);
if(typeof markShownEcmwfRow==='function') markShownEcmwfRow();
updateCompareHoverVisuals();

}

// 줄 이름(종합분석의 산출물 이름 등)이 기본 폭보다 길면 가장 긴 이름에 맞춰 슬라이더 폭을 줄인다.
const COMPARE_ROW_LABEL_MIN_WIDTH=70;
let compareRowLabelCanvas=null;
function measureCompareRowLabel(text,reference){
compareRowLabelCanvas=compareRowLabelCanvas || document.createElement('canvas');
let ctx=compareRowLabelCanvas.getContext('2d');
let style=reference?getComputedStyle(reference):null;
ctx.font=style?`${style.fontWeight} ${style.fontSize} ${style.fontFamily}`:'800 11px sans-serif';
return ctx.measureText(text || '').width;
}
function syncCompareRowLabelWidth(list,panels){
if(!list) return;
let reference=list.querySelector('.compare-row-model');
let widest=Math.max(0,...panels.map(panel=>measureCompareRowLabel(panel.widestTimelineLabel || panel.timelineLabel,reference)));
let width=Math.ceil(widest+8);
list.classList.toggle('wide-row-labels',width>COMPARE_ROW_LABEL_MIN_WIDTH);
if(width>COMPARE_ROW_LABEL_MIN_WIDTH) list.style.setProperty('--compare-row-label-width',width+'px');
else list.style.removeProperty('--compare-row-label-width');
}

function renderComparePlaceholder(text){

let box=document.createElement('div');
box.className='compare-placeholder';
box.textContent=text;
return box;

}

let compareHeightSyncTimer=null;

function clearCompareImageItemHeights(){

document.querySelectorAll('.compare-image-item').forEach(item=>{
item.style.minHeight='';
});

}

function syncCompareImageItemHeights(){

if(!chartImages.classList.contains('compare-images')){
return;
}

let items=[...chartImages.querySelectorAll('.compare-image-item')];

items.forEach(item=>{
item.style.minHeight='';
});

// 종합분석은 산출물마다 이미지 크기가 달라 전체를 같은 높이로 맞추면 빈 칸이 커진다(행마다 자연스럽게 맞춘다).
// 비율 기반 자동 배치는 칸 크기를 직접 정하므로 건드리지 않는다.
if(compareLayoutMode!=='auto' || items.length<=1 || (typeof isOverviewMode==='function' && isOverviewMode()) ||
chartImages.classList.contains('justified-layout')){
return;
}

let maxHeight=0;

items.forEach(item=>{
maxHeight=Math.max(maxHeight,item.offsetHeight);
});

if(maxHeight>0){
items.forEach(item=>{
item.style.minHeight=maxHeight+'px';
});
}

}

function scheduleCompareImageItemHeightSync(){

if(compareHeightSyncTimer){
cancelAnimationFrame(compareHeightSyncTimer);
}

compareHeightSyncTimer=requestAnimationFrame(()=>{
compareHeightSyncTimer=requestAnimationFrame(()=>{
compareHeightSyncTimer=null;
syncCompareImageItemHeights();
});
});

}

function trackCompareProductViewAnalytics(payload){
if(!payload || !window.CDSAnalytics?.trackProductView){
return;
}

let modelId=payload.modelId || '';
let product=payload.product || null;
let forecastHour=payload.forecastHour ?? '';
let detailToken='';

try{
detailToken=typeof getCurrentAuxToken==='function' ? (getCurrentAuxToken() || '') : '';
}
catch(error){
detailToken='';
}
let detailLabel=typeof getAnalyticsDetailLabel==='function' ? getAnalyticsDetailLabel(detailToken) : '';
// 종합분석은 칸마다 고른 지점이 다르므로 현재 보조 패널 값이 아니라 그 칸의 값을 쓴다.
if(payload.panelDetail && payload.panelDetail.token!==detailToken){
detailToken=payload.panelDetail.token;
detailLabel=payload.panelDetail.label;
}
let grid=!detailToken && !payload.missing && typeof getEcmwfGridDetail==='function' ? getEcmwfGridDetail(modelId,product,payload.runUTC,forecastHour) : null;
if(grid) ({token:detailToken,label:detailLabel}=grid);

let category=product?.category || '';
let productId=product?.id || currentProduct || '';
let productKey=[
currentMainMenu || '',
category,
productId,
modelId,
detailToken
].filter(Boolean).join('|');

let track=payload.missing ? window.CDSAnalytics.trackProductMissing : window.CDSAnalytics.trackProductView;
if(!track) return;
let viewContext=payload.viewContext || 'compare';
track({
analytics_key:[productKey,forecastHour,viewContext].filter(value=>value!=='' && value!==undefined).join('|'),
product_key:productKey,
menu:currentMainMenu || '',
category,
product_id:productId,
product_name:product?.label || productId,
screen_category:typeof getCurrentCategory==='function' ? getCurrentCategory() || '' : '',
model_id:modelId,
model_name:typeof getAnalyticsModelLabel==='function' ? getAnalyticsModelLabel(modelId) : modelId,
forecast_hour:Number(forecastHour),
run_utc:payload.runUTC instanceof Date && !Number.isNaN(payload.runUTC.getTime()) ? payload.runUTC.toISOString() : '',
valid_utc:payload.runUTC instanceof Date && !Number.isNaN(payload.runUTC.getTime())
?new Date(payload.runUTC.getTime()+Number(forecastHour || 0)*3600000).toISOString():'',
analytics_version:4,
load_ms:payload.loadMs,
detail_token:detailToken,
detail_label:detailLabel,
view_context:viewContext,
image_source:window.CDSAnalytics.sourceFromUrl(payload.urls?.[0] || ''),
url_count:Array.isArray(payload.urls) ? payload.urls.length : 0,
loaded_count:Number(payload.loadedCount || 0)
});
}

async function renderCompareImages(){

normalizeCompareLayout();

let requestId=++forecastDisplayRequest;
let index=Number(slider.value || 0);
let fh=currentForecastList[index] ?? 0;

setViewerLoading(false);
modelStatus.textContent='';
modelStatus.classList.add('hidden');

chartImages.classList.remove('hidden');
chartImages.classList.remove('single-images');
chartImages.classList.add('compare-images');
chartImages.classList.toggle('fit-screen',compareFitToScreen);
chartImages.classList.toggle('fixed-size',!compareFitToScreen);
chartImages.classList.toggle('layout-auto',compareLayoutMode==='auto');
chartImages.classList.toggle('layout-manual',compareLayoutMode==='manual');
let panels=getComparePanels();
chartImages.classList.toggle('compare-single',panels.length<=1);

let activeLayout=getActiveCompareLayout();
chartImages.style.setProperty('--compare-columns',String(activeLayout.cols));

if(!panels.length){
showViewerMessage(typeof getEmptyPanelMessage==='function'?getEmptyPanelMessage():'비교할 모델을 선택해 주세요.');
return;
}

let viewContext=typeof getViewModeKey==='function'?getViewModeKey():'compare';
let panelDetail=panel=>panel.kind==='overview'?{token:panel.detailToken || '',label:panel.detailLabel || ''}:undefined;

let itemPromises=panels.map(async panel=>{
let startedAt=Date.now();
let modelId=panel.modelId;
let lead=getPanelLeadHour(panel,fh);

let item=document.createElement('div');
item.className='compare-image-item';
item.dataset.panelKey=panel.key;

let blockedMessage=getCompareBlockedMessage(panel,fh);

if(blockedMessage){
item.appendChild(renderComparePlaceholder(blockedMessage));
return item;
}

let product=panel.product;
let runUTC=panel.runUTC;
let urls=buildPanelImageUrls(panel,fh);
let refreshToken=compareImageRefreshTokens.get(getCompareAvailabilityKey(panel.key,fh));
if(refreshToken) urls=addImageRefreshTokenToUrls(urls,refreshToken);

if(!urls.length){
let message=typeof CDSPublicCharts!=='undefined' && CDSPublicCharts.usesSource(modelId,runUTC,lead)
?makeCompareExpectedButMissingMessage(panel,fh)
:`${getPanelMessageTitle(panel)}\n이미지 URL을 생성하지 못했습니다.`;
item.appendChild(renderComparePlaceholder(message));
if(typeof CDSPublicCharts!=='undefined' && CDSPublicCharts.usesSource(modelId,runUTC,lead)){
item._cdsAnalyticsPayload={modelId,product,runUTC,forecastHour:lead,urls,loadedCount:0,missing:true,viewContext,panelDetail:panelDetail(panel)};
}
return item;
}

let stack=document.createElement('div');
stack.className='compare-image-stack';

let prepared=await Promise.all(
urls.map(url=>createDecodedDisplayImage(url))
);

let loadedImages=prepared.filter(Boolean);

loadedImages.forEach(img=>{
stack.appendChild(img);
});

if(!loadedImages.length){
item.appendChild(renderComparePlaceholder(makeCompareExpectedButMissingMessage(panel,fh)));
item._cdsAnalyticsPayload={modelId,product,runUTC,forecastHour:lead,urls,loadedCount:0,missing:true,loadMs:Date.now()-startedAt,viewContext,panelDetail:panelDetail(panel)};
return item;
}

item.classList.toggle('compare-top-aligned',shouldTopAlignCompareImage(panel,loadedImages));

if(loadedImages.length<urls.length && getProductExistenceMode(product,modelId)!=='any'){
let warn=document.createElement('div');
warn.className='compare-inline-warning';
warn.textContent='일부 이미지 로드 실패';
stack.appendChild(warn);
}

item.appendChild(stack);
item._cdsAnalyticsPayload={
modelId,
product,
runUTC,
forecastHour:lead,
urls,
loadedCount:loadedImages.length,
loadMs:Date.now()-startedAt,
viewContext,
panelDetail:panelDetail(panel)
};
return item;

});

let items=await Promise.all(itemPromises);

if(requestId!==forecastDisplayRequest){
return;
}

items.forEach((item,index)=>appendWinterPrecipitationNotice(
item,panels[index].modelId,panels[index].product,panels[index].runUTC
));

let mobileColumns=getMobileCompareImageColumns(items);
if(mobileColumns){
chartImages.style.setProperty('--compare-columns',String(mobileColumns));
chartImages.classList.toggle('mobile-portrait-grid',mobileColumns===2);
}
else{
chartImages.classList.remove('mobile-portrait-grid');
}

clearCompareImageItemHeights();
chartImages.replaceChildren(...items);
// PC '화면에 맞춤'+'자동'이면 이미지 비율과 화면 크기로 줄을 나눈다(순서는 그대로).
if(typeof CDSCompareAutoLayout!=='undefined') CDSCompareAutoLayout.apply();
revealPreparedImages(chartImages);
scheduleCompareImageItemHeightSync();
items.forEach(item=>trackCompareProductViewAnalytics(item._cdsAnalyticsPayload));
prepareNeighbourStackedImages(panels,index);

}

// 세로로 쌓아 보여 주는 겨울 강수 합성도는 다음·이전 시간을 미리 쌓아, 시간을 넘길 때 바로 나오게 한다.
function prepareNeighbourStackedImages(panels,index){
if(typeof chartImageLoader==='undefined') return;
let count=currentForecastList.length;
let hours=[1,2,-1,3].map(step=>currentForecastList[(index+step+count)%count]);
let urls=[...new Set(hours)].flatMap(hour=>panels.flatMap(panel=>{
if(getCompareBlockedMessage(panel,hour)) return [];
let token=compareImageRefreshTokens.get(getCompareAvailabilityKey(panel.key,hour));
let panelUrls=buildPanelImageUrls(panel,hour);
return token ? addImageRefreshTokenToUrls(panelUrls,token) : panelUrls;
}));
chartImageLoader.prepareStackedImages(urls);
}

function updateCompareChart(){

normalizeCompareModels();

if(!getComparePanelCount()){
resetForecastImageCache();
setForecastLoadStates(['missing']);
showViewerMessage(typeof getEmptyPanelMessage==='function'?getEmptyPanelMessage():'현재 산출물을 비교할 수 있는 모델이 없습니다.');
return;
}

renderModels();
renderCompareImages();

}
