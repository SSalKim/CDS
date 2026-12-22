const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {test}=require('node:test');
const vm=require('node:vm');

const root=path.join(__dirname,'..');
const BASE='https://wn.uzo1o1.party/';
const PUBLIC={models:{gfs:{published:true}},charts:[{model:'gfs',cycle:'2026122212',hour:24,domain:'asia',product:'gph500',
  url:'https://lh3.googleusercontent.com/d/abc'}]};
const INDEX={cycles:{'2026122212':{24:['gph500_asia','acrain_hkor'],27:['gph500_asia'],6:['nonsense_asia']},'2026122206':{24:['gph500_asia']}}};

// 공개 목록과 로그인해야 열리는 목록을 함께 읽는 저장소. answer는 비공개 쪽 응답이다.
function load({search='',stored=null,answer=()=>({ok:true,status:200,json:async()=>INDEX})}={}){
  const values=new Map(stored?[['cdsMeteogramWn3',stored]]:[]);
  const requests=[];
  const context={console,Date,URL,URLSearchParams,setInterval:()=>1,clearInterval(){},
    location:{hostname:'cds3.uzo1o1.party',search},CDS_PUBLIC_CHARTS_R2_BASE:'',
    localStorage:{getItem:key=>values.get(key)??null,setItem:(key,value)=>values.set(key,value),removeItem:key=>values.delete(key)},
    fetch:async(url,options)=>{
      requests.push({url,options});
      return url.startsWith(BASE)?answer():{ok:true,status:200,json:async()=>PUBLIC};
    }};
  context.window=context;
  vm.createContext(context);
  vm.runInContext(fs.readFileSync(path.join(root,'public-charts.js'),'utf8'),context);
  return {store:context.CDSPublicCharts,requests,values};
}

const selection=(id,category,hour,cycleHour=12)=>({modelId:'weathernext',product:{id,category},
  runUTC:new Date(Date.UTC(2026,11,22,cycleHour)),forecastHour:hour});

test('a browser that did not ask for WeatherNext 3 never asks the private server',async()=>{
  const {store,requests}=load();
  await store.load();
  assert.equal(store.getPrivateState(),'off');
  assert(requests.every(({url})=>!url.startsWith(BASE)));
  assert.equal(store.isPrivateImageUrl(BASE+'weathernext/charts/2026122212/024_gph500_asia.webp'),false);
});

test('wn3=1 is remembered, wn3=0 forgets it',()=>{
  const on=load({search:'?wn3=1'});
  assert.equal(on.values.get('cdsMeteogramWn3'),'1');
  assert.equal(on.store.getPrivateState(),'loading');
  const off=load({search:'?wn3=0',stored:'1'});
  assert.equal(off.values.size,0);
  assert.equal(off.store.getPrivateState(),'off');
});

test('signed in, its charts join the public ones',async()=>{
  const {store,requests}=load({stored:'1'});
  assert.equal((await store.load()).changed,true);
  assert.equal(store.getPrivateState(),'ready');
  const url=BASE+'weathernext/charts/2026122212/024_gph500_asia.webp';
  assert.deepEqual([...store.resolveUrls(selection('gph500','asia',24))],[url]);
  assert(store.isPrivateImageUrl(url));
  // The vertical layout for comparison is the same picture, stacked in the browser.
  assert.deepEqual([...store.resolveUrls({...selection('acrain','hkor',24),variant:'compare'})],
    [BASE+'weathernext/charts/2026122212/024_acrain_hkor.webp#stack3']);
  // Steps, runs and names that are never drawn are not taken from the list.
  assert.deepEqual([...store.resolveUrls(selection('gph500','asia',27))],[]);
  assert.deepEqual([...store.resolveUrls(selection('gph500','asia',24,6))],[]);
  assert.equal(store.hasPublishedCharts('gfs'),true);
  const ask=requests.find(item=>item.url.startsWith(BASE));
  assert.equal(ask.options.credentials,'include');
  // The other models' requests carry no sign-in, and the private list is not asked for again within two minutes.
  assert(requests.filter(item=>!item.url.startsWith(BASE)).every(item=>item.options.credentials!=='include'));
  await store.load();
  assert.equal(requests.filter(item=>item.url.startsWith(BASE)).length,1);
});

test('not signed in, the public charts stay and the sign-in address is offered',async()=>{
  const {store}=load({stored:'1',answer:()=>({type:'opaqueredirect',ok:false,status:0})});
  await store.load();
  assert.equal(store.getPrivateState(),'login');
  assert.equal(store.hasPublishedCharts('weathernext'),false);
  assert.equal(store.hasPublishedCharts('gfs'),true);
  assert.equal(store.getPrivateLoginUrl('https://cds3.uzo1o1.party/'),BASE+'login?back=https%3A%2F%2Fcds3.uzo1o1.party%2F');
});

test('a private server that fails does not touch the public charts',async()=>{
  const {store}=load({stored:'1',answer:()=>{throw new Error('offline');}});
  await store.load();
  assert.equal(store.getPrivateState(),'failed');
  assert.equal(store.hasPublishedCharts('gfs'),true);
});
