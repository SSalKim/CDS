const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');

const BASE='https://charts.example.test/';
const DAY='20261229/'+'a'.repeat(16)+'/';
const REV='b'.repeat(16),NEXT='c'.repeat(16);
const objects=new Map(),requests=[];
const clock={value:Date.parse('2026-12-29T20:00:00Z')};
const context={console,URL,URLSearchParams,AbortController,setTimeout,clearTimeout,setInterval:()=>1,clearInterval:()=>{},
  location:{hostname:'ssalkim.github.io'},CDS_PUBLIC_CHARTS_R2_BASE:BASE,
  Date:class extends Date{static now(){return clock.value;}},
  fetch:async url=>{
    requests.push(url.slice(BASE.length));
    const value=objects.get(url.slice(BASE.length));
    return {ok:!!value,status:value?200:404,json:async()=>value};
  },
  window:undefined,currentMainMenu:'ensemble',currentModel:'aifs_ens',currentProduct:'srf3',
  productCategory:{value:'srf3'},runDate:{value:'2026-12-29'},runHour:{value:'12:00'},timeMode:'UTC',
  getCurrentCategory:()=>context.productCategory.value};
context.window=context;
vm.createContext(context);
for(const file of ['public-charts.js','models.js','ensemble.js','aux-data.js','aux-rules.js','catalog-config.js','catalog-core.js',
  'model-menu.js','product-menu.js','catalog-selection.js','aux-panel.js','time-controls.js','forecast-domain.js','compare-mode.js',
  'chart-utils.js','main-menu.js']){
  vm.runInContext(fs.readFileSync(path.join(__dirname,'..',file),'utf8'),context);
}
const evaluate=code=>vm.runInContext(code,context);
const plain=value=>JSON.parse(JSON.stringify(value));
const store=context.CDSPublicCharts;
const run=new Date('2026-12-29T12:00:00Z');
const product=(category,id=category)=>({category,id});
const urls=(category,id,detail,forecastHour)=>plain(store.resolveUrls({modelId:'aifs_ens',product:product(category,id),runUTC:run,detail,forecastHour}));
const settle=()=>new Promise(resolve=>setTimeout(resolve,20));

