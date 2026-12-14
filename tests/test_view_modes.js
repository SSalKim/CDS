const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');

const root=path.join(__dirname,'..');
const base=new Date('2026-12-09T00:00:00Z');
const product={id:'acptot',category:'hkor',label:'시간별 누적강수량',patternByModel:{kim_gdps:'kim_{fh}_{run}.png'}};
const products={
  'hkor:acptot':product,
  'asia:gph500':{id:'gph500',category:'asia',label:'500 고도,기온,풍속',patternByModel:{kim_gdps:'x'}},
  'asia:surfce':{id:'surfce',category:'asia',label:'해면기압, 누적강수량',patternByModel:{}}
};
let refreshes=0;
const context={console,Date,Map,Set,
  modelCompareMode:false,compareModels:[],currentModel:'kim_gdps',currentMainMenu:'forecast',timeMode:'UTC',
  getSelectedUTCDate:()=>new Date(base.getTime()),getCurrentProduct:()=>product,getCurrentAuxToken:()=>'',
  getCurrentRunCycleStepHours:()=>6,pad2:value=>String(value).padStart(2,'0'),
  getProductByIdInCategory:(category,id)=>products[`${category}:${id}`],
  productSupportsModel:(item,modelId)=>!!item?.patternByModel?.[modelId],
  getCurrentProductLabel:item=>item.label,getModelDisplayLabel:id=>id,getModelTimelineLabel:id=>id,
  getSelectedTimelineHourForPreserve:()=>24,invalidateSelectionAsyncWork:()=>{},stopCompareAnimation:()=>{},
  supportsModelCompareInCurrentMenu:()=>true,refreshView:()=>refreshes++,showViewerNotice:()=>{},
  getCurrentCategory:()=>'hkor',getActiveCategories:()=>[{id:'asia',name:'기본예상도'},{id:'hkor',name:'기본예상도(한반도)'}],
  currentProduct:'acptot'};
context.window=context;
vm.createContext(context);
for(const file of ['compare-mode.js','view-modes.js']){
  vm.runInContext(fs.readFileSync(path.join(root,file),'utf8'),context,{filename:file});
}
const run=code=>vm.runInContext(code,context);
context.stopCompareAnimation=()=>{};
// KIM GDAPS처럼 00/12UTC는 +240h, 06/18UTC는 +60h까지 만든다고 가정한다.
context.getForecastHoursForPanel=panel=>{
  const hour=panel.runUTC.getUTCHours();
  const max=hour%12===0?240:60;
  return Array.from({length:max/6+1},(_,i)=>i*6);
};

run('toggleTrendMode()');
assert.equal(run('getViewModeKey()'),'trend-slider');
assert.equal(run('trendBaseLead'),24,'Turning trend on keeps the selected lead');
const offsets=Array.from(run('buildTrendRunOffsets()'));
assert.equal(offsets[0],0,'The selected (newest) run is the left end of the slider');
assert.deepEqual(offsets.slice(0,6),[0,-6,-12,-18,-24,-30]);
assert.equal(offsets.at(-1),-216,'00/12UTC runs go back until +240h');
assert(!offsets.includes(-42),'06/18UTC runs stop where their shorter forecast ends (+60h)');
assert(offsets.includes(-30),'18UTC run two days back still reaches +54h');
assert.deepEqual([-6,-12,-30].map(offset=>run(`getTrendLeadForOffset(${offset})`)),[30,36,54],
  'Each earlier cycle needs a longer lead for the same valid time');

run("setTrendView('calendar')");
assert.equal(run('getViewModeKey()'),'trend-calendar');
assert.equal(run('isPanelGridMode()'),true,'Calendar view draws a grid');
const panels=run('getTrendPanels()');
assert.equal(panels[0].runUTC.getTime(),base.getTime(),'Newest cycle comes first (left)');
assert.equal(panels[1].leadOffset,6);
assert.equal(run('getPanelLeadHour(getTrendPanels()[1],24)'),30);
assert.equal(panels.length,offsets.length);
assert.equal(run('getTimelinePanels().length'),1,'Calendar timeline keeps a single base row');

(async()=>{
run('toggleOverviewMode()');
assert.equal(run('getViewModeKey()'),'overview','Modes are mutually exclusive');
assert.equal(run('trendMode'),false);
assert.deepEqual(Array.from(run('overviewSelections'),item=>`${item.category}:${item.id}`),['hkor:acptot','asia:gph500'],
  'The viewed product comes first, then the defaults the model supports (asia ept850 is missing here), without duplicates');
assert.equal(run('currentProduct'),'acptot','The viewed product stays the reference product');
{
  const viewed={id:'surfce',category:'asia',label:'해면기압, 누적강수량'};
  const saved=context.getCurrentProduct;
  context.getCurrentProduct=()=>viewed;
  assert.deepEqual(Array.from(run('getDefaultOverviewSelections()'),item=>`${item.category}:${item.id}`),['asia:surfce','asia:gph500','hkor:acptot'],
    'The product viewed in another mode comes before the defaults');
  context.getCurrentProduct=saved;
}
run("overviewSelections=[{category:'asia',id:'gph500'}]");
await run("toggleOverviewProduct('asia','surfce')");
await run("toggleOverviewProduct('hkor','acptot')");
const overview=run('getOverviewPanels()');
assert.deepEqual(Array.from(overview,panel=>panel.key),['kim_gdps:asia:gph500:','kim_gdps:asia:surfce:','kim_gdps:hkor:acptot:'],
  'Products from different categories can be combined');
assert.equal(overview[1].product,null,'Unsupported products show a placeholder instead of an image');
assert.equal(run('getOverviewSummaryLabel()'),'500 고도,기온,풍속 외 2개');
assert.equal(run("formatOverviewSelectionLabel(overviewSelections[1])"),'기본예상도 > 해면기압, 누적강수량',
  'Selections show their parent category');
const pinned=run('getOverviewPickerConfig()').pinned();
assert.deepEqual(Array.from(pinned,item=>item.label),['기본예상도 > 500 고도,기온,풍속','기본예상도 > 해면기압, 누적강수량'],
  'The picker lists only selections outside the opened category');
await run("toggleOverviewProduct('asia','gph500')");
await run("toggleOverviewProduct('asia','surfce')");
assert.equal(run('overviewSelections.length'),1);
await run("toggleOverviewProduct('hkor','acptot')");
assert.equal(run('overviewSelections.length'),1,'At least one product stays selected');

context.modelCompareMode=false;
run('turnOffOtherViewModes("compare")');
assert.equal(run('overviewMode'),false);
assert(refreshes>0);

// 자체 생산(공개) 이미지 모델: 색인에 이미지가 있는 cycle만 예측경향에 넣는다.
context.CDSPublicCharts={getRevision:()=>1,usesSource:id=>id==='gfs',publicWindowExpired:()=>false,
  supportsProduct:()=>true,supportsReplacement:()=>false,
  resolveUrls:({runUTC})=>base.getTime()-runUTC.getTime()<=24*3600000?['x.webp']:[]};
context.currentModel='gfs';
run('disableViewModes()');
run('toggleTrendMode()');
assert.deepEqual(Array.from(run('buildTrendRunOffsets()')),[0,-6,-12,-18,-24],
  'Public-image cycles without a manifest image are left out');
console.log('View modes: trend cycles/offsets/leads, calendar order, overview cross-category panels and exclusivity passed');
})().catch(error=>{console.error(error);process.exit(1);});
