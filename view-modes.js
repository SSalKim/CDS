/*
종합분석·예측경향 모드. 모델비교와 함께 세 모드 중 하나만 켤 수 있다.
- 종합분석: 모델 1개에 대해 체크박스로 고른 산출물 여러 장을 한 번에 본다(분류를 넘나들어 고를 수 있고,
  보조 패널(지점 등)이 있는 산출물은 고른 지점까지 함께 기억한다).
- 예측경향: 모델 1개·산출물 1개에 대해 같은 비교시점(유효시각)을 예측한 cycle들을 비교한다.
  슬라이더 보기: 선택한 자료시각(최신)이 왼쪽 끝, 오른쪽으로 갈수록 이전 cycle(예측시간은 그만큼 길어진다).
  달력 보기: 같은 cycle들을 한 화면에 모두 띄운다(최신 cycle이 왼쪽).
격자 그리기는 compare-mode.js의 panel 공통 렌더링을 그대로 쓴다.
*/

// 모델비교 최대 개수(app.js COMPARE_MAX_MODELS)와 같다. app.js가 나중에 실행되므로 값을 직접 둔다.
const OVERVIEW_MAX_PRODUCTS=10;
// 예측경향에서 찾아볼 가장 긴 예측시간. 이보다 긴 리드는 어느 모델도 만들지 않는다.
const TREND_MAX_LEAD_HOURS=400;

let overviewMode=false;
let overviewSelections=[];  // [{category, id, aux, auxLabel}] 고른 순서대로
let trendMode=false;
let trendView='slider';     // 'slider' | 'calendar'
let trendBaseLead=0;        // 선택한 자료시각 기준 예측시간. 비교시점 = 자료시각 + trendBaseLead
let trendRunCache={key:'',runs:[]};

function isOverviewMode(){
return !!overviewMode;
}

function isTrendMode(){
return !!trendMode;
}

function isTrendSliderMode(){
return !!trendMode && trendView==='slider';
}

function isTrendCalendarMode(){
return !!trendMode && trendView==='calendar';
}

function getViewModeKey(){
if(modelCompareMode) return 'compare';
if(overviewMode) return 'overview';
if(trendMode) return 'trend-'+trendView;
return 'single';
}

function getEmptyPanelMessage(){
if(overviewMode) return '산출물 목록에서 함께 볼 산출물을 체크해 주세요.';
if(trendMode) return '이 비교시점을 예측한 cycle이 없습니다.';
return '비교할 모델을 선택해 주세요.';
}

function supportsViewModesInCurrentMenu(){
return typeof supportsModelCompareInCurrentMenu==='function' && supportsModelCompareInCurrentMenu();
}

function closeViewModePicker(){
if(typeof CDSSelectPicker!=='undefined') CDSSelectPicker.close({focus:false});
}

function disableViewModes(){
closeViewModePicker();
overviewMode=false;
overviewSelections=[];
trendMode=false;
trendRunCache={key:'',runs:[]};
}

// 다른 모드를 켜기 전에 나머지 모드를 끈다(세 모드는 동시에 켤 수 없다).
function turnOffOtherViewModes(keep){
if(keep!=='compare' && modelCompareMode){
modelCompareMode=false;
compareModels=[];
}
if(keep!=='overview'){
overviewMode=false;
overviewSelections=[];
}
if(keep!=='trend'){
trendMode=false;
}
closeViewModePicker();
stopCompareAnimation();
}

function refreshAfterViewModeChange(preserveForecastHour){
refreshView({
updateCategories:false,
updateProducts:true,
updateHours:true,
resetSlider:true,
preserveForecastHour,
updateChartAfter:true
});
}

/* ---------- 종합분석 ---------- */

function getOverviewSelectionKey(selection){
return `${selection.category}:${selection.id}:${selection.aux || ''}`;
}

function isOverviewProductSelected(categoryId,productId){
return overviewSelections.some(item=>item.category===categoryId && item.id===productId);
}

function getCategoryLabel(categoryId){
let category=typeof getActiveCategories==='function'
?getActiveCategories().find(item=>item.id===categoryId)
:null;
return category?.name || category?.label || categoryId;
}

function getCurrentAuxItemLabel(){
if(typeof getCurrentAuxConfig!=='function' || typeof getCurrentAuxToken!=='function') return '';
let token=getCurrentAuxToken();
if(!token) return '';
let item=getCurrentAuxConfig()?.items?.find(entry=>entry.type==='item' && entry.value===token);
return item?.label || String(token);
}

// 지금 화면의 산출물(분류+산출물)과 같은 선택은 보조 패널에서 고른 지점을 따라간다.
function syncOverviewAuxFromCurrent(){
let categoryId=getCurrentCategory();
let token=typeof getCurrentAuxToken==='function'?getCurrentAuxToken():null;
let label=token?getCurrentAuxItemLabel():'';
for(let selection of overviewSelections){
if(selection.category===categoryId && selection.id===currentProduct){
selection.aux=token || null;
selection.auxLabel=label;
}
}
}

function formatOverviewSelectionLabel(selection){
let product=getProductByIdInCategory(selection.category,selection.id);
let categoryLabel=getCategoryLabel(selection.category);
let productLabel=product?.label || selection.id;
let parts=[categoryLabel];
if(productLabel!==categoryLabel) parts.push(productLabel);
if(selection.auxLabel) parts.push(selection.auxLabel);
return parts.join(' > ');
}

// 종합분석을 켤 때 처음 보여 줄 산출물: 아시아 500hPa·850hPa 상당온위 + 한반도 누적강수량.
const OVERVIEW_DEFAULT_PRODUCTS=[
{category:'asia',id:'gph500'},
{category:'asia',id:'ept850'},
{category:'hkor',id:'acptot'}
];

