// ECMWF 한반도 0.25°/0.1° 두 자료: 기본은 0.1°, 없는 시각은 0.25°, 타임라인은 자료마다 한 줄.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');

const root=path.join(__dirname,'..');
const run00=new Date('2026-12-23T00:00:00Z'),run06=new Date('2026-12-23T06:00:00Z');
const product={id:'gph500',category:'hkor'},asia={id:'gph500',category:'asia'};
const saved={};
let run=run00,reloads=0;
const fine=new Set([0,24,252]);
const context={console,Date,Map,Set,Number,
  modelCompareMode:false,compareModels:[],currentModel:'ecmwf',currentMainMenu:'forecast',timeMode:'UTC',
  slider:{value:'1'},currentForecastList:[0,24,48,240,252],
  localStorage:{getItem:key=>saved[key] ?? null,setItem:(key,value)=>{saved[key]=value;}},
  getSelectedUTCDate:()=>run,getCurrentProduct:()=>product,reloadForecastView:()=>{reloads++;},
  forecastTimelineState:{getLoadState:index=>'loaded'+index},
  isPublicChartModel:(model,runUTC,hour)=>runUTC===run06 || hour>240,
  CDSPublicCharts:{
    koreaHiresState:item=>item.category==='hkor'?'ready':'none',
    ecmwfExtension:(runUTC,hour)=>runUTC===run00 && hour>240,
    resolveKoreaHires:({forecastHour})=>fine.has(forecastHour)?['fine'+forecastHour]:[],
    resolveUrls:({forecastHour})=>forecastHour<=24?['low'+forecastHour]:[]
  }};
context.window=context;
vm.createContext(context);
for(const file of ['compare-mode.js','view-modes.js']) vm.runInContext(fs.readFileSync(path.join(root,file),'utf8'),context,{filename:file});
const evaluate=code=>vm.runInContext(code,context);
const urls=(forecastHour,source,item=product,modelId='ecmwf')=>{
  const found=context.resolveEcmwfKoreaUrls({modelId,product:item,runUTC:run,forecastHour},source);
  return found && [...found];
};

assert.equal(evaluate('ecmwfKoreaFine'),true,'0.1 degrees is the default');
assert.deepEqual(urls(24),['fine24']);
assert.equal(urls(48),null,'A lead without it falls back to 0.25 degrees');
assert.deepEqual(urls(48,'fine'),[],'Its own row says missing');
assert.equal(urls(24,'low'),null);
assert.deepEqual(urls(252,'low'),[],'KMA stops at 240 h');
assert.equal(urls(24,null,asia),null,'Asia has one source');
assert.equal(urls(24,null,product,'gfs'),null);

const shown=hour=>context.getShownEcmwfSource(product,run,hour);
assert.deepEqual([0,48,252].map(shown),['fine','low','fine']);
assert.deepEqual([0,1,2,3,4].map(index=>context.getEcmwfRowState('fine',index)),['loaded0','loaded1','missing','missing','loaded4']);
assert.deepEqual([0,2,4].map(index=>context.getEcmwfRowState('low',index)),['loading','loaded2','unsupported'],
  'The KMA row waits for its own check where the 0.1 degree image is shown');

run=run06;
assert.deepEqual([1,2,3].map(index=>context.getEcmwfRowState('low',index)),['available','loaded2','loaded3'],'06/18Z reads our own index');
run=run00;

const panels=context.splitEcmwfTimelinePanels([{key:'ecmwf',kind:'model',modelId:'ecmwf',product,runUTC:run},
  {key:'gfs',kind:'model',modelId:'gfs',product,runUTC:run},{key:'o1',kind:'overview',modelId:'ecmwf',product,runUTC:run}]);
assert.deepEqual([...panels.map(panel=>panel.key)],['ecmwf@low','ecmwf@fine','gfs','o1']);
assert.deepEqual([...panels.slice(0,2).map(panel=>panel.timelineLabel)],['ECMWF 0.25°','ECMWF 0.1°']);
assert.equal(context.getPanelTimelineKey({key:'ecmwf',kind:'model',modelId:'ecmwf',product,runUTC:run},48),'ecmwf@low');

// 기상청 줄은 240시간에서 끝나고(빗금 칸 없음) 06/18Z 줄은 그대로다.
const classes=()=>{const set=new Set();return {set,toggle:(name,on)=>{on?set.add(name):set.delete(name);}};};
const makeRow=()=>{const segments=[0,1,2,3,4].map(index=>({dataset:{index:String(index)},classList:classes()}));
  return {segments,classList:classes(),querySelectorAll:()=>segments};};
const marked=(row,name)=>row.segments.flatMap((segment,index)=>segment.classList.set.has(name)?[index]:[]);
const row=makeRow();
context.endEcmwfLowRow(row);
assert.deepEqual([marked(row,'is-past-end'),marked(row,'is-row-end'),row.classList.set.has('ends-early')],[[4],[3],true]);
run=run06;
context.endEcmwfLowRow(row);
assert.deepEqual([marked(row,'is-past-end'),marked(row,'is-row-end'),row.classList.set.has('ends-early')],[[],[],false]);
run=run00;

context.setEcmwfKoreaFine(false);
assert.equal(reloads,1);
assert.equal(saved['cds.viewer.ecmwf-korea-grid'],'low');
assert.equal(urls(24),null);
assert.deepEqual([24,252].map(shown),['low','fine']);
console.log('ECMWF Korea: 0.1 degree default, per-lead fallback, two timeline rows and the saved choice passed');