(async()=>{
  objects.set('manifest/index.json',{schema:2,images:'drive',generated_at:'2026-12-29T19:59:00Z',models:{},runs:{}});
  // The list is long, so nobody reads it before the ensemble menu asks for the model.
  await store.load();
  assert.deepEqual(requests,['manifest/index.json']);
  assert.equal(store.getStatus('aifs_ens'),'loading');
  await settle();
  // Nothing was produced yet: the button turns grey, the page goes on.
  assert.equal(store.getStatus('aifs_ens'),'ready');
  assert.equal(store.hasPublishedCharts('aifs_ens'),false);
  assert.match(evaluate("getPublicModelUnavailableReason('aifs_ens')"),/공개된 자체 생산 이미지가 없습니다/);

  const charts=[['srf3','eps',47108],['mp03','no5',0],['days','no1',0],['prob','no2',6],['prob','no2',360],['stdv','mslp',0],['stdv','mslp',12],
    ['spgt','hg03',24],['nhem','mean',24],['nhem','hg02',30]].map((row,index)=>[...row,`${DAY}${index*100}-100`]);
  objects.set('ensemble/index.json',{cycles:{2026122912:{rev:REV,charts:10,complete:false}}});
  objects.set(`ensemble/aifsens/2026122912.${REV}.json`,{model:'aifsens',cycle:'2026122912',charts});
  let changes=0;
  store.startPolling(()=>{changes++;});
  clock.value+=61000;
  await store.load();
  assert(changes>0);
  assert.deepEqual(plain(store.readyCycles('aifs_ens')),['2026122912']);
  assert.deepEqual(plain(store.readyCycles('aifs_ens',product('lrf6'))),[]);
  assert.equal(evaluate("getPublicModelUnavailableReason('aifs_ens')"),'');

  assert.deepEqual(urls('srf3','srf3','47108'),[`${BASE}charts/pack/${DAY}0-100/aifs_ens_srf3_47108_2026122912.webp`]);
  assert.deepEqual(plain(store.packedImage(urls('srf3','srf3','47108')[0])),{url:`${BASE}charts/pack/20261229/${'a'.repeat(16)}.bin`,offset:0,length:100});
  assert.deepEqual(urls('srf3','srf3','47110'),[]);
  assert.match(urls('mp03','mp03','no5')[0],/aifs_ens_mp03_no5_2026122912\.webp$/);
  assert.match(urls('prep','prep','no2',360)[0],/aifs_ens_prob_rain_no2_s360_/);
  assert.deepEqual(urls('prep','prep','no2',0),[]);
  assert.match(urls('stdv','mslp',null,12)[0],/aifs_ens_stdv_mslp_s012_/);
  assert.match(urls('spgt','spgt','hg03',24)[0],/aifs_ens_stdv_spgt_hg03_s024_/);
  assert.match(urls('nhem','stdv',null,24)[0],/aifs_ens_nhem_spgt_mean_s024_/);
  assert.match(urls('nhem','spgt','hg02',30)[0],/aifs_ens_nhem_spgt_hg02_s030_/);
  assert.deepEqual(plain(store.readyHours({modelId:'aifs_ens',product:product('nhem','stdv'),runUTC:run})),[24]);
  assert.deepEqual(plain(store.readyHours({modelId:'aifs_ens',product:product('mp03'),runUTC:run})),[0]);
  for(const [category,id] of [['stdv','et85'],['stmp','mslp'],['trd3','prcp'],['snwp','snwp'],['week','week'],['asia','surfce']]){
    assert.equal(store.supportsProduct('aifs_ens',product(category,id)),false,category+':'+id);
  }
  // Names follow KIM_EPSG's files.
  for(const [category,id,options] of [['days','days',{forecastHour:0,detail:'no1'}],['stdv','mslp',{forecastHour:12}],['spgt','spgt',{forecastHour:24,detail:'hg03'}],
    ['nhem','stdv',{forecastHour:24}],['nhem','spgt',{forecastHour:30,detail:'hg02'}],['prep','prep',{forecastHour:6,detail:'no2'}]]){
    const shown=evaluate('ENSEMBLE_PRODUCTS').find(item=>item.category===category && item.id===id);
    const pattern=[shown.patternByModel.kim_epsg].flat()[0];
    const kim=pattern.replace('{detail}',options.detail).replace('{fh}',String(options.forecastHour).padStart(3,'0')).replace('{run}','2026122912');
    assert.equal(urls(category,id,options.detail,options.forecastHour)[0].split('/').pop(),kim.replace('kim_epsg_','aifs_ens_').replace('.png','.webp'));
  }
  // The other self-made models never draw ensemble products.
  assert.equal(store.supportsProduct('aifs',product('srf3')),false);

  const select=(category,id=category)=>{context.productCategory.value=category;context.currentProduct=id;};
  assert.equal(evaluate("isModelVisibleInCurrentMenu('aifs_ens')"),true);
  assert.equal(evaluate("isModelVisibleInCurrentMenu('aifs')"),false);
  assert.equal(evaluate('productUsesForecastHour()'),false);
  assert.deepEqual(plain(evaluate('getForecastHoursForCurrentSelection()')),[0]);
  select('stdv','h500');
  assert.equal(evaluate('productUsesForecastHour()'),true);
  assert.deepEqual(plain(evaluate('getForecastHoursForCurrentSelection()')),Array.from({length:61},(_,index)=>index*6));
  select('prep');
  assert.equal(evaluate('getForecastHoursForCurrentSelection()[0]'),6);
  assert(plain(evaluate('getComparableModelsForCurrentProduct()')).includes('aifs_ens'));
  assert.match(evaluate("getTemporaryProductNote(getCurrentProduct(),'aifs_ens')"),/3일/);
  const stations=evaluate("resolveAuxItems(AUX_OPTION_SETS.kmaStations.items,AUX_USAGE_RULES.ensemble.srf3)").filter(item=>item.type==='item' && !item.disabled);
  assert.equal(stations.length,58);

  // Asked again within a minute: nothing is read. A list that cannot be read leaves the one before it.
  const count=requests.filter(key=>key.startsWith('ensemble/')).length;
  await store.load();
  assert.equal(requests.filter(key=>key.startsWith('ensemble/')).length,count);
  clock.value+=61000;
  objects.set('ensemble/index.json',{cycles:{2026122912:{rev:NEXT,charts:11,complete:true}}});
  await store.load();
  assert.equal(urls('srf3','srf3','47108').length,1);
  clock.value+=61000;
  objects.set(`ensemble/aifsens/2026122912.${NEXT}.json`,{model:'aifsens',cycle:'2026122912',charts:[...charts,['lrf6','eps',47108,`${DAY}2000-9`]]});
  await store.load();
  assert.deepEqual(plain(store.readyCycles('aifs_ens',product('lrf6'))),['2026122912']);
  // The timetable: each run's stage, following the index even when the list itself is the same.
  assert.deepEqual(plain(await store.readEnsembleRuns()),{'2026122912':{complete:true}});
  clock.value+=61000;
  objects.set('ensemble/index.json',{cycles:{2026122912:{rev:NEXT,charts:11,complete:false,updated_at:'2026-12-29T19:00:00+00:00'}}});
  assert.deepEqual(plain(await store.readEnsembleRuns()),{'2026122912':{complete:false,updatedAt:'2026-12-29T19:00:00+00:00'}});
  context.currentMainMenu='forecast';
  assert.equal(evaluate("isModelVisibleInCurrentMenu('aifs_ens')"),false);
  console.log('AIFS-ENS viewer tests passed');
})().catch(error=>{console.error(error);process.exit(1);});
