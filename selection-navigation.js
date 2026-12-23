/* 사용자가 시작한 선택 변경은 확인한 뒤에만 반영한다. */
let selectionConfirmation=null;

function createSelectionCancelHandler({runUTC=getSelectedUTCDate()}={}){
let previous={
model:currentModel,product:currentProduct,category:getCurrentCategory(),aux:currentAuxValue,
runUTC:new Date(runUTC.getTime()),forecastHour:getSelectedTimelineHourForPreserve(),
hours:[...currentForecastList],states:[...forecastLoadStates],cache:new Map(forecastImageCache),
slider:{value:slider.value,min:slider.min,max:slider.max,step:slider.step,disabled:slider.disabled},
nodes:[...chartImages.childNodes],className:chartImages.className,style:chartImages.getAttribute('style'),
status:modelStatus.textContent,statusClass:modelStatus.className,
scrollLeft:viewerWrap?.scrollLeft || 0,scrollTop:viewerWrap?.scrollTop || 0
};
return async()=>{
invalidateSelectionAsyncWork();
currentModel=previous.model;currentProduct=previous.product;currentAuxValue=previous.aux;
productCategory.value=previous.category;
setRunControlsToUTCAllowUnsupported(previous.runUTC);
let key=getSelectionNavigationKey();
await refreshView({updateCategories:true,updateProducts:true,updateHours:false,
resetSlider:true,preserveForecastHour:previous.forecastHour,updateChartAfter:false});
if(key!==getSelectionNavigationKey()) return;
setCurrentForecastList(previous.hours);
setForecastLoadStates(previous.states);
resetForecastImageCache();
for(let [index,value] of previous.cache) setForecastImageCacheEntry(index,value);
Object.assign(slider,previous.slider);
updateForecastLabel();
renderForecastTimeline();
chartImages.replaceChildren(...previous.nodes);
chartImages.className=previous.className;
if(previous.style===null) chartImages.removeAttribute('style');
else chartImages.setAttribute('style',previous.style);
modelStatus.textContent=previous.status;modelStatus.className=previous.statusClass;
setViewerLoading(false);
if(viewerWrap){viewerWrap.scrollLeft=previous.scrollLeft;viewerWrap.scrollTop=previous.scrollTop;}
};
}

function openViewerDialog(dialog,{maxWidth=420,onClose=()=>{}}={}){
if(selectionConfirmation) selectionConfirmation(false);
stopCompareAnimation();
let previousFocus=document.activeElement;
document.body.appendChild(dialog);
let viewer=document.querySelector('.viewer-wrap');
viewer?.classList.add('selection-blurred');
let position=()=>{
let bounds=viewer?.getBoundingClientRect();
let width=document.documentElement.clientWidth;
let left=Math.max(12,bounds?.left || 0);
let right=Math.min(width-12,bounds?.right || width);
let top=Math.max(12,bounds?.top || 0);
let bottom=Math.min(innerHeight-12,bounds?.bottom || innerHeight);
dialog.style.width=Math.min(typeof maxWidth==='function'?maxWidth():maxWidth,width-32,Math.max(240,right-left-16))+'px';
let height=dialog.getBoundingClientRect().height;
let x=Math.min(width-dialog.offsetWidth/2-12,Math.max(dialog.offsetWidth/2+12,(left+right)/2));
let y=Math.min(innerHeight-height/2-12,Math.max(height/2+12,(top+bottom)/2));
dialog.style.left=x+'px';
dialog.style.top=y+'px';
};
let done=false;
let finish=accepted=>{
if(done) return;
done=true;
selectionConfirmation=null;
viewer?.classList.remove('selection-blurred');
window.removeEventListener('resize',position);
document.removeEventListener('scroll',position,true);
dialog.close();
dialog.remove();
previousFocus?.focus?.({preventScroll:true});
onClose(accepted);
};
selectionConfirmation=finish;
dialog.addEventListener('cancel',event=>{event.preventDefault();finish(false);});
dialog.showModal();
position();
window.addEventListener('resize',position);
document.addEventListener('scroll',position,true);
return {close:finish,position};
}

function confirmSelectionChange(message,{notice=false}={}){
let dialog=document.createElement('dialog');
dialog.className='selection-confirmation';
dialog.setAttribute('aria-label',notice?'안내':'자료 전환 확인');
dialog.setAttribute('aria-describedby','selectionConfirmationMessage');
let body=document.createElement('p');
body.id='selectionConfirmationMessage';body.textContent=message;
let actions=document.createElement('div');
actions.className='selection-confirmation-actions';
let confirm=document.createElement('button');
confirm.type='button';confirm.className='selection-confirmation-accept';confirm.textContent='확인';
dialog.append(body,actions);
return new Promise(resolve=>{
let modal=openViewerDialog(dialog,{onClose:resolve});
if(!notice){
let cancel=document.createElement('button');
cancel.type='button';cancel.textContent='취소';cancel.onclick=()=>modal.close(false);
actions.append(cancel);cancel.focus();
}
actions.append(confirm);confirm.onclick=()=>modal.close(true);
if(notice) confirm.focus();
modal.position();
});
}

