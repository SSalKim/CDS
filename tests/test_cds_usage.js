const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const {webcrypto}=require('node:crypto');
function environment({allowed=true,hidden=false,cookie='',statuses=[],storage={}}={}){
 const calls=[],store=new Map(Object.entries({'cds.analytics.optout':allowed?'0':'1',...storage}));
 const context={URL,console,crypto:webcrypto,navigator:{},location:{href:'https://ssalkim.github.io/CDS/'},
   localStorage:{getItem:key=>store.has(key)?store.get(key):null,setItem:(key,value)=>store.set(key,String(value)),removeItem:key=>store.delete(key)},
   document:{cookie,visibilityState:hidden?'hidden':'visible',addEventListener(){}},
   setTimeout:()=>1,clearTimeout(){},innerWidth:1200,matchMedia:()=>({matches:false}),
   addEventListener(){},CDS_USAGE_CONFIG:{enabled:true,endpoint:'https://statistics.example/collect',measurementId:'G-TEST'},
   fetch:async(url,options)=>{calls.push({url,body:JSON.parse(options.body),credentials:options.credentials});
     const status=statuses.length?statuses.shift():202;if(status==='offline')throw new TypeError('Failed to fetch');return {status};}};
 context.window=context;vm.createContext(context);vm.runInContext(fs.readFileSync('cds-usage.js','utf8'),context);
 return {context,calls,store};
}
const params={menu:'forecast',category:'asia',model_id:'gfs',model_name:'GFS',product_id:'gph500',product_name:'500 고도',
 run_utc:'2026-11-17T00:00:00.000Z',valid_utc:'2026-11-18T00:00:00.000Z',forecast_hour:24,email:'not-sent@example.com',image_url:'not sent'};
