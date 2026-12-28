const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');

const source=fs.readFileSync(path.join(__dirname,'..','public-charts.js'),'utf8');
const BASE='https://charts.example.test/';
const REV_A='a'.repeat(16),REV_B='b'.repeat(16),REV_C='c'.repeat(16);

function load(now){
  const context={console,URL,URLSearchParams,location:{hostname:'ssalkim.github.io'},
    Date:class extends Date{static now(){return now.value;}},
    setInterval:()=>1,clearInterval:()=>{}};
  vm.runInNewContext(source,context);
  return context.CDSPublicCharts;
}

function fragment(model,cycle,charts,leads=[0,3,6,24,240,252]){
  return {schema:2,model,cycle,images:'drive',leads,charts};
}

function server(){
  const objects=new Map();
  const requests=[];
  let gitStatus=200;
  let gitManifest={models:{},charts:[]};
  return {
    objects,requests,
    set git(value){gitManifest=value;},
    set gitStatus(value){gitStatus=value;},
    put(key,value){objects.set(key,value);},
    index(runs,generated_at='2026-11-19T06:00:00Z',models={gfs:{published:true},ukmo:{published:true}}){
      objects.set('manifest/index.json',{schema:2,images:'drive',generated_at,models,runs});
    },
    fetch:async(url,options={})=>{
      requests.push({url,options});
      if(url.startsWith('https://raw.githubusercontent.com/')){
        return {ok:gitStatus===200,status:gitStatus,json:async()=>gitManifest};
      }
      const key=url.startsWith(BASE)?url.slice(BASE.length):null;
      const value=objects.get(key);
      if(value instanceof Error) throw value;
      if(typeof value==='number') return {ok:false,status:value,json:async()=>({})};
      if(value===undefined) return {ok:false,status:404,json:async()=>({})};
      return {ok:true,status:200,json:async()=>JSON.parse(JSON.stringify(value))};
    }
  };
}

const date=cycle=>new Date(`${cycle.slice(0,4)}-${cycle.slice(4,6)}-${cycle.slice(6,8)}T${cycle.slice(8)}:00:00Z`);
const selection=(modelId,cycle,hour,id='gph500',category='hkor')=>({modelId,product:{id,category},runUTC:date(cycle),forecastHour:hour});
const drive=id=>`https://drive.usercontent.google.com/download?id=${id}&export=view&authuser=0`;

