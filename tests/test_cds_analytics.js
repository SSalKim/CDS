const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
function setup(){
  const events=[];
  const context={console,Map,Date,URL,location:{href:'https://ssalkim.github.io/CDS/',hostname:'ssalkim.github.io'},
    gtag:(command,event,params)=>events.push({command,event,params})};
  context.window=context;
  vm.createContext(context);
  vm.runInContext(fs.readFileSync(path.join(__dirname,'..','cds-analytics.js'),'utf8'),context);
  return {context,events,track:params=>context.CDSAnalytics.trackProductView({menu:'forecast',category:'asia',
    product_id:'gph500',product_key:'forecast|asia|gph500|gfs',product_name:'500 고도,기온,풍속',model_id:'gfs',
    run_utc:'2026-11-17T00:00:00.000Z',forecast_hour:0,view_context:'single',...params})};
}
{
  const {events,track}=setup();
  track({});track({});
  assert.equal(events.length,1,'automatic refresh of the same displayed image is ignored');
  track({forecast_hour:3});
  track({forecast_hour:240});
  track({forecast_hour:0});
  assert.equal(events.length,4,'each changed forecast lead remains in detailed history');
  track({run_utc:'2026-11-17T06:00:00.000Z'});
  assert.equal(events.length,5,'the next initialization is a different view');
}
{
  const {events,track}=setup();
  for(const model of ['gfs','aifs','aigfs','cmc']) track({model_id:model,view_context:'compare'});
  assert.equal(events.length,4,'comparison models are all recorded separately');
  for(const model of ['gfs','aifs','aigfs','cmc']) track({model_id:model,view_context:'compare'});
  assert.equal(events.length,4,'a comparison refresh does not inflate history');
  track({view_context:'single'});
  track({view_context:'compare'});
  assert.equal(events.length,6,'switching presentation modes starts a new display');
}
{
  const {context,events,track}=setup();
  context.CDSUsage={isAllowed:()=>false,record:()=>{throw Error('must not collect');}};
  track({});
  assert.equal(events.length,0,'opt-out stops both collectors');
}
{
  const {events,track}=setup();
  const panels=[{view_context:'overview'},{view_context:'overview',product_id:'wnd850'},{view_context:'overview',detail_token:'47108'},
    {view_context:'trend-calendar'},{view_context:'trend-calendar',run_utc:'2026-11-16T18:00:00.000Z'}];
  for(const group of [panels.slice(0,3),panels.slice(3)]){
    const before=events.length;
    group.forEach(track);group.forEach(track);
    assert.equal(events.length,before+group.length,'redrawing a multi-panel screen records each panel once');
  }
}
{
  let listener=null;
  const events=[];
  const context={console,Map,Date,URL,location:{href:'https://ssalkim.github.io/CDS/',hostname:'ssalkim.github.io'},
    document:{visibilityState:'hidden',addEventListener:(type,fn)=>{if(type==='visibilitychange') listener=fn;}},
    gtag:(command,event,params)=>events.push({command,event,params})};
  context.window=context;
  vm.createContext(context);
  vm.runInContext(fs.readFileSync(path.join(__dirname,'..','cds-analytics.js'),'utf8'),context);
  const chart=params=>({menu:'forecast',category:'asia',product_id:'gph500',model_id:'gfs',run_utc:'2026-11-17T00:00:00.000Z',forecast_hour:0,view_context:'single',...params});
  context.CDSAnalytics.trackProductMissing(chart({}));
  context.CDSAnalytics.trackProductView(chart({}));
  context.CDSAnalytics.trackProductView(chart({forecast_hour:6}));
  context.CDSAnalytics.trackRadarView({radar_key:'HSP|KMA|ECHD',pane_index:1});
  context.CDSAnalytics.trackTyphoonView({storm_key:'a',fcst_hours:120});
  assert.equal(events.length,0,'nothing is recorded while the tab is in the background');
  context.document.visibilityState='visible';listener();
  assert.deepEqual(events.map(item=>[item.event,item.params.forecast_hour]),[['cds_product_view',6],['radar_view',undefined],['vtg_storm_view',undefined]],
    'the last chart drawn in the background is recorded once the tab is shown');
  listener();
  assert.equal(events.length,3);
}
{
  // 주간예보가이던스: 지점·기준 사이클이 바뀔 때만 세고, 위경도와 주소의 ? # 뒤는 어디에도 보내지 않는다.
  const {context,events}=setup(),recorded=[];
  Object.assign(context.location,{origin:'https://cds3.uzo1o1.party',pathname:'/meteogram.html',search:'?lat=37.12345&lon=127.54321',hash:'#invite'});
  context.CDSUsage={isAllowed:()=>true,record:(name,params)=>recorded.push([name,params])};
  const seoul={analytics_key:'47108',station_id:'47108',station_label:'108 서울',run_utc:'2026-12-22T00:00:00.000Z'};
  context.CDSAnalytics.trackGuidanceView(seoul);context.CDSAnalytics.trackGuidanceView(seoul);
  assert.equal(events.length,1,'redrawing the same station and cycle is one view');
  context.CDSAnalytics.trackGuidanceView({...seoul,run_utc:'2026-12-21T12:00:00.000Z'});
  context.CDSAnalytics.trackGuidanceView({analytics_key:'37.12345,127.54321',station_id:'',station_label:'',run_utc:seoul.run_utc});
  assert.equal(events.length,3);assert.equal(recorded.length,3);
  assert.equal(events[0].event,'guidance_view');assert.equal(events[0].params.page_location,'https://cds3.uzo1o1.party/meteogram.html');
  assert.doesNotMatch(JSON.stringify([events,recorded]),/37\.12|127\.54|invite|lat=/);
}
{
  // 수치모델종합검증: 구분이나 지점이 바뀔 때만 센다.
  const {context,events}=setup();
  const view={group:'surface',station_id:'',station_label:'',run_utc:'2026-12-18T00:00:00.000Z'};
  context.CDSAnalytics.trackVerifyView(view);context.CDSAnalytics.trackVerifyView(view);
  context.CDSAnalytics.trackVerifyView({...view,group:'upper'});
  context.CDSAnalytics.trackVerifyView({...view,group:'upper',station_id:'47186',station_label:'47186 태풍센터'});
  assert.deepEqual(events.map(item=>[item.event,item.params.product_label]),[['verify_view','지상 전체'],['verify_view','고층 전체'],['verify_view','고층 47186 태풍센터']]);
}
console.log('CDS analytics: forecast leads, cycles, comparison models, refresh suppression, background tabs and opt-out passed');