/*
다른 모드에서 보던 산출물을 맨 앞에 두고, 그 뒤에 기본 산출물 중 지금 모델이 지원하는 것을 붙인다(중복은 뺀다).
보던 산출물이 화면의 기준 산출물(분류 드롭다운·보조 패널이 따라가는 산출물)로 남으므로
분류도 바꾸지 않고, 보던 지점 등 보조 선택도 그대로 이어진다.
*/
function getDefaultOverviewSelections(){
let selections=[];
let product=getCurrentProduct();
if(product) selections.push({category:product.category,id:product.id,aux:null,auxLabel:''});
for(let item of OVERVIEW_DEFAULT_PRODUCTS){
if(selections.some(entry=>entry.category===item.category && entry.id===item.id)) continue;
if(!getOverviewProductForModel(item,currentModel)) continue;
selections.push({category:item.category,id:item.id,aux:null,auxLabel:''});
}
return selections.slice(0,OVERVIEW_MAX_PRODUCTS);
}

function toggleOverviewMode(){
if(!supportsViewModesInCurrentMenu()) return;
let previousForecastHour=getSelectedTimelineHourForPreserve();
invalidateSelectionAsyncWork({latest:false,aux:false});
let next=!overviewMode;
turnOffOtherViewModes('overview');
overviewMode=next;
overviewSelections=next?getDefaultOverviewSelections():[];
if(next) syncOverviewAuxFromCurrent();
refreshAfterViewModeChange(previousForecastHour);
}

function removeOverviewSelection(selection){
if(overviewSelections.length<=1) return false;
overviewSelections=overviewSelections.filter(item=>item!==selection);
// 지금 화면의 산출물을 뺐으면 같은 분류에 남은 다른 선택으로 옮긴다(보조 패널이 그 산출물을 따라간다).
if(selection.category===getCurrentCategory() && selection.id===currentProduct){
let next=overviewSelections.find(item=>item.category===getCurrentCategory());
if(next) currentProduct=next.id;
}
let previousForecastHour=getSelectedTimelineHourForPreserve();
invalidateSelectionAsyncWork({latest:false,aux:false});
refreshAfterViewModeChange(previousForecastHour);
return true;
}

/*
산출물 체크. 지금 모델이 지원하지 않는 산출물이면 단일 화면과 같은 안내(지원 모델로 이동할까요?)를 띄운다.
새로 고른 산출물이 화면의 기준 산출물이 되어 보조 패널(지점 등)을 고를 수 있다. 최소 1개는 남긴다.
*/
async function toggleOverviewProduct(categoryId,productId){
let existing=overviewSelections.filter(item=>item.category===categoryId && item.id===productId);
if(existing.length){
if(overviewSelections.length-existing.length<1) return false;
overviewSelections=overviewSelections.filter(item=>!existing.includes(item));
if(categoryId===getCurrentCategory() && productId===currentProduct){
let next=overviewSelections.find(item=>item.category===categoryId);
if(next) currentProduct=next.id;
}
}
else{
if(overviewSelections.length>=OVERVIEW_MAX_PRODUCTS){
showViewerNotice(`종합분석은 최대 ${OVERVIEW_MAX_PRODUCTS}개 산출물까지 고를 수 있습니다.`);
return false;
}
let product=getProductByIdInCategory(categoryId,productId);
if(!product) return false;
if(typeof confirmProductModelSwitch==='function'){
let decision=await confirmProductModelSwitch(product);
if(!decision?.accepted) return false;
if(decision.modelId && decision.modelId!==currentModel) currentModel=decision.modelId;
if(decision.runUTC) setRunControlsToUTCAllowUnsupported(decision.runUTC);
}
overviewSelections.push({category:categoryId,id:productId,aux:null,auxLabel:''});
if(categoryId===getCurrentCategory()) currentProduct=productId;
}
let previousForecastHour=getSelectedTimelineHourForPreserve();
invalidateSelectionAsyncWork({latest:false,aux:false});
refreshAfterViewModeChange(previousForecastHour);
return true;
}

function getOverviewProductForModel(selection,modelId){
let product=getProductByIdInCategory(selection.category,selection.id);
if(!product) return null;
// 모델별 분류 전환(예: 지역모델 전용 분류)이 있으면 같은 산출물을 그 분류에서 찾는다.
let redirects=typeof getActiveCategoryRedirectByModel==='function'
?getActiveCategoryRedirectByModel()?.[modelId]
:null;
let redirected=redirects?.[selection.category]
?getProductByIdInCategory(redirects[selection.category],selection.id)
:null;
let candidate=redirected || product;
return productSupportsModel(candidate,modelId)?candidate:null;
}

function getOverviewPanels(){
syncOverviewAuxFromCurrent();
let runUTC=getSelectedUTCDate();
return overviewSelections.map(selection=>{
let product=getProductByIdInCategory(selection.category,selection.id);
let productLabel=product?getCurrentProductLabel(product):selection.id;
let auxSuffix=selection.auxLabel?' '+selection.auxLabel:'';
return {
key:`${currentModel}:${getOverviewSelectionKey(selection)}`,
kind:'overview',
modelId:currentModel,
product:getOverviewProductForModel(selection,currentModel),
runUTC,
leadOffset:0,
detailToken:selection.aux || null,
detailLabel:selection.auxLabel || '',
label:productLabel+auxSuffix,
timelineLabel:(product?.label || selection.id)+auxSuffix
};
});
}

function getOverviewSummaryLabel(){
let count=overviewSelections.length;
if(!count) return '산출물 선택';
let first=getProductByIdInCategory(overviewSelections[0].category,overviewSelections[0].id);
let firstLabel=first?.label || overviewSelections[0].id;
return count===1?firstLabel:`${firstLabel} 외 ${count-1}개`;
}

// 종합분석 중에는 드롭다운에 "선택 요약"을 보여 준다(값이 비어 있어 change 처리에는 영향이 없다).
function applyOverviewSelectSummary(){
let select=document.getElementById('productSelect');
if(!select) return;
select.querySelector('option[data-overview-summary]')?.remove();
if(!overviewMode) return;
let option=document.createElement('option');
option.value='';
option.hidden=true;
option.dataset.overviewSummary='true';
option.textContent=getOverviewSummaryLabel();
select.prepend(option);
select.selectedIndex=0;
}