async function main(){
  const now={value:Date.parse('2026-11-19T06:01:00Z')};
  const api=load(now);

  // 기본 주소 결정: 기본은 꺼짐, 명시한 https 주소만.
  assert.equal(api.getR2Base(),'https://cds.uzo1o1.party/','Production reads the R2 custom domain');
  const local={hostname:'localhost'};
  assert.equal(api.createStore({location:local}).getR2Base(),'','Local development keeps the bundled manifest');
  assert.equal(api.createStore({location:local,r2Base:'http://localhost:8123'}).getR2Base(),'http://localhost:8123/');
  assert.equal(api.createStore({r2Base:'http://charts.example.test/'}).getR2Base(),'','Plain HTTP is refused off localhost');
  assert.equal(api.createStore({r2Base:'https://charts.example.test/?x=1'}).getR2Base(),'');
  assert.equal(api.createStore({r2Base:'https://charts.example.test'}).getR2Base(),BASE);

  // 이미지 목록을 처음부터 못 읽으면 상태가 'failed'가 되고(버튼 회색), 다음에 읽히면 'ready'가 된다.
  const broken=server();
  broken.put('manifest/index.json',503);
  const brokenStore=api.createStore({fetchImpl:broken.fetch,r2Base:BASE});
  let statusChanges=0;
  brokenStore.startPolling(()=>{statusChanges++;});
  assert.equal(brokenStore.getStatus(),'loading','Buttons show while the list loads');
  await brokenStore.load();
  assert.equal(brokenStore.getStatus(),'failed');
  assert(statusChanges>0,'A failed first load tells the page to grey out the buttons');
  assert.equal(brokenStore.hasPublishedCharts('gfs'),false);
  broken.put(`manifest/runs/gfs/2026111900.${REV_A}.json`,fragment('gfs','2026111900',[[24,'hkor','gph500','FileA']]));
  broken.index({'gfs/2026111900':{rev:REV_A,count:1}});
  await brokenStore.load();
  assert.equal(brokenStore.getStatus(),'ready');
  assert.equal(brokenStore.hasPublishedCharts('gfs'),true);
  brokenStore.stopPolling();

  const r2=server();
  r2.put(`manifest/runs/gfs/2026111900.${REV_A}.json`,fragment('gfs','2026111900',[[24,'hkor','gph500','FileA'],[252,'hkor','gph500','FileX']]));
  r2.put(`manifest/runs/gfs/2026111906.${REV_B}.json`,fragment('gfs','2026111906',[[24,'hkor','gph500','FileB']]));
  r2.index({'gfs/2026111900':{rev:REV_A,count:2},'gfs/2026111906':{rev:REV_B,count:1}});
  const store=api.createStore({fetchImpl:r2.fetch,r2Base:BASE});

  let result=await store.load();
  assert.deepEqual({...result},{ok:true,changed:true,source:'r2'});
  assert.equal(store.getSource(),'r2');
  assert.deepEqual([...store.resolveUrls(selection('gfs','2026111900',24))],[drive('FileA')]);
  assert.deepEqual([...store.resolveUrls(selection('gfs','2026111900',252))],[drive('FileX')],
    'Producer leads, not local rules, decide which forecast hours exist');
  assert.deepEqual([...store.resolveUrls(selection('gfs','2026111900',3))],[],'A listed lead without a chart stays empty');
  const index=r2.requests.find(request=>request.url.endsWith('manifest/index.json'));
  assert.equal(index.url,BASE+'manifest/index.json','No cache-busting query on the index');
  assert.equal(index.options.cache,'no-cache','The index is revalidated, so an unchanged poll is a 304');
  assert(!r2.requests.some(request=>request.url.includes('raw.githubusercontent')),'Git is not touched while R2 works');

  // 색인이 그대로면: 작은 요청 하나, 조각 없음, 변경 알림 없음.
  r2.requests.length=0;
  result=await store.load();
  assert.equal(result.changed,false);
  assert.deepEqual(r2.requests.map(request=>request.url),[BASE+'manifest/index.json']);

  // 런 하나가 바뀌면 그 조각만 내려받는다.
  r2.put(`manifest/runs/gfs/2026111906.${REV_C}.json`,fragment('gfs','2026111906',[[24,'hkor','gph500','FileB'],[24,'asia','gph500','FileC']]));
  r2.index({'gfs/2026111900':{rev:REV_A,count:2},'gfs/2026111906':{rev:REV_C,count:2}});
  r2.requests.length=0;
  result=await store.load();
  assert.equal(result.changed,true);
  assert.deepEqual(r2.requests.map(request=>request.url),
    [BASE+'manifest/index.json',`${BASE}manifest/runs/gfs/2026111906.${REV_C}.json`]);
  assert.deepEqual([...store.resolveUrls(selection('gfs','2026111906',24,'gph500','asia'))],[drive('FileC')]);

  // 색인에서 빠진 런은 뷰어에서도 사라진다.
  r2.index({'gfs/2026111906':{rev:REV_C,count:2}});
  await store.load();
  assert.deepEqual([...store.resolveUrls(selection('gfs','2026111900',24))],[]);
  assert.deepEqual([...store.readyCycles('gfs')],['2026111906']);

  // 색인과 맞지 않는 조각은 그 런에만 영향을 주고(Git은 더 이상 공개되지 않음),
  // 다음 확인 때 다시 읽는다.
  r2.put(`manifest/runs/gfs/2026111912.${REV_A}.json`,fragment('gfs','2026111912',[[24,'hkor','gph500','FileD']]));
  r2.index({'gfs/2026111906':{rev:REV_C,count:2},'gfs/2026111912':{rev:REV_A,count:5}});
  const before=[...store.resolveUrls(selection('gfs','2026111906',24,'gph500','asia'))];
  result=await store.load();
  assert.deepEqual({...result},{ok:true,changed:false,source:'r2'},'A fragment whose count disagrees with the index is skipped');
  assert.deepEqual([...store.resolveUrls(selection('gfs','2026111906',24,'gph500','asia'))],before,'The other runs stay');
  assert.deepEqual([...store.resolveUrls(selection('gfs','2026111912',24))],[],'The bad run stays hidden');
  assert(!r2.requests.some(request=>request.url.includes('raw.githubusercontent')),'Git is never read while R2 is configured');
  r2.index({'gfs/2026111906':{rev:REV_C,count:2},'gfs/2026111912':{rev:REV_A,count:1}});
  result=await store.load();
  assert.equal(result.source,'r2');
  assert.deepEqual([...store.resolveUrls(selection('gfs','2026111912',24))],[drive('FileD')]);
  for(const failure of [503,new Error('offline'),{schema:1,runs:{}}]){
    r2.objects.set('manifest/index.json',failure);
    result=await store.load();
    assert.deepEqual({...result},{ok:false,changed:false,source:'r2'},`Index failure ${failure} keeps the snapshot`);
    assert.deepEqual([...store.resolveUrls(selection('gfs','2026111912',24))],[drive('FileD')]);
  }
  assert(!r2.requests.some(request=>request.url.includes('raw.githubusercontent')));

  // R2 주소가 없으면(로컬 개발) 함께 들어 있는 Git 매니페스트가 여전히 소스다.
  const plain=server();
  plain.git={models:{gfs:{published:true}},charts:[{model:'gfs',cycle:'2026111906',hour:24,domain:'hkor',product:'gph500',url:drive('FileB')}]};
  const gitOnlyStore=api.createStore({fetchImpl:plain.fetch,r2Base:''});
  result=await gitOnlyStore.load();
  assert.equal(result.source,'git');
  assert.deepEqual([...gitOnlyStore.resolveUrls(selection('gfs','2026111906',24))],[drive('FileB')]);

  // generated_at으로 며칠씩 틀린 기기 시계를 바로잡고, 맞는 시계는 그대로 둔다.
  const ukmo=server();
  ukmo.put(`manifest/runs/ukmo/2026111906.${REV_A}.json`,fragment('ukmo','2026111906',[[24,'hkor','gph500','FileU']],[0,3,24,69]));
  ukmo.index({'ukmo/2026111906':{rev:REV_A,count:1}},'2026111912'.replace(/(\d{4})(\d\d)(\d\d)(\d\d)/,'$1-$2-$3T$4:00:00Z'));
  const skewed={value:Date.parse('2026-11-15T00:00:00Z')};
  const skewedApi=load(skewed);
  const behind=skewedApi.createStore({fetchImpl:ukmo.fetch,r2Base:BASE});
  await behind.load();
  assert.deepEqual([...behind.resolveUrls(selection('ukmo','2026111906',24))],[drive('FileU')],
    'A device clock four days behind still shows current UKMO charts');
  assert(Math.abs(skewedApi.clockNow()-Date.parse('2026-11-19T12:00:00Z'))<1000);
  const correct={value:Date.parse('2026-11-19T12:03:00Z')};
  const correctApi=load(correct);
  await correctApi.createStore({fetchImpl:ukmo.fetch,r2Base:BASE}).load();
  assert.equal(correctApi.clockNow(),correct.value,'A clock within the index freshness window is trusted');
  const quiet={value:Date.parse('2026-11-19T12:50:00Z')};
  const quietApi=load(quiet);
  await quietApi.createStore({fetchImpl:ukmo.fetch,r2Base:BASE}).load();
  assert.equal(quietApi.clockNow(),quiet.value,'An index left untouched between runs must not pull a correct clock back');
  const ahead={value:Date.parse('2026-11-19T16:00:00Z')};
  const aheadApi=load(ahead);
  await aheadApi.createStore({fetchImpl:ukmo.fetch,r2Base:BASE}).load();
  assert(Math.abs(aheadApi.clockNow()-Date.parse('2026-11-19T12:00:00Z'))<1000,'A clock hours ahead is corrected');

  // UKMO 확인 필드는 압축된 조각 인코딩을 거쳐도 유지된다.
  const gated=server();
  gated.put(`manifest/runs/ukmo/2026111900.${REV_A}.json`,fragment('ukmo','2026111900',[
    [24,'hkor','acptot','FileK',{kma_confirmed_at:'2026-11-19T06:00:00Z',kma_reference_hour:24,other:'ignored'}],
    [48,'hkor','acptot','FileL']],[0,24,48]));
  gated.index({'ukmo/2026111900':{rev:REV_A,count:2}});
  const gatedStore=api.createStore({fetchImpl:gated.fetch,r2Base:BASE});
  await gatedStore.load();
  assert.deepEqual([...gatedStore.readyHours({modelId:'ukmo',product:{id:'acptot',category:'hkor'},runUTC:date('2026111900')})],[24],
    'Unconfirmed UKMO KMA-gated charts stay hidden');

  // R2에 복사된 이미지는 사용자 도메인에서 불러오고, Drive 파일이 대체용이다.
  const sha='0123456789abcdef';
  const own=`gfs_hkor_acptot_s024_2026111900_${sha}.webp`;
  const images=server();
  images.put(`manifest/runs/gfs/2026111900.${REV_A}.json`,fragment('gfs','2026111900',[
    [24,'hkor','acptot','FileR',{r2:own}],
    [24,'hkor','surfce','FileR',{r2:own}],
    [24,'hkor','gph500','FileS'],
    [24,'asia','gph500','FileT',{r2:`icon_asia_gph500_s024_2026111900_${sha}.webp`}],
    [24,'asia','surfce','FileV',{r2:'../../secret.webp'}]]));
  images.index({'gfs/2026111900':{rev:REV_A,count:5}});
  const imageStore=api.createStore({fetchImpl:images.fetch,r2Base:BASE});
  await imageStore.load();
  const r2Url=`${BASE}charts/gfs/2026111900/${own}`;
  assert.deepEqual([...imageStore.resolveUrls(selection('gfs','2026111900',24,'acptot','hkor'))],[r2Url]);
  assert.deepEqual([...imageStore.resolveUrls(selection('gfs','2026111900',24,'surfce','hkor'))],[r2Url],
    'An alias row loads the R2 object it reuses');
  assert.deepEqual([...imageStore.resolveUrls(selection('gfs','2026111900',24,'gph500','hkor'))],[drive('FileS')],
    'Rows without an R2 copy keep their Drive URL');
  assert.deepEqual([...imageStore.resolveUrls(selection('gfs','2026111900',24,'gph500','asia'))],[drive('FileT')],
    'An R2 name from another model is ignored');
  assert.deepEqual([...imageStore.resolveUrls(selection('gfs','2026111900',24,'surfce','asia'))],[drive('FileV')],
    'A malformed R2 name never becomes a URL');
  assert(imageStore.replacementFallbacks(r2Url).includes(drive('FileR')),'A failed R2 load falls back to Drive');
  assert.deepEqual([...imageStore.replacementFallbacks(drive('FileS'))],[],'Drive-only rows have no extra fallback');

  // R2에만 저장된 이미지("r2_" id)는 R2에서 불러오며 Drive URL로 대체하지 않는다.
  const onlyName=`gfs_hkor_gph500_s024_2026111900_${sha}.webp`;
  const only=server();
  only.put(`manifest/runs/gfs/2026111900.${REV_A}.json`,fragment('gfs','2026111900',[
    [24,'hkor','gph500',`r2_${onlyName.slice(0,-5)}`,{r2:onlyName}],
    [24,'asia','gph500','r2_missing_name']]));
  only.index({'gfs/2026111900':{rev:REV_A,count:2}});
  const onlyStore=api.createStore({fetchImpl:only.fetch,r2Base:BASE});
  await onlyStore.load();
  const onlyUrl=`${BASE}charts/gfs/2026111900/${onlyName}`;
  assert.deepEqual([...onlyStore.resolveUrls(selection('gfs','2026111900',24,'gph500','hkor'))],[onlyUrl]);
  assert.deepEqual([...onlyStore.replacementFallbacks(onlyUrl)],[],'An R2-only image has no Drive fallback');
  assert.deepEqual([...onlyStore.resolveUrls(selection('gfs','2026111900',24,'gph500','asia'))],[],
    'An R2-only id without its object name is dropped');
  only.put('manifest/index.json',503);
  assert.equal((await onlyStore.load()).ok,false);
  assert.deepEqual([...onlyStore.resolveUrls(selection('gfs','2026111900',24,'gph500','hkor'))],[onlyUrl],
    'An unreachable index keeps the R2-only images already shown');

  // 여러 장을 이어 붙인 묶음에 든 이미지: 주소는 파일 이름으로 끝나고, 실제로는 묶음의 한 구간을 읽는다.
  const place=`20261119/${'c'.repeat(16)}/1000-250`;
  const packedName=(product,domain='hkor')=>`gfs_${domain}_${product}_s024_2026111900_${sha}.webp`;
  const packs=server();
  packs.put(`manifest/runs/gfs/2026111900.${REV_A}.json`,fragment('gfs','2026111900',[
    [24,'hkor','gph500',`r2_${packedName('gph500').slice(0,-5)}`,{pack:place}],
    [24,'hkor','gph700',`r2_${packedName('gph700').slice(0,-5)}`,{r2:packedName('gph700'),pack:place}],
    [24,'hkor','wnd850',`r2_${packedName('wnd850').slice(0,-5)}`,{pack:'20261119/../1000-250'}],
    [24,'hkor','wnd925',`r2_${packedName('wnd925').slice(0,-5)}`,{r2:packedName('wnd925'),pack:'bad'}],
    [24,'hkor','ept850','r2_another_name',{pack:place}]]));
  packs.index({'gfs/2026111900':{rev:REV_A,count:5}});
  const packStore=api.createStore({fetchImpl:packs.fetch,r2Base:BASE});
  await packStore.load();
  const packUrls=id=>[...packStore.resolveUrls(selection('gfs','2026111900',24,id))];
  const packedUrl=product=>`${BASE}charts/pack/${place}/${packedName(product)}`;
  const singleUrl=product=>`${BASE}charts/gfs/2026111900/${packedName(product)}`;
  const inPack={url:`${BASE}charts/pack/20261119/${'c'.repeat(16)}.bin`,offset:1000,length:250};
  assert.deepEqual(packUrls('gph500'),[packedUrl('gph500')]);
  assert.deepEqual({...packStore.packedImage(packedUrl('gph500'))},inPack);
  assert.deepEqual({...packStore.packedImage(packedUrl('gph500')+'?_cds_refresh=1#stack3')},inPack,'Marks added to the address change nothing');
  assert.deepEqual([...packStore.replacementFallbacks(packedUrl('gph500'))],[]);
  assert.deepEqual(packUrls('gph700'),[packedUrl('gph700')],'The pack comes first while both are stored');
  assert.deepEqual([...packStore.replacementFallbacks(packedUrl('gph700'))],[singleUrl('gph700')],'A failed read uses the single image');
  assert.deepEqual([...packStore.replacementFallbacks(packedUrl('gph700')+'#stack3')],[singleUrl('gph700')+'#stack3']);
  assert.deepEqual(packUrls('wnd850'),[],'A malformed place never becomes an address');
  assert.deepEqual(packUrls('wnd925'),[singleUrl('wnd925')]);
  assert.deepEqual(packUrls('ept850'),[]);
  for(const value of [singleUrl('gph500'),`${BASE}charts/pack/${place}/notes.txt`,drive('FileA'),undefined])
    assert.equal(packStore.packedImage(value),null);

  // 세로 합성도가 없는 런은 모델비교에서 가로 합성도를 쌓아 쓰라고 표시한다. 세로가 있으면 그대로 쓴다.
  now.value=Date.parse('2026-12-22T18:00:00Z');
  const name=(product,cycle,hour)=>`gfs_hkor_${product}_s${String(hour).padStart(3,'0')}_${cycle}_${sha}.webp`;
  const chart=(product,cycle,hour)=>[hour,'hkor',product,`r2_${name(product,cycle,hour).slice(0,-5)}`,{r2:name(product,cycle,hour)}];
  const winter=server();
  winter.put(`manifest/runs/gfs/2026122200.${REV_A}.json`,fragment('gfs','2026122200',
    [chart('acptot','2026122200',24),chart('acptot1','2026122200',24),chart('acrain','2026122200',24),chart('acrain1','2026122200',24)]));
  winter.put(`manifest/runs/gfs/2026122212.${REV_B}.json`,fragment('gfs','2026122212',
    [chart('acptot','2026122212',24),chart('acrain','2026122212',24),chart('gph500','2026122212',24),
      [240,'hkor','acptot',`r2_${name('acptot','2026122212',240).slice(0,-5)}`,{pack:place}]]));
  winter.index({'gfs/2026122200':{rev:REV_A,count:4},'gfs/2026122212':{rev:REV_B,count:4}},'2026-12-22T18:00:00Z');
  const winterStore=api.createStore({fetchImpl:winter.fetch,r2Base:BASE});
  await winterStore.load();
  const compare=(cycle,id,hour=24)=>[...winterStore.resolveUrls({...selection('gfs',cycle,hour,id),variant:'compare'})];
  const image=(product,cycle)=>`${BASE}charts/gfs/${cycle}/${name(product,cycle,24)}`;
  assert.deepEqual(compare('2026122200','acptot'),[image('acptot1','2026122200')],'A saved vertical composite is still used');
  assert.deepEqual(compare('2026122200','acrain'),[image('acrain1','2026122200')]);
  assert.deepEqual(compare('2026122212','acptot'),[image('acptot','2026122212')+'#stack3']);
  assert.deepEqual(compare('2026122212','surfce'),[image('acptot','2026122212')+'#stack3']);
  assert.deepEqual(compare('2026122212','acrain'),[image('acrain','2026122212')+'#stack3']);
  assert.deepEqual(compare('2026122212','gph500'),[image('gph500','2026122212')]);
  assert.deepEqual(compare('2026122212','acptot',240),[`${BASE}charts/pack/${place}/${name('acptot','2026122212',240)}#stack3`],
    'A horizontal composite inside a pack is stacked too');
  assert.deepEqual(compare('2026122212','acptot',6),[],'Nothing to stack without the horizontal composite');
  assert.deepEqual([...winterStore.resolveUrls(selection('gfs','2026122212',24,'acptot'))],[image('acptot','2026122212')],
    'The single view keeps the horizontal composite as it is');

  // ECMWF 한반도의 0.1도 이미지(00/12Z 0~240 h와 06/18Z)는 0.25도와 따로 두고 준다.
  now.value=Date.parse('2026-12-22T20:00:00Z');
  const hiresName=(product,hour)=>`ecmwf_hkor_${product}_s${String(hour).padStart(3,'0')}_2026122212_${sha}.webp`;
  const hiresChart=(product,hour,extra)=>[hour,'hkor',product,`r2_${hiresName(product,hour).slice(0,-5)}`,{r2:hiresName(product,hour),...extra}];
  const korea=server();
  korea.put(`manifest/runs/ecmwf/2026122212.${REV_A}.json`,fragment('ecmwf','2026122212',
    [hiresChart('gph500',24),hiresChart('acptot',24),hiresChart('gph500',240),hiresChart('gph500',252)]));
  const off=(model,product,hour)=>[hour,'hkor',product,`r2_${model}_${product}_${hour}`,{r2:`${model}_hkor_${product}_s${String(hour).padStart(3,'0')}_2026122218_${sha}.webp`}];
  korea.put(`manifest/runs/ecmwf/2026122218.${REV_A}.json`,fragment('ecmwf','2026122218',[off('ecmwf','gph500',24),off('ecmwf','gph500',48)],[0,24,48]));
  korea.put(`manifest/runs/ecmwf01/2026122218.${REV_A}.json`,fragment('ecmwf01','2026122218',[off('ecmwf01','gph500',24)],[0,24,48]));
  korea.index({'ecmwf/2026122212':{rev:REV_A,count:4},'ecmwf/2026122218':{rev:REV_A,count:2},'ecmwf01/2026122218':{rev:REV_A,count:1}},
    '2026-12-22T20:00:00Z',{ecmwf:{published:true},ecmwf01:{published:true}});
  const koreaStore=api.createStore({fetchImpl:korea.fetch,r2Base:BASE});
  await koreaStore.load();
  const ecmwf=(id,hour,extra={},cycle='2026122212')=>({...selection('ecmwf',cycle,hour,id),...extra});
  const hiresUrl=(product,hour)=>`${BASE}charts/ecmwf/2026122212/${hiresName(product,hour)}`;
  assert.deepEqual([...koreaStore.resolveUrls(ecmwf('gph500',24))],[],'KMA leads have no 0.25 degree image of ours');
  assert.deepEqual([...koreaStore.readyHours(ecmwf('gph500',0))],[252]);
  assert.deepEqual([...koreaStore.resolveUrls(ecmwf('gph500',252))],[hiresUrl('gph500',252)]);
  assert.deepEqual([...koreaStore.resolveKoreaHires(ecmwf('gph500',24))],[hiresUrl('gph500',24)]);
  assert.deepEqual([...koreaStore.resolveKoreaHires(ecmwf('gph500',240))],[hiresUrl('gph500',240)]);
  assert.deepEqual([...koreaStore.resolveKoreaHires(ecmwf('gph500',252))],[hiresUrl('gph500',252)],'Past 240 h the 0.1 degree image is the only one');
  assert.deepEqual([...koreaStore.resolveKoreaHires(ecmwf('gph500',48))],[],'A chart not made yet falls back to KMA');
  assert.deepEqual([...koreaStore.resolveKoreaHires(ecmwf('acptot',24,{variant:'compare'}))],[hiresUrl('acptot',24)+'#stack3']);
  const state=(id,cycle='2026122212',category='hkor')=>koreaStore.koreaHiresState({id,category},date(cycle));
  assert.equal(state('gph500'),'ready');
  assert.equal(state('gph700'),'missing');
  assert.equal(state('gph500','2026122200'),'none','Never made before the cutover');
  assert.equal(state('gph500','2026122118'),'none');
  assert.equal(state('gph500','2026122212','asia'),'none');
  now.value=Date.parse('2026-12-23T04:00:00Z');
  const offUrl=(model,hour)=>`${BASE}charts/${model}/2026122218/${model}_hkor_gph500_s${String(hour).padStart(3,'0')}_2026122218_${sha}.webp`;
  const offCycle=hour=>ecmwf('gph500',hour,{},'2026122218');
  assert.equal(state('gph500','2026122218'),'ready');
  assert.deepEqual([...koreaStore.resolveUrls(offCycle(24))],[offUrl('ecmwf',24)],'0.25 degrees keeps its own image');
  assert.deepEqual([...koreaStore.resolveKoreaHires(offCycle(24))],[offUrl('ecmwf01',24)]);
  assert.deepEqual([...koreaStore.resolveKoreaHires(offCycle(48))],[],'Not made yet at 0.1 degrees');
  assert.deepEqual([...koreaStore.readyHours(offCycle(0))],[24,48]);
  now.value=Date.parse('2026-12-24T13:00:00Z');
  assert.equal(state('gph500'),'expired');
  assert.deepEqual([...koreaStore.resolveKoreaHires(ecmwf('gph500',24))],[]);

  // 2026122406 사이클부터 ECMWF 파일 이름의 앞부분은 격자다: ecmw1은 0.1도, ecmw2는 0.25도.
  now.value=Date.parse('2026-12-25T02:00:00Z');
  const gridName=(prefix,domain,hour,cycle)=>`${prefix}_${domain}_gph500_s${String(hour).padStart(3,'0')}_${cycle}_${sha}.webp`;
  const gridChart=(prefix,domain,hour,cycle)=>[hour,domain,'gph500',`r2_${gridName(prefix,domain,hour,cycle).slice(0,-5)}`,{r2:gridName(prefix,domain,hour,cycle)}];
  const grids=server();
  grids.put(`manifest/runs/ecmwf/2026122412.${REV_A}.json`,fragment('ecmwf','2026122412',[gridChart('ecmw1','hkor',24,'2026122412'),
    gridChart('ecmw1','hkor',252,'2026122412'),gridChart('ecmw2','asia',252,'2026122412')],[24,252]));
  grids.put(`manifest/runs/ecmwf/2026122418.${REV_A}.json`,fragment('ecmwf','2026122418',[gridChart('ecmw2','hkor',24,'2026122418')],[24]));
  grids.put(`manifest/runs/ecmwf01/2026122418.${REV_A}.json`,fragment('ecmwf01','2026122418',[gridChart('ecmw1','hkor',24,'2026122418')],[24]));
  grids.put(`manifest/runs/gfs/2026122418.${REV_A}.json`,fragment('gfs','2026122418',[gridChart('ecmw2','hkor',24,'2026122418')],[24]));
  grids.index({'ecmwf/2026122412':{rev:REV_A,count:3},'ecmwf/2026122418':{rev:REV_A,count:1},'ecmwf01/2026122418':{rev:REV_A,count:1},
    'gfs/2026122418':{rev:REV_A,count:1}},'2026-12-25T02:00:00Z',{ecmwf:{published:true},ecmwf01:{published:true},gfs:{published:true}});
  const gridStore=api.createStore({fetchImpl:grids.fetch,r2Base:BASE});
  await gridStore.load();
  const gridUrl=(folder,...parts)=>`${BASE}charts/${folder}/${parts[3]}/${gridName(...parts)}`;
  const at=(cycle,hour,domain='hkor')=>selection('ecmwf',cycle,hour,'gph500',domain);
  assert.deepEqual([...gridStore.resolveKoreaHires(at('2026122412',24))],[gridUrl('ecmwf','ecmw1','hkor',24,'2026122412')]);
  assert.deepEqual([...gridStore.resolveUrls(at('2026122412',252))],[gridUrl('ecmwf','ecmw1','hkor',252,'2026122412')]);
  assert.deepEqual([...gridStore.resolveUrls(at('2026122412',252,'asia'))],[gridUrl('ecmwf','ecmw2','asia',252,'2026122412')]);
  assert.deepEqual([...gridStore.resolveUrls(at('2026122418',24))],[gridUrl('ecmwf','ecmw2','hkor',24,'2026122418')]);
  assert.deepEqual([...gridStore.resolveKoreaHires(at('2026122418',24))],[gridUrl('ecmwf01','ecmw1','hkor',24,'2026122418')]);
  assert.deepEqual([...gridStore.resolveUrls(selection('gfs','2026122418',24,'gph500','hkor'))],[],'Another model never uses an ECMWF name');

  // 2026122812 사이클부터 UKMO 파일 이름의 앞부분은 ukum이다. 폴더는 ukmo 그대로다.
  now.value=Date.parse('2026-12-29T01:00:00Z');
  const ukum=server();
  ukum.put(`manifest/runs/ukmo/2026122806.${REV_A}.json`,fragment('ukmo','2026122806',[gridChart('ukmo','hkor',24,'2026122806')],[24]));
  ukum.put(`manifest/runs/ukmo/2026122818.${REV_A}.json`,fragment('ukmo','2026122818',[gridChart('ukum','hkor',24,'2026122818'),
    gridChart('ukum','asia',24,'2026122818')],[24]));
  ukum.put(`manifest/runs/gfs/2026122818.${REV_A}.json`,fragment('gfs','2026122818',[gridChart('ukum','hkor',24,'2026122818')],[24]));
  ukum.index({'ukmo/2026122806':{rev:REV_A,count:1},'ukmo/2026122818':{rev:REV_A,count:2},'gfs/2026122818':{rev:REV_A,count:1}},
    '2026-12-29T01:00:00Z',{ukmo:{published:true},gfs:{published:true}});
  const ukumStore=api.createStore({fetchImpl:ukum.fetch,r2Base:BASE});
  await ukumStore.load();
  const ukumAt=(model,cycle,domain='hkor')=>[...ukumStore.resolveUrls(selection(model,cycle,24,'gph500',domain))];
  assert.deepEqual(ukumAt('ukmo','2026122806'),[gridUrl('ukmo','ukmo','hkor',24,'2026122806')]);
  assert.deepEqual(ukumAt('ukmo','2026122818'),[gridUrl('ukmo','ukum','hkor',24,'2026122818')]);
  assert.deepEqual(ukumAt('ukmo','2026122818','asia'),[gridUrl('ukmo','ukum','asia',24,'2026122818')]);
  assert.deepEqual(ukumAt('gfs','2026122818'),[],'Another model never uses the UKUM name');

  // 버킷에서 이미 만료된 조각은 새 페이지에서도 그 런만 숨긴다.
  const expired=server();
  expired.put(`manifest/runs/gfs/2026111900.${REV_A}.json`,fragment('gfs','2026111900',[[24,'hkor','gph500','FileA']]));
  expired.index({'gfs/2026111900':{rev:REV_A,count:1},'gfs/2026111906':{rev:REV_B,count:3}});
  const expiredStore=api.createStore({fetchImpl:expired.fetch,r2Base:BASE});
  assert.deepEqual({...await expiredStore.load()},{ok:true,changed:true,source:'r2'});
  assert.deepEqual([...expiredStore.resolveUrls(selection('gfs','2026111900',24))],[drive('FileA')]);
  assert.deepEqual([...expiredStore.readyCycles('gfs')],['2026111900']);
  // 생산 쪽이 다시 올리면 다음 확인 때 그 런도 보인다.
  expired.put(`manifest/runs/gfs/2026111906.${REV_B}.json`,fragment('gfs','2026111906',
    [[24,'hkor','gph500','FileB'],[24,'asia','gph500','FileC'],[48,'hkor','gph500','FileE']]));
  assert.deepEqual({...await expiredStore.load()},{ok:true,changed:true,source:'r2'});
  assert.deepEqual([...expiredStore.readyCycles('gfs')],['2026111906','2026111900']);
  // 아무것도 읽을 수 없으면 로드가 실패하고 다시 시도한다.
  const empty=server();
  empty.index({'gfs/2026111900':{rev:REV_A,count:1}});
  assert.equal((await api.createStore({fetchImpl:empty.fetch,r2Base:BASE}).load()).ok,false);

  console.log('Public charts R2: index polling, revision fragments, Git fallback, producer leads, R2 images and clock calibration passed');
}

main().catch(error=>{console.error(error);process.exitCode=1;});