function getSelectionNavigationKey(){
return JSON.stringify([currentMainMenu,currentModel,currentProduct,getCurrentCategory(),
getSelectedUTCDate().getTime(),getViewModeKey(),compareModels]);
}

function modelSupportsSelectionProduct(modelId,product){
let restriction=getSelectionRestrictionForProduct(product);
return isCategoryAllowedByModelRestriction(product.category,modelId) &&
(!restriction || restriction.allowedModels.includes(modelId)) && productSupportsModel(product,modelId);
}

function getSuggestedModelForProduct(product){
let supported=getVisibleModelsSupportingProduct(product).filter(modelId=>modelSupportsSelectionProduct(modelId,product));
let preferred=getSelectionRestrictionForProduct(product)?.fallbackModel;
return [preferred,'kim_gdps',...supported].find(modelId=>supported.includes(modelId)) || null;
}

function getModelButtonLabel(modelId){
return modelGroups.flatMap(group=>group.models).find(model=>model[0]===modelId)?.[1] ||
MODELS[modelId]?.timelineName || modelId;
}

function modelRunIsUnsupported(modelId,product=getCurrentProduct(),runUTC=getSelectedUTCDate()){
if(currentMainMenu!=='forecast') return false;
let date=parseDateOnly(formatDateInputFromUTCParts(runUTC));
return !cyclesIncludeValue(getCyclesForSelection(modelId,product,date),getCycleValueFromDate(runUTC));
}

function getMostRecentSupportedRun(modelId,product,runUTC){
for(let days=0;days<8;days++){
let day=new Date(runUTC.getTime());
day.setUTCHours(0,0,0,0);
day.setUTCDate(day.getUTCDate()-days);
let candidates=(getCyclesForSelection(modelId,product,day) || []).map(cycle=>
new Date(day.getTime()+Number(cycle)*3600000)).filter(date=>date<=runUTC);
candidates.sort((a,b)=>b-a);
for(let date of candidates){
if(getEffectiveModelStatus(modelId,date,product).available) return date;
}
}
return null;
}

// 분석장은 산출물마다 자료(OBS_UPPER, USST, SAT_GK2A 등)가 정해져 있어 묻지 않고 바로 옮긴다.
function skipsModelProductConfirmation(){
return typeof currentMainMenu!=='undefined' && currentMainMenu==='analysis';
}

async function requestModelSelection(modelId){
if(typeof missingRunPromptKey!=='undefined') missingRunPromptKey='';
if(modelCompareMode && compareModels.includes(modelId)){
toggleCompareModel(modelId);
return;
}
let key=getSelectionNavigationKey();
let isCurrent=()=>key===getSelectionNavigationKey();
let product=getCurrentProduct();
let fallback=null;
if(!getModelButtonAllowed(modelId)){
fallback=findProductFallbackForModel(modelId);
if(!fallback){showViewerNotice('이 모델에서 지원하는 산출물을 찾지 못했습니다.');return;}
product=getProductByIdInCategory(fallback.categoryId,fallback.productId);
if(!skipsModelProductConfirmation() && !await confirmSelectionChange(`이 산출물에서는 지원하지 않는 모델입니다.\n지원되는 산출물(${getCurrentProductLabel(product)})로 이동할까요?`) || !isCurrent()) return;
}
let runUTC=getSelectedUTCDate();
let targetRun=null;
if(modelRunIsUnsupported(modelId,product,runUTC)){
targetRun=getMostRecentSupportedRun(modelId,product,runUTC);
if(!targetRun){showViewerNotice('이 모델에서 지원하는 자료시각을 찾지 못했습니다.');return;}
if(!await confirmSelectionChange('해당 시간대에는 생산되지 않는 모델입니다.\n가장 최근 자료의 시간대로 이동할까요?') || !isCurrent()) return;
}
if(modelCompareMode && compareModels.length>=COMPARE_MAX_MODELS){
showViewerNotice(`모델 비교는 최대 ${COMPARE_MAX_MODELS}개까지 선택할 수 있습니다.`);return;
}
let previousForecastHour=getSelectedTimelineHourForPreserve();
let cancelSelection=createSelectionCancelHandler();
invalidateSelectionAsyncWork();
currentModel=modelId;
if(fallback){productCategory.value=fallback.categoryId;currentProduct=fallback.productId;}
else applyCategoryRedirectForCurrentModel();
if(modelCompareMode){compareModels.push(modelId);normalizeCompareModels();}
if(targetRun) setRunControlsToUTCAllowUnsupported(targetRun);
refreshViewAfterSelectionChange({updateCategories:true,updateProducts:true,updateHours:!targetRun,
resetSlider:true,preserveForecastHour:previousForecastHour,updateChartAfter:true,cancelSelection});
}