// 산출물 목록(select-picker.js)의 여러 개 고르기 설정. 종합분석일 때만 켠다.
function getOverviewPickerConfig(){
if(!overviewMode) return null;
let categoryId=getCurrentCategory();
return {
title:'선택된 산출물',
count:`${overviewSelections.length}/${OVERVIEW_MAX_PRODUCTS}`,
isChecked:value=>isOverviewProductSelected(categoryId,value),
onToggle:value=>toggleOverviewProduct(categoryId,value),
// 지금 펼친 목록 밖(다른 분류)에서 고른 산출물만 위에 한 줄씩 보여 준다.
pinned:()=>overviewSelections.filter(item=>item.category!==categoryId).map(item=>({
label:formatOverviewSelectionLabel(item),
locked:overviewSelections.length<=1,
onRemove:()=>removeOverviewSelection(item)
}))
};
}

/* ---------- 예측경향 ---------- */

function toggleTrendMode(){
if(!supportsViewModesInCurrentMenu()) return;
let wasOn=trendMode;
// 켜는 순간의 예측시간이 기준 리드가 된다. 끌 때는 그 리드로 돌아간다.
let lead=wasOn?trendBaseLead:(getSelectedTimelineHourForPreserve() ?? 0);
invalidateSelectionAsyncWork({latest:false,aux:false});
turnOffOtherViewModes('trend');
trendMode=!wasOn;
trendBaseLead=Number(lead) || 0;
trendRunCache={key:'',runs:[]};
refreshAfterViewModeChange(trendBaseLead);
}

function setTrendView(view){
if(!trendMode || view===trendView || !['slider','calendar'].includes(view)) return;
syncTrendBaseLeadFromTimeline();
invalidateSelectionAsyncWork({latest:false,aux:false});
stopCompareAnimation();
trendView=view;
refreshAfterViewModeChange(trendBaseLead);
}

// 달력 보기에서는 타임라인(선택한 자료시각의 예측시간)이 곧 기준 리드다.
function syncTrendBaseLeadFromTimeline(){
if(isTrendCalendarMode()){
let hour=getSelectedTimelineHourForPreserve();
if(Number.isFinite(hour) && hour>=0) trendBaseLead=hour;
}
}

function getTrendValidUTC(){
return new Date(getSelectedUTCDate().getTime()+trendBaseLead*3600000);
}

/*
이 cycle에 이 산출물 이미지가 있을 수 있는가. 자체 생산 이미지는 48시간 공개 기간 안에서만 있고,
그 뒤에는 기상청 원본(UKMO 등)이 있는 모델만 남는다.
*/
function trendProductSupportedAt(modelId,product,runUTC){
if(!product) return false;
let charts=typeof CDSPublicCharts!=='undefined'?CDSPublicCharts:null;
if(charts?.usesSource(modelId,runUTC)){
if(!charts.publicWindowExpired?.(modelId,runUTC)) return charts.supportsProduct(modelId,product);
return !!product.patternByModel?.[modelId];
}
if(charts?.supportsReplacement?.(modelId,product,runUTC)){
return true;
}
return !!product.patternByModel?.[modelId];
}

// 자체 생산(공개) 이미지를 쓰는 cycle이면 그 이미지가 색인에 있는지(true/false), 아니면 null.
function trendPublicImageState(modelId,product,runUTC,lead){
let charts=typeof CDSPublicCharts!=='undefined'?CDSPublicCharts:null;
if(!charts) return null;
let publicSource=(charts.usesSource(modelId,runUTC,lead) || charts.ownsProduct?.(modelId,product)) && !charts.publicWindowExpired?.(modelId,runUTC);
let replacement=!publicSource && charts.supportsReplacement?.(modelId,product,runUTC);
if(!publicSource && !replacement) return null;
let found=charts.resolveUrls({modelId,product,runUTC,forecastHour:lead,detail:getCurrentAuxToken?.()}).length>0 ||
(modelId==='ecmwf' && charts.resolveKoreaHires?.({modelId,product,runUTC,forecastHour:lead}).length>0);
// 대체 이미지(UKMO 겨울 산출물 등)가 없으면 기상청 원본으로 판단한다.
return found || !replacement?found:null;
}

function getTrendRunStepHours(){
return typeof getCurrentRunCycleStepHours==='function'?getCurrentRunCycleStepHours():6;
}

function formatTrendDate(dateUTC){
let display=timeMode==='KST'?new Date(dateUTC.getTime()+9*3600000):dateUTC;
return `${display.getUTCFullYear()}. ${pad2(display.getUTCMonth()+1)}. ${pad2(display.getUTCDate())}. ${pad2(display.getUTCHours())}${timeMode==='KST'?'KST':'UTC'}`;
}

function makeTrendPanel(runUTC,baseUTC){
let offset=Math.round((baseUTC.getTime()-runUTC.getTime())/3600000);
let lead=trendBaseLead+offset;
let display=timeMode==='KST'?new Date(runUTC.getTime()+9*3600000):runUTC;
let runLabel=`${pad2(display.getUTCMonth()+1)}.${pad2(display.getUTCDate())} ${pad2(display.getUTCHours())}${timeMode==='KST'?'KST':'UTC'}`;
return {
key:`${currentModel}@${runUTC.getTime()}`,
kind:'trend',
modelId:currentModel,
product:getCurrentProduct(),
runUTC,
leadOffset:offset,
label:`${runLabel} +${String(lead).padStart(3,'0')}h`,
timelineLabel:`${pad2(display.getUTCDate())}.${pad2(display.getUTCHours())}`
};
}

