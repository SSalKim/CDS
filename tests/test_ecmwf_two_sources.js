// ECMWF 한반도 0.25°/0.1° 두 자료: 기본은 0.1°, 없는 시각은 0.25°, 타임라인은 자료마다 한 줄.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');

const root=path.join(__dirname,'..');
const run00=new Date('2026-12-23T00:00:00Z'),run06=new Date('2026-12-23T06:00:00Z');
const product={id:'gph500',category:'hkor'},asia={id:'gph500',category:'asia'};
const saved={'cds.viewer.ecmwf-korea-grid':'low','cds.viewer.ecmwf-korea-source':'kma'};
let run=run00,reloads=0;
const fine=new Set([0,24,252]);
const context={console,Date,Map,Set,Number,
  modelCompareMode:false,compareModels:[],currentModel:'ecmwf',currentMainMenu:'forecast',timeMode:'UTC',
  slider:{value:'1'},currentForecastList:[0,24,48,240,252],
  localStorage:{getItem:key=>saved[key] ?? null,setItem:(key,value)=>{saved[key]=value;},removeItem:key=>{delete saved[key];}},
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

assert.equal(evaluate('ecmwfKoreaFine'),true,'0.1 degrees is the default, whatever an earlier visit saved');
assert.deepEqual(saved,{});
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

// 모델비교는 ECMWF 한 줄이고, 이름은 지금 시각에 보이는 자료를 따른다.
const twoSource={key:'ecmwf',kind:'model',modelId:'ecmwf',product,runUTC:run,timelineLabel:'ECMWF'};
const rows=index=>{context.slider.value=String(index);return [...context.nameEcmwfTimelinePanels([twoSource,
  {...twoSource,key:'gfs',modelId:'gfs',timelineLabel:'GFS'},{...twoSource,product:asia},{...twoSource,key:'o1',kind:'overview'}])];};
assert.deepEqual(rows(1).map(panel=>[panel.key,panel.timelineLabel,!!panel.twoSources]),
  [['ecmwf','ECMWF 0.1°',true],['gfs','GFS',false],['ecmwf','ECMWF',false],['o1','ECMWF',false]]);
assert.equal(rows(2)[0].timelineLabel,'ECMWF 0.25°','A lead without it is named after the picture shown');
assert.equal(rows(1)[0].source,undefined,'The row checks the picture that will be shown, stand-ins included');

// 고른 해상도 대신 다른 해상도가 나오는 칸만 연한 색으로 구별한다. 그림이 없는 칸은 그대로 회색이다.
const cell=(hour,state,panel=twoSource)=>{
  const classes=new Set(),segment={dataset:{time:'t',lead:'l'},setAttribute(){},
    classList:{add:name=>classes.add(name),remove:(...names)=>names.forEach(name=>classes.delete(name)),
      toggle:(name,on)=>on?classes.add(name):classes.delete(name)}};
  context.setTimelineSegmentAvailability(segment,state,context.getCompareStandIn(panel,hour));
  return [classes.has('is-stand-in'),segment.title];
};
const marked=rows(1)[0];
assert.deepEqual([0,48,252].map(hour=>cell(hour,'available',marked)),
  [[false,'이미지 있음'],[true,'이미지 있음 (0.25°로 대신)'],[false,'이미지 있음']]);
assert.deepEqual(cell(48,'missing',marked),[false,'이미지 없음']);
assert.deepEqual(cell(48,'available'),[false,'이미지 있음'],'Other models have no stand-ins');

context.setEcmwfKoreaFine(false);
assert.deepEqual([24,48,252].map(hour=>cell(hour,'available',marked)[0]),[false,false,true],'After 240 h the 0.1 degree picture stands in');
assert.equal(cell(252,'available',marked)[1],'이미지 있음 (0.1°로 대신)');
assert.equal(reloads,1);
assert.deepEqual(saved,{},'The choice is not kept for the next visit');
assert.equal(urls(24),null);
assert.deepEqual([24,252].map(shown),['low','fine']);
assert.deepEqual([1,4].map(index=>rows(index)[0].timelineLabel),['ECMWF 0.25°','ECMWF 0.1°']);
context.slider.value='1';

// 줄의 칸 누르기: 그 줄의 자료로 바꾸고 그 시각으로 간다. 그림이 없는 칸은 자료를 바꾸지 않는다.
let charts=0;
const states=['available','available','available','missing','loading'];
Object.assign(context,{updateForecastLabel(){},updateChart:()=>{charts++;},isPanelGridMode:()=>false});
context.forecastTimelineState={getLoadState:index=>states[index],clampIndex:index=>index};
const pick=(source,index)=>context.pickEcmwfSource(source,index);
assert.equal(pick('low',2),false,'Already on this row: only the time moves');
assert.equal(pick('fine',2),false,'No 0.1 degree picture there');
assert.equal(evaluate('ecmwfKoreaFine'),false);
assert.equal(pick('fine',1),true);
assert.equal(evaluate('ecmwfKoreaFine'),true);
assert.equal(context.slider.value,'1');
assert.equal(charts,1);
assert.equal(context.getEcmwfRowState('low',1),'available','The KMA cells seen before the switch stay available');
assert.equal(pick('low',4),false,'A hatched cell keeps the 0.1 degree choice');
assert.equal(pick('low',1),true);
assert.deepEqual(saved,{},'The choice is not kept for the next visit');
assert.equal(charts,2);

// 현재 위치의 노란색은 보이는 자료의 줄에만 있다.
const appSource=fs.readFileSync(path.join(root,'app.js'),'utf8');
vm.runInContext(appSource.match(/function isShownTimelineRow[\s\S]*?\n}\n/)[0],context);
const yellow=index=>{context.slider.value=String(index);return ['low','fine'].filter(context.isShownTimelineRow);};
assert.deepEqual([0,2,4].map(yellow),[['low'],['low'],['fine']]);
assert.equal(pick('fine',0),true);
assert.deepEqual([0,2,4].map(yellow),[['fine'],['low'],['fine']],'A lead without the chosen picture marks the row that is shown');
assert.equal(context.isShownTimelineRow(null),true);

