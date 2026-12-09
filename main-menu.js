/* 대분류 메뉴 연결과 기본 산출물 도우미. 호출 시점에 app.js 전역값에 의존한다. */

function inferMainMenuIdFromButton(btn,index){

if(btn.dataset?.menu){
return btn.dataset.menu;
}

let text=(btn.textContent || "").trim();

if(text.includes("편집")){
return "edit";
}

if(text.includes("분석")){
return "analysis";
}

if(text.includes("예보")){
return "forecast";
}

if(text.includes("위험")){
return "hazard";
}

if(text.includes("앙상블")){
return "ensemble";
}

return ["edit","analysis","forecast","hazard","ensemble"][index] || "forecast";

}


function bindMainMenu(){

let buttons=[...document.querySelectorAll(".menu-btn")];

buttons.forEach((btn,index)=>{

let menuId=inferMainMenuIdFromButton(btn,index);
btn.dataset.menu=menuId;

btn.onclick=()=>{

if(menuId===currentMainMenu){
return;
}

let previousForecastHour=getSelectedTimelineHourForPreserve();

invalidateSelectionAsyncWork();
currentMainMenu=menuId;

if(!supportsModelCompareInCurrentMenu()){
disableModelCompareMode();
disableViewModes();
}

ensureCurrentModelVisibleForMenu();

buttons.forEach(b=>{
b.classList.toggle("active",b.dataset.menu===currentMainMenu);
});

let selectableCategories=getSelectableCategories();
let firstCategory=selectableCategories[0];

if(firstCategory){
productCategory.value=firstCategory.id;
}

let firstProduct=getDefaultProductForCategory(
productCategory.value || firstCategory?.id
);

if(firstProduct){
currentProduct=firstProduct.id;
}
else{
currentProduct="";
}

currentAuxValue=null;

enforceModelRestrictionForCurrentCategory();

refreshView({
updateCategories:true,
updateProducts:true,
updateHours:true,
resetSlider:true,
preserveForecastHour:previousForecastHour,
updateChartAfter:false
});

setTimeout(()=>{

jumpLatestAvailableForCurrentSelection({
silent:false,
preserveForecastHour:previousForecastHour
});

},0);

};

});

buttons.forEach(btn=>{
btn.classList.toggle("active",btn.dataset.menu===currentMainMenu);
});

}


function getDefaultProductForCategory(categoryId){

let defaults=getActiveDefaultProductByCategory();
let preferredId=defaults[categoryId];

if(preferredId){

let preferredProduct=getActiveProducts().find(
p=>
p.category===categoryId &&
p.id===preferredId &&
p.type!=="header"
);

if(preferredProduct){
return preferredProduct;
}

}

return getActiveProducts().find(
p=>
p.category===categoryId &&
p.type!=="header"
);

}