/*
같은 비교시점을 예측한 cycle 목록(최신이 앞). 선택한 자료시각에서 cycle 간격만큼 거슬러 올라가며,
그 cycle이 운영되고 해당 예측시간을 만드는 경우만 남긴다.
*/
function getTrendRuns(){
let product=getCurrentProduct();
let baseUTC=getSelectedUTCDate();
let detailToken=typeof getCurrentAuxToken==='function'?getCurrentAuxToken():'';
let key=[currentMainMenu,currentModel,product?.category,product?.id,baseUTC.getTime(),trendBaseLead,timeMode,detailToken,
typeof CDSPublicCharts!=='undefined'?CDSPublicCharts.getRevision():''].join('|');
if(trendRunCache.key===key) return trendRunCache.runs;
let runs=[];
if(product){
let step=Math.max(1,getTrendRunStepHours());
for(let back=0;trendBaseLead+back<=TREND_MAX_LEAD_HOURS;back+=step){
let runUTC=new Date(baseUTC.getTime()-back*3600000);
if(!trendProductSupportedAt(currentModel,product,runUTC)) continue;
let lead=trendBaseLead+back;
let publicImage=trendPublicImageState(currentModel,product,runUTC,lead);
if(publicImage!==null){
// 자체 생산 이미지는 색인에 실제로 있는 cycle만 넣는다(보관 기간이 지났거나 아직 없는 cycle 제외).
if(publicImage) runs.push(runUTC);
continue;
}
let panel=makeTrendPanel(runUTC,baseUTC);
let hours=getForecastHoursForPanel(panel).map(Number);
if(hours.includes(lead)) runs.push(runUTC);
}
}
trendRunCache={key,runs};
return runs;
}

// 달력 보기의 칸: 최신 cycle이 왼쪽(앞).
function getTrendPanels(){
let baseUTC=getSelectedUTCDate();
return getTrendRuns().map(runUTC=>makeTrendPanel(runUTC,baseUTC));
}

// 달력 보기의 타임라인은 선택한 자료시각 한 줄만 보여 준다(비교시점을 고르는 용도).
function getTrendTimelinePanel(){
let panel=makeTrendPanel(getSelectedUTCDate(),getSelectedUTCDate());
panel.timelineLabel='기준';
return panel;
}

// 슬라이더 보기: 선택한 자료시각(0, 최신)이 왼쪽 끝, 오른쪽으로 갈수록 이전 cycle.
function buildTrendRunOffsets(){
let baseUTC=getSelectedUTCDate();
let offsets=getTrendRuns()
.map(runUTC=>Math.round((runUTC.getTime()-baseUTC.getTime())/3600000));
if(!offsets.includes(0)) offsets.push(0);
return offsets.sort((a,b)=>b-a);
}

function getTrendLeadForOffset(offset){
return trendBaseLead-Number(offset || 0);
}

function formatTrendLeadLabel(lead){
return '+'+String(Math.max(0,Number(lead) || 0)).padStart(3,'0')+'h';
}

function getTrendBaseHours(){
return (typeof getForecastHoursForCurrentSelection==='function'?getForecastHoursForCurrentSelection():[])
.map(Number).filter(Number.isFinite).sort((a,b)=>a-b);
}

function setTrendBaseLead(lead){
if(!trendMode || !Number.isFinite(lead) || lead===trendBaseLead) return;
trendBaseLead=lead;
invalidateSelectionAsyncWork({latest:false,aux:false});
refreshAfterViewModeChange(trendBaseLead);
}

// 비교시점 ◀ ▶: 선택한 자료시각의 예측시간 목록에서 앞뒤로 옮긴다.
function stepTrendValidTime(delta){
if(!trendMode) return;
syncTrendBaseLeadFromTimeline();
let hours=getTrendBaseHours();
if(!hours.length) return;
let index=hours.findIndex(hour=>hour>=trendBaseLead);
if(index<0) index=hours.length-1;
if(hours[index]!==trendBaseLead && delta<0) index++;
let next=hours[Math.max(0,Math.min(hours.length-1,index+delta))];
if(next!==undefined) setTrendBaseLead(next);
}

// 툴팁 세 줄: [글자 또는 {time:글자}] 목록. 시각은 색을 칠해 보여 준다.
function getTrendHelpLines(){
return [
['선택시각 ',{time:formatTrendDate(getSelectedUTCDate())},' 기준,'],
[{time:formatTrendLeadLabel(trendBaseLead)},' 시점인 ',{time:formatTrendDate(getTrendValidUTC())},'의'],
['모델 생산시각별 변화 양상 비교']
];
}

function fillTrendHelpTip(tip){
tip.replaceChildren(...getTrendHelpLines().map(parts=>{
let line=document.createElement('span');
line.className='trend-help-line';
for(let part of parts){
if(typeof part==='string'){line.append(part);continue;}
let time=document.createElement('span');
time.className='trend-help-time';
time.textContent=part.time;
line.append(time);
}
return line;
}));
}

function getTrendHelpText(){
return `선택시각 ${formatTrendDate(getSelectedUTCDate())} 기준, ${formatTrendLeadLabel(trendBaseLead)} 시점인 `+
`${formatTrendDate(getTrendValidUTC())}의 모델 생산시각별 변화 양상 비교`;
}

/* ---------- 버튼 ---------- */

const VIEW_MODE_OPTIONS=[
['single','기본','한 모델의 산출물 한 장을 봅니다.'],
['compare','모델비교','여러 모델을 같은 산출물로 비교합니다.'],
['overview','종합분석','한 모델의 여러 산출물을 한 번에 봅니다.'],
['trend','예측경향','같은 비교시점을 예측한 이전 cycle들을 비교합니다.']
];

function getActiveViewMode(){
if(modelCompareMode) return 'compare';
if(overviewMode) return 'overview';
if(trendMode) return 'trend';
return 'single';
}

