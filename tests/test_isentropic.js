// ECMWF 등온위면: 직접 만든 한반도 0.1°만 있고, 00/12Z에 공개 목록에 있는 온위면만 고른다.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');

const root=path.join(__dirname,'..');
const read=name=>fs.readFileSync(path.join(root,name),'utf8');
const BASE='https://charts.example.test/',REV='a'.repeat(16);
const CYCLE='2026122412',now={value:Date.parse('2026-12-24T21:00:00Z')};
const isen={category:'isen',id:'isen'},run=new Date('2026-12-24T12:00:00Z');
const image=(product,hour,cycle=CYCLE)=>`ecmw1_${product.startsWith('isen')?`korea_isen_${product.slice(4)}K`:'hkor_'+product}_s${String(hour).padStart(3,'0')}_${cycle}_${'b'.repeat(16)}.webp`;
const row=(product,hour,cycle=CYCLE)=>[hour,'hkor',product,'r2_'+image(product,hour,cycle).replace('.webp',''),{r2:image(product,hour,cycle),
  ...(hour>240?{kma_confirmed_at:'2026-12-24T19:00:00Z',kma_reference_hour:240}:{})}];
const fragment=(cycle,charts)=>({schema:2,model:'ecmwf',cycle,images:'drive',leads:[0,24,240,252],charts});

async function main(){
  const context={console,URL,URLSearchParams,location:{hostname:'cds3.example.test'},
    Date:class extends Date{static now(){return now.value;}},setInterval:()=>1,clearInterval:()=>{}};
  vm.runInNewContext(read('public-charts.js'),context);
  const files={
    'manifest/index.json':{schema:2,images:'drive',generated_at:'2026-12-24T20:59:00Z',models:{ecmwf:{published:true}},
      runs:{[`ecmwf/${CYCLE}`]:{rev:REV,count:4},'ecmwf/2026122312':{rev:REV,count:1},'ecmwf/2026122418':{rev:REV,count:1}}},
    [`manifest/runs/ecmwf/${CYCLE}.${REV}.json`]:fragment(CYCLE,[row('isen280',24),row('isen320',24),row('isen280',252),row('gph500',24)]),
    [`manifest/runs/ecmwf/2026122312.${REV}.json`]:fragment('2026122312',[row('isen280',24,'2026122312')]),
    [`manifest/runs/ecmwf/2026122418.${REV}.json`]:fragment('2026122418',[row('isen280',24,'2026122418')])
  };
  const store=context.CDSPublicCharts.createStore({r2Base:BASE,fetchImpl:async url=>{
    const value=files[url.slice(BASE.length)];
    return {ok:!!value,status:value?200:404,json:async()=>JSON.parse(JSON.stringify(value))};
  }});
  await store.load();
  const urls=(detail,forecastHour,runUTC=run)=>[...store.resolveUrls({modelId:'ecmwf',product:isen,runUTC,forecastHour,detail})];
  const url=(product,hour)=>[`${BASE}charts/ecmwf/${CYCLE}/${image(product,hour)}`];

  assert.deepEqual(urls('280K',24),url('isen280',24),'A lead KMA also draws is ours here');
  assert.deepEqual(urls('280K',252),url('isen280',252));
  assert.deepEqual(urls('300K',24),[],'A surface that is not made');
  assert.deepEqual(urls('280K',240),[],'A lead not published yet');
  assert.deepEqual(urls('280K',24,new Date('2026-12-23T12:00:00Z')),[],'Before the first cycle');
  assert.deepEqual(urls('280K',24,new Date('2026-12-24T18:00:00Z')),[],'06/18Z has none');
  assert.deepEqual([...store.isentropicLevels(run)],['280K','320K']);
  assert.deepEqual([...store.isentropicLevels(new Date('2026-12-25T00:00:00Z'))],['280K','320K'],'A new run starts from the last list');
  assert.deepEqual([...store.readyHours({modelId:'ecmwf',product:isen,runUTC:run})],[24,252]);
  assert.equal(store.supportsProduct('gfs',isen),false);
  assert.equal(store.supportsReplacement('ecmwf',isen,run),false,'The UKMO winter notices do not apply');

  // 등온위면은 0.25°/0.1° 두 줄 표시와 다른 산출물에 섞이지 않는다.
  assert.equal(store.koreaHiresState(isen,run),'none');
  assert.equal(store.koreaHiresState({category:'hkor',id:'gph500'},run),'ready');
  assert.deepEqual([...store.resolveUrls({modelId:'ecmwf',product:{category:'hkor',id:'gph500'},runUTC:run,forecastHour:24})],[]);

  now.value+=48*3600000;
  assert.deepEqual(urls('280K',24),[],'Kept for 48 hours');

  // 메뉴와 온위면 목록
  const menu={console,Date,window:{}};
  vm.runInNewContext(read('catalog-config.js')+read('products.js')+read('aux-data.js')+read('aux-rules.js')+
    ';this.found={PRODUCTS,CATEGORY_MODEL_RESTRICTIONS,AUX_USAGE_RULES,AUX_OPTION_SETS};',menu);
  const {PRODUCTS,CATEGORY_MODEL_RESTRICTIONS,AUX_USAGE_RULES,AUX_OPTION_SETS}=menu.found;
  const product=PRODUCTS.find(item=>item.category==='isen');
  assert.deepEqual([...product.cyclesByModel.ecmwf],[0,12]);
  assert(product.patternByModel.ecmwf && CATEGORY_MODEL_RESTRICTIONS.isen.allowedModels.includes('ecmwf'));

  const aux={console,CDSPublicCharts:{ownsProduct:(model,item)=>model==='ecmwf' && item.category==='isen',isentropicLevels:()=>levels},
    AUX_USAGE_RULES,AUX_OPTION_SETS,currentModel:'ecmwf',getCurrentProduct:()=>product,getSelectedUTCDate:()=>run,
    AUX_SELECTORS:{isentropicLevel:{optionSet:'isentropicLevels',defaultValue:'350K'}},
    getCurrentCatalogKey:()=>'forecast',getCurrentCategory:()=>'isen',getSafeGlobal:name=>aux[name]};
  let levels=['280K','320K'];
  vm.runInNewContext(read('aux-panel.js'),aux);
  const enabled=()=>[...aux.getCurrentAuxConfig().items.filter(item=>item.type==='item' && !item.disabled).map(item=>item.value)];
  assert.deepEqual(enabled(),['320K','280K']);
  assert.equal(aux.getCurrentAuxConfig().defaultValue,'280K');
  levels=[];
  assert.equal(enabled().length,19,'Nothing is blocked before the list is read');
  aux.currentModel='kim_gdps';
  levels=['280K'];
  assert.equal(enabled().length,19);
  assert.equal(aux.getCurrentAuxConfig().defaultValue,'350K');
}

main().then(()=>console.log('isentropic charts ok')).catch(error=>{console.error(error);process.exitCode=1;});