// 버튼 여러 개 중 하나를 고르는 안내창. 고른 값(취소는 null)을 돌려준다.
function chooseSelectionChange(message,choices){
let dialog=document.createElement('dialog');
dialog.className='selection-confirmation';
dialog.setAttribute('aria-label','자료 전환 확인');
dialog.setAttribute('aria-describedby','selectionConfirmationMessage');
let body=document.createElement('p');
body.id='selectionConfirmationMessage';body.textContent=message;
let actions=document.createElement('div');
actions.className='selection-confirmation-actions selection-confirmation-choices';
dialog.append(body,actions);
return new Promise(resolve=>{
let modal=openViewerDialog(dialog,{onClose:value=>resolve(value || null)});
let cancel=document.createElement('button');
cancel.type='button';cancel.textContent='취소';cancel.onclick=()=>modal.close(null);
actions.append(cancel);
let buttons=choices.map((choice,index)=>{
let button=document.createElement('button');
button.type='button';
button.textContent=choice.label;
if(index===0) button.className='selection-confirmation-accept';
button.onclick=()=>modal.close(choice.value);
return button;
});
actions.append(...buttons.reverse());
cancel.focus();
modal.position();
});
}

/*
자체 생산 이미지(ECMWF·UKMO 06/18Z 등)는 일부 산출물만 있다. 같은 모델의 다른 시간대에 기상청 이미지가 있으면
그 시간대(가장 최근)를 돌려준다. 없으면 null.
*/
function getMostRecentKmaRunForProduct(modelId,product,runUTC=getSelectedUTCDate()){
if(typeof CDSPublicCharts==='undefined' || !CDSPublicCharts.usesSource(modelId,runUTC)) return null;
if(!product?.patternByModel?.[modelId]) return null;
let restriction=getSelectionRestrictionForProduct(product);
if(!isCategoryAllowedByModelRestriction(product.category,modelId) ||
(restriction && !restriction.allowedModels.includes(modelId))) return null;
for(let back=1;back<=8*24;back++){
let date=new Date(runUTC.getTime()-back*3600000);
if(CDSPublicCharts.usesSource(modelId,date)) continue;
let day=parseDateOnly(formatDateInputFromUTCParts(date));
if(!cyclesIncludeValue(getCyclesForSelection(modelId,product,day),getCycleValueFromDate(date))) continue;
if(getEffectiveModelStatus(modelId,date,product).available) return date;
}
return null;
}

function formatSelectionRunLabel(runUTC){
let kst=typeof timeMode!=='undefined' && timeMode==='KST';
let shown=kst?new Date(runUTC.getTime()+9*3600000):runUTC;
let pad=value=>String(value).padStart(2,'0');
return `${pad(shown.getUTCMonth()+1)}.${pad(shown.getUTCDate())} ${pad(shown.getUTCHours())}${kst?'KST':'UTC'}`;
}

/*
지금 모델이 지원하지 않는 산출물을 골랐을 때의 처리.
같은 모델의 다른 시간대(기상청 이미지)에 있으면 "지원 모델로 이동"과 "가장 최근 시간대로 이동" 중 고르게 한다.
돌려주는 값: {accepted, modelId, runUTC?}  runUTC가 있으면 그 자료시각으로 옮긴다.
*/
async function confirmProductModelSwitch(product){
if(modelSupportsSelectionProduct(currentModel,product)) return {accepted:true,modelId:currentModel};
let modelId=getSuggestedModelForProduct(product);
let sameModelRun=getMostRecentKmaRunForProduct(currentModel,product);
if(sameModelRun){
let choices=[{value:'run',label:`최근 시간대(${formatSelectionRunLabel(sameModelRun)})로 이동`}];
if(modelId) choices.push({value:'model',label:`${getModelButtonLabel(modelId)}로 이동`});
let choice=await chooseSelectionChange(
`이 시간대에는 ${getModelButtonLabel(currentModel)} 이미지가 없는 산출물입니다.\n`+
`같은 모델의 가장 최근 시간대로 이동하거나, 지원되는 다른 모델로 이동할 수 있습니다.`,choices);
if(choice==='run') return {accepted:true,modelId:currentModel,runUTC:sameModelRun};
if(choice==='model') return {accepted:true,modelId};
return {accepted:false};
}
if(!modelId){showViewerNotice('이 산출물을 지원하는 모델을 찾지 못했습니다.');return {accepted:false};}
let accepted=skipsModelProductConfirmation() || await confirmSelectionChange(`이 모델에서는 지원하지 않는 산출물입니다.\n지원되는 모델(${getModelButtonLabel(modelId)})로 이동할까요?`);
return {accepted,modelId};
}