// 분석 모드 라디오: 고른 모드를 켠다(다른 모드는 각 토글이 끈다). '기본'은 켜진 모드를 끈다.
function setViewMode(mode){
let active=getActiveViewMode();
if(mode===active) return;
if(mode==='compare') return toggleModelCompareMode();
if(mode==='overview') return toggleOverviewMode();
if(mode==='trend') return toggleTrendMode();
if(active==='compare') return toggleModelCompareMode();
if(active==='overview') return toggleOverviewMode();
if(active==='trend') return toggleTrendMode();
}

function renderViewModeToggles(){
if(!supportsViewModesInCurrentMenu()) return null;
let section=document.createElement('div');
section.className='model-section model-compare-section view-mode-section';
let title=document.createElement('div');
title.className='model-section-title';
title.id='viewModeTitle';
title.textContent='분석모드';
let group=document.createElement('div');
group.className='view-mode-radio';
group.setAttribute('role','radiogroup');
group.setAttribute('aria-labelledby','viewModeTitle');
let active=getActiveViewMode();
let buttons=VIEW_MODE_OPTIONS.map(([mode,label,hint])=>{
let button=document.createElement('button');
button.type='button';
button.className='view-mode-option'+(mode===active?' active':'');
button.dataset.viewMode=mode;
button.setAttribute('role','radio');
button.setAttribute('aria-checked',String(mode===active));
button.tabIndex=mode===active?0:-1;
button.dataset.tip=hint;
button.dataset.tipPlacement='right';
button.setAttribute('aria-description',hint);
button.textContent=label;
button.onclick=()=>setViewMode(mode);
return button;
});
// 라디오 묶음 키보드: 위/아래 화살표로 옮겨 고른다.
group.addEventListener('keydown',event=>{
let step={ArrowDown:1,ArrowRight:1,ArrowUp:-1,ArrowLeft:-1}[event.key];
if(!step) return;
event.preventDefault();
event.stopPropagation();
let index=VIEW_MODE_OPTIONS.findIndex(([mode])=>mode===getActiveViewMode());
let next=VIEW_MODE_OPTIONS[(index+step+VIEW_MODE_OPTIONS.length)%VIEW_MODE_OPTIONS.length][0];
setViewMode(next);
document.querySelector(`.view-mode-option[data-view-mode="${next}"]`)?.focus();
});
group.append(...buttons);
section.append(title,group);
return section;
}

/*
산출물 드롭다운 오른쪽: [슬라이더|달력|◀ 비교시점 … ▶|?] 한 덩어리 버튼.
비교시점은 select라서 눌러 목록에서 고를 수 있다(목록은 select-picker.js).
*/
/*
ECMWF 한반도는 격자가 다른 두 이미지가 있다: 0.25도(00/12Z 기상청, 06/18Z 자체 생산)와 0.1도(자체 생산).
기본은 고해상도(0.1도)이고, 그 시각에 없으면 0.25도를 쓴다. 기본 화면의 타임라인은 자료마다 한 줄씩 보여 주고,
모델비교는 고른 자료 한 줄만 보여 준다.
예측경향도 같다: 슬라이더는 자료마다 한 줄, 달력은 고른 자료. 고해상도는 최근 48시간 cycle에만 있으므로 그보다 이전 cycle은 0.25도로 채운다.
*/
const ECMWF_SOURCE_ROWS=[['low','ECMWF 0.25°'],['fine','ECMWF 0.1°']];
// 고른 0.25도는 ECMWF 한반도를 보는 동안만 유지하고 저장하지 않는다. 새로 열거나 다른 모델·영역에 다녀오면 다시 0.1도다.
let ecmwfKoreaFine=true;
try{['cds.viewer.ecmwf-korea-grid','cds.viewer.ecmwf-korea-source'].forEach(key=>localStorage.removeItem(key));}catch(error){}

function getEcmwfKoreaState(modelId,product,runUTC){
return modelId==='ecmwf' && currentMainMenu==='forecast' && typeof CDSPublicCharts!=='undefined'
?CDSPublicCharts.koreaHiresState(product,runUTC):'none';
}

// 고를 자료가 둘인 선택인지.
function hasEcmwfTwoSources(modelId,product,runUTC){
return ['ready','missing'].includes(getEcmwfKoreaState(modelId,product,runUTC));
}

// source를 주면 그 자료만, 없으면 고른 자료(없는 시각은 다른 자료). null이면 원래 규칙(0.25도)을 따른다.
function resolveEcmwfKoreaUrls(selection,source=null){
if(!hasEcmwfTwoSources(selection.modelId,selection.product,selection.runUTC)) return null;
if((source || (ecmwfKoreaFine?'fine':'low'))==='fine'){
let urls=CDSPublicCharts.resolveKoreaHires(selection);
return urls.length || source?urls:null;
}
return source && CDSPublicCharts.ecmwfExtension(selection.runUTC,selection.forecastHour)?[]:null;
}

// 타임라인 한 칸의 cycle과 예측시간. 예측경향 슬라이더는 칸마다 cycle이 다르다.
function getEcmwfSlot(index=Number(slider.value || 0)){
let runUTC=getSelectedUTCDate(),value=Number(currentForecastList[index] || 0);
if(!isTrendSliderMode()) return {runUTC,forecastHour:value};
return {runUTC:new Date(runUTC.getTime()+value*3600000),forecastHour:getTrendLeadForOffset(value)};
}

function getShownEcmwfSlotSource(index){
let {runUTC,forecastHour}=getEcmwfSlot(index);
return getShownEcmwfSource(getCurrentProduct(),runUTC,forecastHour);
}

// 이 시각에 실제로 보이는 자료: 'low' 또는 'fine'.
function getShownEcmwfSource(product,runUTC,forecastHour){
if(CDSPublicCharts.ecmwfExtension(runUTC,forecastHour)) return 'fine';
return ecmwfKoreaFine && CDSPublicCharts.resolveKoreaHires({modelId:'ecmwf',product,runUTC,forecastHour}).length?'fine':'low';
}