(async()=>{
 const active=environment();active.context.CDSUsage.record('cds_product_view',params);await active.context.CDSUsage.flush();
 assert.equal(active.calls.length,1);assert.equal(active.calls[0].body.events[0].forecast_hour,24);
 assert.equal(active.calls[0].body.events[0].email,undefined);assert.equal(active.calls[0].body.events[0].image_url,undefined);
 assert.equal(active.calls[0].credentials,'omit');
 const aux=environment();aux.context.CDSUsage.record('cds_product_view',{...params,detail_token:'47108',detail_label:'지점 108 서울'});await aux.context.CDSUsage.flush();
 assert.equal(aux.calls[0].body.events[0].detail_token,'47108');assert.equal(aux.calls[0].body.events[0].detail_label,'지점 108 서울');
 // 보기 방식: 슬라이더·달력 예측경향은 하나, 그 밖의 단일 화면 변형은 기본.
 for(const [context,mode] of [[undefined,'single'],['nmsc_stack','single'],['compare','compare'],['overview','overview'],['trend-slider','trend'],['trend-calendar','trend']]){
 const state=environment();state.context.CDSUsage.record('cds_product_view',{...params,view_context:context,screen_category:'asia'});await state.context.CDSUsage.flush();
 const [sent]=state.calls[0].body.events;assert.equal(sent.view_mode,mode);assert.equal(sent.view_context,mode==='compare'?'compare':'single');assert.equal(sent.screen_category,'asia');
 }
 for(const [agent,expected] of [['Mozilla/5.0 (iPhone) Mobile','mobile'],['Mozilla/5.0 (Android) Mobile','mobile'],['Mozilla/5.0 (iPad)','tablet'],['Mozilla/5.0 (Windows NT 10.0)','desktop']]){
 const state=environment();state.context.navigator.userAgent=agent;state.context.CDSUsage.record('cds_product_view',params);await state.context.CDSUsage.flush();assert.equal(state.calls[0].body.events[0].device_class,expected);
 }
 for(const options of [{allowed:false},{hidden:true}]){const state=environment(options);state.context.CDSUsage.record('cds_product_view',params);await state.context.CDSUsage.flush();assert.equal(state.calls.length,0);}
 const gpc=environment();gpc.context.navigator.globalPrivacyControl=true;gpc.context.CDSUsage.record('cds_product_view',params);await gpc.context.CDSUsage.flush();assert.equal(gpc.calls.length,0);
 const disabled=environment();disabled.context.CDS_USAGE_CONFIG.enabled=false;disabled.context.CDSUsage.record('cds_product_view',params);await disabled.context.CDSUsage.flush();assert.equal(disabled.calls.length,0);
 const opt=environment();opt.context.CDSUsage.record('cds_product_view',params);opt.context.CDSUsage.setEnabled(false);await opt.context.CDSUsage.flush();assert.equal(opt.calls.length,0);
 // 식별자: Analytics가 차단돼도 세고, Analytics 쿠키가 있으면 이어받고, 한 번 정한 값은 유지한다.
 const view=async state=>{state.context.CDSUsage.record('cds_product_view',params);await state.context.CDSUsage.flush();return state.calls.at(-1)?.body;};
 const blocked=environment(),first=await view(blocked),second=await view(blocked);
 assert.match(first.client_id,/^\d{1,20}\.\d{1,20}$/);assert.match(first.session_id,/^\d{1,20}$/);
 assert.equal(second.client_id,first.client_id);assert.equal(second.session_id,first.session_id);
 assert.ok(Number.isSafeInteger(first.sent_at));
 const cookie=environment({cookie:'a=1; _ga=GA1.1.123456.987654; _ga_X=GS2.1.s1$o1'});
 assert.equal((await view(cookie)).client_id,'123456.987654');
 cookie.context.document.cookie='_ga=GA1.1.999.888';
 assert.equal((await view(cookie)).client_id,'123456.987654','a stored id outlives the cookie');
 const idle=environment({storage:{'cds.usage.session':JSON.stringify({id:'42',at:Date.now()-31*60000})}});
 assert.notEqual((await view(idle)).session_id,'42','30 idle minutes start a new session');
 const busy=environment({storage:{'cds.usage.session':JSON.stringify({id:'42',at:Date.now()-60000})}});
 assert.equal((await view(busy)).session_id,'42');
 blocked.context.CDSUsage.setEnabled(false);
 assert.equal(blocked.store.has('cds.usage.client'),false,'opting out deletes the ids');assert.equal(blocked.store.has('cds.usage.session'),false);
 const noStorage=environment();noStorage.context.localStorage.setItem=()=>{throw Error('denied');};
 await view(noStorage);assert.equal(noStorage.calls.length,0);
 const bot=environment();bot.context.navigator.userAgent='Mozilla/5.0 (compatible; Googlebot/2.1)';
 await view(bot);assert.equal(bot.calls.length,0);
 // 재전송: 서버 오류·429·네트워크 오류는 같은 기록을 다시 보내고, 400은 버린다.
 for(const failure of [503,429,'offline']){
  const state=environment({statuses:[failure]});
  const failed=(await view(state)).events[0].event_id;
  await state.context.CDSUsage.flush();
  assert.equal(state.calls.length,2,String(failure));assert.equal(state.calls[1].body.events[0].event_id,failed);
  await state.context.CDSUsage.flush();assert.equal(state.calls.length,2);
 }
 const rejected=environment({statuses:[400]});await view(rejected);await rejected.context.CDSUsage.flush();assert.equal(rejected.calls.length,1);
 const offline=environment({statuses:['offline']});offline.context.navigator.onLine=false;
 await view(offline);await offline.context.CDSUsage.flush();assert.equal(offline.calls.length,1);
 const down=environment({statuses:Array(20).fill(503)});await view(down);
 for(let i=0;i<12;i++)await down.context.CDSUsage.flush();
 assert.equal(down.calls.length,6,'one send and five retries');
 // 레이더, 태풍 모델예측, 주간예보가이던스.
 const other=environment();
 other.context.CDSUsage.record('radar_view',{radar_key:'HSP|KMA|ECHD',radar_label:'HSR(최적) / 기상청 / 에코',frame_utc:'2026-12-17T03:05:00.000Z',image_source:'kma_radar'});
 const storm={storm_year:'2026',storm_stage:'TYP',storm_number:26,storm_name:'NOKAEN',storm_label:'26호 노카엔',fcst_hours:120,forecast_range:'5일예측',data_time:'2026121700'};
 other.context.CDSUsage.record('vtg_storm_view',storm);
 other.context.CDSUsage.record('vtg_image_load_failed',{...storm,data_time:'202612170600'});
 const guidance={station_id:'47108',station_label:'108 서울',run_utc:'2026-12-22T00:00:00.000Z',page_location:'not sent'};
 other.context.CDSUsage.record('guidance_view',guidance);
 other.context.CDSUsage.record('guidance_view',{run_utc:guidance.run_utc,lat:37.12345,lon:127.54321});
 other.context.CDSUsage.record('verify_view',{group:'surface',station_id:'',station_label:'',run_utc:'2026-12-18T00:00:00.000Z'});
 other.context.CDSUsage.record('verify_view',{group:'upper',station_id:'47186',station_label:'47186 태풍센터',run_utc:'2026-12-18T00:00:00.000Z'});
 other.context.CDSUsage.record('some_other_event',params);
 await other.context.CDSUsage.flush();
 const sent=other.calls[0].body.events;
 assert.deepEqual(sent.map(e=>[e.outcome,e.menu,e.region,e.model_id,e.product_id,e.product_label,e.detail_token,e.run_utc]),[
  ['view','radar','HSP','kma_radar','HSP_KMA_ECHD','HSR(최적) / 기상청 / 에코','','2026-12-17T03:05:00.000Z'],
  ['view','typhoon','TYP','vtg','2026_TYP_26_NOKAEN','26호 노카엔','120','2026-12-17T00:00:00.000Z'],
  ['missing','typhoon','TYP','vtg','2026_TYP_26_NOKAEN','26호 노카엔','120','2026-12-17T06:00:00.000Z'],
  ['view','guidance','station','guidance','meteogram','Forecast Meteogram','47108','2026-12-22T00:00:00.000Z'],
  ['view','guidance','point','guidance','meteogram','Forecast Meteogram','','2026-12-22T00:00:00.000Z'],
  ['view','verify','surface','verify','verification','Forecast Verification','','2026-12-18T00:00:00.000Z'],
  ['view','verify','upper','verify','verification','Forecast Verification','47186','2026-12-18T00:00:00.000Z']]);
 assert.equal(sent.at(-4).detail_label,'108 서울');assert.equal(sent.at(-4).load_ms,null);assert.equal(sent.at(-1).detail_label,'47186 태풍센터');
 assert.doesNotMatch(JSON.stringify(sent),/37\.12|127\.54|not sent/,'typed coordinates never leave the browser');
 const {cleanEvent}=await import('../analytics_service/src/data.js');
 for(const event of sent) cleanEvent(event);
 console.log('Usage collector: metadata allowlist, batching, opt-out, GPC, hidden pages, anonymous ids, retries, radar, typhoon, guidance and verification passed');
})().catch(error=>{console.error(error);process.exitCode=1;});