// 고른 0.25도는 ECMWF 한반도를 보는 동안만 남는다: 사이클을 바꿔도 그대로, 다른 모델에 다녀오면 0.1도.
const wrap={dataset:{},replaceChildren(){}};
const texts=[];
const node=()=>({dataset:{},setAttribute(){},append(...children){texts.push(...children.filter(child=>typeof child==='string'));}});
context.document={getElementById:()=>wrap,createElement:node,createTextNode:node};
assert.equal(pick('low',1),true);
context.renderEcmwfSourceControls();
assert(texts.includes('ECMWF 모델 생산 안내') && texts.includes('252~360'),'The ? button lists what is made');
run=run06;
context.renderEcmwfSourceControls();
assert.equal(evaluate('ecmwfKoreaFine'),false,'Another cycle keeps the choice');
run=run00;
context.currentModel='gfs';
context.renderEcmwfSourceControls();
context.currentModel='ecmwf';
assert.equal(evaluate('ecmwfKoreaFine'),true,'Coming back starts with 0.1 degrees');

// 이용 통계: 화면에 나온 쪽의 줄 이름을 적는다. 같은 시각에서 자료만 바꿔도 다른 그림을 본 것이고, 같은 그림을 다시 그린 것은 세지 않는다.
const sent=[];
Object.assign(context,{URL,location:{href:'https://ssalkim.github.io/CDS/',hostname:'ssalkim.github.io'},gtag:(command,event,params)=>sent.push([event,params])});
vm.runInContext(fs.readFileSync(path.join(root,'cds-analytics.js'),'utf8'),context);
const track=payload=>{
  const before=sent.length;
  context.trackCompareProductViewAnalytics({modelId:'ecmwf',product,runUTC:run,forecastHour:24,urls:['https://example.com/a.webp'],loadedCount:1,...payload});
  return sent.slice(before).map(([event,params])=>[params.model_id,params.detail_token,params.detail_label].join('|'));
};
assert.deepEqual(track(),['ecmwf|0p1|ECMWF 0.1°']);
assert.deepEqual(track(),[],'Drawing the same picture again is not another view');
context.setEcmwfKoreaFine(false);
assert.deepEqual(track(),['ecmwf|0p25|ECMWF 0.25°'],'The other grid at the same lead is');
assert.deepEqual(track({forecastHour:252}),['ecmwf|0p1|ECMWF 0.1°'],'Only the 0.1 degree picture exists after 240 h');
context.setEcmwfKoreaFine(true);
assert.deepEqual(track({forecastHour:48}),['ecmwf|0p25|ECMWF 0.25°'],'A stand-in is recorded as what it is');
assert.deepEqual(track({forecastHour:48,missing:true}),['ecmwf||'],'No picture, no grid');
assert.deepEqual(track({product:asia}),['ecmwf||']);
assert.deepEqual(track({modelId:'gfs'}),['gfs||']);

// 기본 화면도 같은 값을 적는다.
vm.runInContext(appSource.match(/function getCurrentForecastAnalyticsParams[\s\S]*?(?=\nfunction )/)[0],context);
Object.assign(context,{currentProduct:'gph500',getAnalyticsUrlSource:()=>'r2'});
const single=(index,options)=>{context.slider.value=String(index);const {detail_token,detail_label}=context.getCurrentForecastAnalyticsParams(options);return [detail_token,detail_label];};
assert.deepEqual([0,2,4].map(index=>single(index,{loadedImages:[{}]})),[['0p1','ECMWF 0.1°'],['0p25','ECMWF 0.25°'],['0p1','ECMWF 0.1°']]);
assert.deepEqual(single(2),['','']);

console.log('ECMWF Korea: 0.1 degree default, per-lead fallback, two timeline rows and the choice for this view passed');