// 이용 통계에 적는 격자: 화면에 나온 그림의 줄 이름을 보조 선택(지점처럼)으로 남긴다. 격자가 하나뿐인 그림은 null.
function getEcmwfGridDetail(modelId,product,runUTC,forecastHour){
if(getEcmwfKoreaState(modelId,product,runUTC)==='none') return null;
let shown=getShownEcmwfSource(product,runUTC,Number(forecastHour) || 0);
return {token:shown==='fine'?'0p1':'0p25',label:ECMWF_SOURCE_ROWS.find(([source])=>source===shown)[1]};
}

// 모델비교의 ECMWF 한반도 줄은 하나이고, 이름은 지금 보이는 자료를 따른다. 고른 자료가 없는 시각은 다른 자료가 나오므로
// 칸의 상태도 실제로 나올 그림을 따른다(고른 자료만 따로 확인하지 않는다). 다른 자료가 나오는 칸은 연한 색으로 구별한다.
function getShownEcmwfLabel(product,runUTC){
let source=getShownEcmwfSource(product,runUTC,Number(currentForecastList[Number(slider.value || 0)] || 0));
return ECMWF_SOURCE_ROWS.find(([row])=>row===source)[1];
}

function getEcmwfStandIn(product,runUTC,forecastHour){
let shown=getShownEcmwfSource(product,runUTC,forecastHour);
if(shown===(ecmwfKoreaFine?'fine':'low')) return '';
return shown==='fine'?'0.1°':'0.25°';
}

function nameEcmwfTimelinePanels(panels){
return panels.map(panel=>panel.kind==='model' && hasEcmwfTwoSources(panel.modelId,panel.product,panel.runUTC)
?{...panel,twoSources:true,timelineLabel:getShownEcmwfLabel(panel.product,panel.runUTC),widestTimelineLabel:ECMWF_SOURCE_ROWS[0][1]}:panel);
}

// 기본 화면의 두 줄. 보이는 자료는 불러온 결과를, 다른 자료는 공개 색인이나 기상청 이미지 확인 결과를 쓴다.
let ecmwfLowStates=new Map();
let ecmwfLowContext='';
let ecmwfLowSeq=0;

function hasEcmwfSourceRows(){
if(isPanelGridMode()) return false;
let runs=isTrendSliderMode()?[getSelectedUTCDate(),...getTrendRuns()]:[getSelectedUTCDate()];
return runs.some(runUTC=>hasEcmwfTwoSources(currentModel,getCurrentProduct(),runUTC));
}

function getEcmwfRowState(source,index){
let product=getCurrentProduct(),{runUTC,forecastHour}=getEcmwfSlot(index);
if(source===getShownEcmwfSource(product,runUTC,forecastHour)){
let loaded=forecastTimelineState.getLoadState(index);
if(loaded!=='loading') return loaded;
}
let selection={modelId:'ecmwf',product,runUTC,forecastHour};
if(source==='fine') return CDSPublicCharts.resolveKoreaHires(selection).length?'available':'missing';
if(CDSPublicCharts.ecmwfExtension(runUTC,forecastHour)) return 'unsupported';
if(isPublicChartModel('ecmwf',runUTC,forecastHour)) return CDSPublicCharts.resolveUrls(selection).length?'available':'missing';
return (getEcmwfLowContext()===ecmwfLowContext && ecmwfLowStates.get(Number(currentForecastList[index] || 0))) || 'loading';
}

function getEcmwfLowContext(){
return [getCurrentProduct()?.id,getSelectedUTCDate().getTime(),...(isTrendSliderMode()?['trend',trendBaseLead]:[])].join('|');
}

function useEcmwfLowContext(){
let context=getEcmwfLowContext();
if(context===ecmwfLowContext) return;
ecmwfLowContext=context;
ecmwfLowStates=new Map();
}

// 고해상도를 보는 동안 기상청 이미지가 나왔는지 확인한다(이미 나온 시각은 다시 확인하지 않는다).
async function probeEcmwfLowRow({imageRefreshToken=''}={}){
if(!hasEcmwfSourceRows()) return;
let product=getCurrentProduct();
useEcmwfLowContext();
let context=ecmwfLowContext;
let seq=++ecmwfLowSeq,isCurrent=()=>seq===ecmwfLowSeq && document.visibilityState!=='hidden' &&
hasEcmwfSourceRows() && context===getEcmwfLowContext();
// 칸의 값(예측시간, 예측경향 슬라이더에서는 cycle 간격)과 그 칸의 cycle·예측시간. 자체 생산 이미지는 색인으로 알 수 있다.
let slots=currentForecastList.map((value,index)=>({value:Number(value),...getEcmwfSlot(index)}))
.filter(({value,runUTC,forecastHour})=>!isPublicChartModel('ecmwf',runUTC,forecastHour) &&
getShownEcmwfSource(product,runUTC,forecastHour)==='fine' && ecmwfLowStates.get(value)!=='available');
await CDSImagePipeline.runConcurrentRange({
count:slots.length,
concurrency:2,
isCancelled:()=>!isCurrent(),
task:async order=>{
let {value,runUTC,forecastHour}=slots[order];
let urls=makeChartImageUrls({product,modelId:'ecmwf',runUTC,forecastHour,source:'low'});
let exists=urls.length>0 && await urlsExist(urls,{existenceMode:getProductExistenceMode(product,'ecmwf'),imageRefreshToken});
if(!isCurrent()) return false;
ecmwfLowStates.set(value,exists?'available':'missing');
updateForecastSegmentState(currentForecastList.findIndex(hour=>Number(hour)===value));
return true;
}
});
}

// 두 줄이면 지금 보이는 자료의 줄 이름만 진하게 두고, 모델비교의 한 줄이면 이름을 보이는 자료로 바꾼다.
function markShownEcmwfRow(){
forecastTimeline?.querySelectorAll('.compare-timeline-row[data-source]').forEach(row=>{
row.classList.toggle('is-other-source',row.dataset.source!==getShownEcmwfSlotSource());
});
let name=forecastTimeline?.querySelector('.compare-timeline-row[data-two-sources] .compare-row-model');
if(name) name.textContent=getShownEcmwfLabel(getCompareProductForModel('ecmwf'),getSelectedUTCDate());
}

// 지금 화면의 ECMWF 한반도 이미지 상태: null(고를 것이 없음), 'expired', 'missing', 'ready'.
function getEcmwfKoreaSourcePanel(){
if(currentMainMenu!=='forecast' || typeof CDSPublicCharts==='undefined') return null;
let hour=Number(currentForecastList[Number(slider.value || 0)] || 0);
let panels=isPanelGridMode()?getComparePanels().map(panel=>({...panel,forecastHour:hour+(panel.leadOffset || 0)}))
:[{modelId:currentModel,product:getCurrentProduct(),...getEcmwfSlot()}];
let found=panels.map(panel=>({...panel,state:getEcmwfKoreaState(panel.modelId,panel.product,panel.runUTC)}))
.filter(panel=>panel.state!=='none');
if(isTrendCalendarMode()){
// 칸마다 cycle과 예측시간이 다르다. 두 자료를 모두 고를 수 있는 칸을 먼저 본다.
let low=found.filter(panel=>panel.state!=='expired' && !CDSPublicCharts.ecmwfExtension(panel.runUTC,panel.forecastHour));
let both=low.find(panel=>CDSPublicCharts.resolveKoreaHires(panel).length);
if(both || low.length) return both || low[0];
}
return found.find(panel=>panel.state==='ready') || found[0] || null;
}

function getEcmwfKoreaSourceState(){
// 예측경향 슬라이더는 지금 칸이 오래된 cycle이어도 최근 cycle에 새 그림이 나올 수 있다.
if(isTrendSliderMode()){
let states=[getSelectedUTCDate(),...getTrendRuns()].map(runUTC=>getEcmwfKoreaState(currentModel,getCurrentProduct(),runUTC));
return ['ready','missing','expired'].find(state=>states.includes(state)) || null;
}
return getEcmwfKoreaSourcePanel()?.state || null;
}

function chooseEcmwfKoreaFine(fine){
// 보고 있던 0.25도 그림의 확인 결과를 남겨, 자료를 바꿔도 그 줄의 칸이 다시 회색이 되지 않게 한다.
if(fine && hasEcmwfSourceRows()){
useEcmwfLowContext();
currentForecastList.forEach((hour,index)=>{
if(getShownEcmwfSlotSource(index)==='low' &&
forecastTimelineState.getLoadState(index)==='available') ecmwfLowStates.set(Number(hour),'available');
});
}
ecmwfKoreaFine=fine;
}

// 타임라인 줄의 칸을 눌러 그 자료로 바꾼다. 그 시각에 그림이 없는 칸은 시각만 옮기도록 false를 돌려준다.
function pickEcmwfSource(source,index){
let fine=source==='fine';
if(ecmwfKoreaFine===fine || ['missing','unsupported'].includes(getEcmwfRowState(source,index))) return false;
chooseEcmwfKoreaFine(fine);
slider.value=String(forecastTimelineState.clampIndex(index));
updateForecastLabel();
updateChart();
return true;
}

function setEcmwfKoreaFine(fine){
if(ecmwfKoreaFine===fine) return;
chooseEcmwfKoreaFine(fine);
reloadForecastView();
}

function renderEcmwfSourceControls(){
let wrap=document.getElementById('ecmwfSourceControls');
if(!wrap) return;
let panel=getEcmwfKoreaSourcePanel(),state=panel?.state || null;
if(!state) ecmwfKoreaFine=true;
// 예측경향은 기상청 cycle(00/12Z)과 자체 생산 cycle(06/18Z)을 함께 보여 준다.
let kma=!trendMode && [0,12].includes(panel?.runUTC?.getUTCHours?.());
let forecastHour=panel?.forecastHour ?? 0;
let extension=!!panel && state!=='expired' && CDSPublicCharts.ecmwfExtension(panel.runUTC,forecastHour);
let fineReady=state==='ready' && CDSPublicCharts.resolveKoreaHires({modelId:'ecmwf',product:panel.product,runUTC:panel.runUTC,forecastHour}).length>0;
let fineShown=extension || (ecmwfKoreaFine && fineReady);
let signature=[state,kma,extension,fineReady,fineShown].join('|');
if(wrap.dataset.state===signature) return;
wrap.dataset.state=signature;
wrap.hidden=!state;
if(!state){
wrap.replaceChildren();
return;
}
let fineReason=fineReady || extension?'':{expired:'고해상도 그림은 최근 48시간 자료만 볼 수 있어요.',
missing:'이 자료시각은 고해상도 그림이 아직 없어요.',ready:'이 예측시각은 고해상도 그림이 아직 없어요.'}[state];
let lowReason=extension?'기상청 그림은 240시간까지만 있어요.':'';
let group=document.createElement('div');
group.className='trend-control-group';
group.setAttribute('role','radiogroup');
group.setAttribute('aria-label','ECMWF 한반도 이미지');
[['low',kma?'기상청(0.25°)':'저해상도(0.25°)',false,lowReason],['fine','고해상도(0.1°)',true,fineReason]].forEach(([value,label,fine,reason])=>{
let option=document.createElement('label'),radio=document.createElement('input');
option.className='trend-segment ecmwf-source-option'+(reason?' is-disabled':'');
if(reason) option.dataset.tip=reason;
radio.type='radio';radio.name='ecmwf-korea-source';radio.value=value;
radio.checked=fine===fineShown;radio.disabled=!!reason;
radio.onchange=()=>setEcmwfKoreaFine(fine);
option.append(radio,document.createTextNode(label));
group.append(option);
});
let tip=document.createElement('span');
tip.className='trend-help-tip ecmwf-help-tip';
fillEcmwfHelpTip(tip);
group.append(makeHelpButton('ECMWF 모델 생산 안내',tip));
wrap.replaceChildren(group);
}

// 물음표 버튼의 생산 안내. 한 묶음 안에서 앞줄과 같은 시각은 비워 둔다.
const ECMWF_PRODUCTION_GUIDE=[
['기본예상도(아시아)',[
['00/12Z','0.25°','000~240','기상청'],
['00/12Z','0.25°','252~360','자체생산'],
['06/18Z','0.25°','000~144','자체생산']]],
['기본예상도(한반도)',[
['00/12Z','0.25°','000~240','기상청'],
['00/12Z','0.1°','000~360','자체생산'],
['06/18Z','0.25°','000~144','자체생산'],
['06/18Z','0.1°','000~144','자체생산']]]
];

function fillEcmwfHelpTip(tip){
let make=(tag,className,...children)=>{
let element=document.createElement(tag);
if(className) element.className=className;
element.append(...children);
return element;
};
let row=(cells,tag='td',className='')=>make('tr',className,...cells.map(text=>make(tag,'',text)));
let table=make('table','',make('thead','',row(['시각','해상도','예측시간(h)','자료'],'th')));
for(let [area,rows] of ECMWF_PRODUCTION_GUIDE){
let title=make('th','',area);
title.colSpan=4;
table.append(make('tbody','',make('tr','ecmwf-help-area',title),...rows.map(([time,...cells],index)=>{
let repeated=rows[index-1]?.[0]===time;
return row([repeated?'':time,...cells],'td',index && !repeated?'ecmwf-help-next':'');
})));
}
tip.append(make('strong','ecmwf-help-title','ECMWF 모델 생산 안내'),table);
}

// 버튼 묶음 끝의 ? 버튼. 마우스를 올리거나 누르면 설명이 뜬다.
function makeHelpButton(label,tip){
let help=document.createElement('button');
help.type='button';
help.className='trend-segment trend-help';
let mark=document.createElement('span');
mark.className='trend-help-mark';
mark.textContent='?';
mark.setAttribute('aria-hidden','true');
help.setAttribute('aria-label',label);
tip.setAttribute('role','tooltip');
help.append(mark,tip);
return help;
}

function renderTrendControls(){
renderEcmwfSourceControls();
let wrap=document.getElementById('trendControls');
if(!wrap) return;
wrap.hidden=!trendMode;
if(!trendMode){
wrap.replaceChildren();
return;
}
// 목록이 열려 있는 동안에는 그 select를 다시 만들지 않는다.
let existingSelect=wrap.querySelector('select');
if(existingSelect && typeof CDSSelectPicker!=='undefined' && CDSSelectPicker.isOpen(existingSelect)) return;
wrap.replaceChildren();

let group=document.createElement('div');
group.className='trend-control-group';
group.setAttribute('role','group');
group.setAttribute('aria-label','예측경향 설정');

[['slider','슬라이더'],['calendar','달력']].forEach(([view,label])=>{
let btn=document.createElement('button');
btn.type='button';
btn.textContent=label;
btn.className='trend-segment trend-view-button'+(trendView===view?' active':'');
btn.setAttribute('aria-pressed',String(trendView===view));
btn.onclick=()=>setTrendView(view);
group.appendChild(btn);
});

let prev=document.createElement('button');
prev.type='button';prev.className='trend-segment trend-step';prev.textContent='◀';
prev.dataset.tip='이전 비교시점';prev.setAttribute('aria-label','이전 비교시점');
prev.onclick=()=>stepTrendValidTime(-1);

let valid=document.createElement('div');
valid.className='trend-segment trend-valid';
// "비교시점" 글자를 눌러도 목록이 열린다.
valid.addEventListener('mousedown',event=>{
if(event.target===select || typeof CDSSelectPicker==='undefined') return;
event.preventDefault();
select.focus({preventScroll:true});
CDSSelectPicker.open(select);
});
let caption=document.createElement('span');
caption.className='trend-valid-caption';
caption.textContent='비교시점';
let select=document.createElement('select');
select.className='trend-valid-select';
select.setAttribute('aria-label','비교시점');
let baseUTC=getSelectedUTCDate();
let hours=getTrendBaseHours();
if(!hours.includes(trendBaseLead)) hours=[...hours,trendBaseLead].sort((a,b)=>a-b);
for(let hour of hours){
let option=document.createElement('option');
option.value=String(hour);
option.textContent=`${formatTrendDate(new Date(baseUTC.getTime()+hour*3600000))} (${formatTrendLeadLabel(hour)})`;
option.selected=hour===trendBaseLead;
select.appendChild(option);
}
select.onchange=()=>setTrendBaseLead(Number(select.value));
if(typeof CDSSelectPicker!=='undefined') CDSSelectPicker.register(select,{label:'비교시점'});
valid.append(caption,select);

let next=document.createElement('button');
next.type='button';next.className='trend-segment trend-step';next.textContent='▶';
next.dataset.tip='다음 비교시점';next.setAttribute('aria-label','다음 비교시점');
next.onclick=()=>stepTrendValidTime(1);

let tip=document.createElement('span');
tip.className='trend-help-tip';
fillTrendHelpTip(tip);
tip.setAttribute('aria-label',getTrendHelpText());

group.append(prev,valid,next,makeHelpButton('예측경향 설명',tip));
wrap.appendChild(group);
}

/* ---------- 드롭다운 목록 연결 ---------- */

function bindViewModeSelectPickers(){
if(typeof CDSSelectPicker==='undefined') return;
CDSSelectPicker.register(document.getElementById('productCategory'),{label:'분류',temporaryNote:id=>getTemporaryCategoryNote(id)});
CDSSelectPicker.register(document.getElementById('productSelect'),{label:'산출물',multi:getOverviewPickerConfig,
temporaryNote:id=>getTemporaryProductNote(getProductsInCategory(getCurrentCategory()).find(product=>product.id===id))});
}

if(typeof document!=='undefined'){
if(document.readyState==='loading') document.addEventListener('DOMContentLoaded',bindViewModeSelectPickers);
else bindViewModeSelectPickers();
}
