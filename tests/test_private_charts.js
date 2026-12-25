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
  const addresses=[];
  const context={console,Date,URL,URLSearchParams,AbortController,setTimeout,clearTimeout,setInterval:()=>1,clearInterval(){},
    location:{hostname:'cds3.uzo1o1.party',pathname:'/',search,hash:''},history:{replaceState:(state,title,url)=>addresses.push(url)},
    CDS_PUBLIC_CHARTS_R2_BASE:'',
    localStorage:{getItem:key=>values.get(key)??null,setItem:(key,value)=>values.set(key,value),removeItem:key=>values.delete(key)},
    fetch:async(url,options)=>{
      requests.push({url,options});
      return url.startsWith(BASE)?answer():{ok:true,status:200,json:async()=>PUBLIC};
    }};
  context.window=context;
  vm.createContext(context);
  for(const file of ['private-access.js','public-charts.js']) vm.runInContext(fs.readFileSync(path.join(root,file),'utf8'),context);
  return {store:context.CDSPublicCharts,access:context.CDSPrivate,requests,values,addresses};
}

const LOGIN=()=>({type:'opaqueredirect',ok:false,status:0});
const selection=(id,category,hour,cycleHour=12)=>({modelId:'weathernext',product:{id,category},
  runUTC:new Date(Date.UTC(2026,11,22,cycleHour)),forecastHour:hour});

test('a browser that did not ask for WeatherNext 3 never asks the private server',async()=>{
  const {store,requests}=load();
  await store.load();
  assert.equal(store.getPrivateState(),'off');
  assert(requests.every(({url})=>!url.startsWith(BASE)));
  assert.equal(store.isPrivateImageUrl(BASE+'weathernext/charts/2026122212/024_gph500_asia.webp'),false);
});

test('wn3=1 only makes the browser ask; it leaves the address, and nothing shows until the sign-in is confirmed',async()=>{
  const {store,values,addresses,requests}=load({search:'?wn3=1&x=2',answer:LOGIN});
  assert.deepEqual(addresses,['/?x=2']);
  assert.equal(store.getPrivateState(),'off');
  await store.load();
  assert.equal(requests.filter(item=>item.url.startsWith(BASE)).length,1);
  assert.equal(store.getPrivateState(),'off');
  assert.equal(values.get('cdsMeteogramWn3'),'1');
  const off=load({search:'?wn3=0',stored:'member'});
  assert.equal(off.values.size,0);
  assert.equal(off.store.getPrivateState(),'off');
});

test('a server that is not installed or fails stays unseen too',async()=>{
  const {store}=load({stored:'1',answer:()=>{throw new Error('offline');}});
  await store.load();
  assert.equal(store.getPrivateState(),'off');
  assert.equal(store.hasPublishedCharts('gfs'),true);
});

test('signed in, its charts join the public ones',async()=>{
  const {store,requests,values}=load({stored:'1'});
  assert.equal((await store.load()).changed,true);
  assert.equal(store.getPrivateState(),'ready');
  assert.equal(values.get('cdsMeteogramWn3'),'member');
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

test('from 2026122406 the list holds whole file names, beside the earlier short ones',async()=>{
  const name=(product,domain,hour=24,cycle='2026122212')=>`wn3_${domain}_${product}_s${String(hour).padStart(3,'0')}_${cycle}_0123456789abcdef`;
  const index={cycles:{'2026122212':{24:[name('gph500','asia'),name('acrain','hkor'),name('gph700','asia',48),name('ept850','asia',24,'2026122200'),
    name('nonsense','asia'),'wnd850_asia']}}};
  const {store}=load({stored:'1',answer:()=>({ok:true,status:200,json:async()=>index})});
  await store.load();
  const at=BASE+'weathernext/charts/2026122212/';
  assert.deepEqual([...store.resolveUrls(selection('gph500','asia',24))],[`${at}${name('gph500','asia')}.webp`]);
  assert.deepEqual([...store.resolveUrls({...selection('acrain','hkor',24),variant:'compare'})],[`${at}${name('acrain','hkor')}.webp#stack3`]);
  assert.deepEqual([...store.resolveUrls(selection('wnd850','asia',24))],[`${at}024_wnd850_asia.webp`]);
  assert.deepEqual([...store.resolveUrls(selection('gph700','asia',24))],[],'A name of another lead is ignored');
  assert.deepEqual([...store.resolveUrls(selection('ept850','asia',24))],[],'A name of another run is ignored');
});

test('the list brings the times of its runs; a list without them, or a lost sign-in, leaves none',async()=>{
  const times={'2026122212':{first:'2026-12-22T20:04:00+00:00',last:'2026-12-22T20:11:00+00:00'}};
  const timed=load({stored:'1',answer:()=>({ok:true,status:200,json:async()=>({...INDEX,times})})}).store;
  assert.deepEqual({...timed.getPrivateTimes()},{});
  await timed.load();
  assert.equal(timed.getPrivateTimes()['2026122212'].last,times['2026122212'].last);
  for(const answer of [undefined,LOGIN]){
    const {store}=load({stored:'member',answer});
    await store.load();
    assert.deepEqual({...store.getPrivateTimes()},{});
  }
});

test('a browser that was signed in before is asked to sign in again',async()=>{
  const {store}=load({stored:'member',answer:LOGIN});
  await store.load();
  assert.equal(store.getPrivateState(),'login');
  assert.equal(store.hasPublishedCharts('weathernext'),false);
  assert.equal(store.hasPublishedCharts('gfs'),true);
  assert.equal(store.getPrivateLoginUrl('https://cds3.uzo1o1.party/'),BASE+'login?back=https%3A%2F%2Fcds3.uzo1o1.party%2F');
});

test('a private server that fails does not touch the public charts',async()=>{
  const {store}=load({stored:'member',answer:()=>{throw new Error('offline');}});
  await store.load();
  assert.equal(store.getPrivateState(),'failed');
  assert.equal(store.hasPublishedCharts('gfs'),true);
});

test('every page loads the access check before it is used',()=>{
  for(const [page,user] of [['index.html','public-charts.js'],['meteogram.html','meteogram.js']]){
    const html=fs.readFileSync(path.join(root,page),'utf8');
    const own=html.indexOf('private-access.js');
    assert(own>0 && own<html.indexOf(`src="${user}`),page);
  }
  // Verification shows only the scores of past forecasts, to everyone (12-26, user).
  assert.ok(!fs.readFileSync(path.join(root,'verify.html'),'utf8').includes('private-access.js'));
  // The line on the chart page is hidden until a WeatherNext 3 chart is chosen.
  assert.match(fs.readFileSync(path.join(root,'index.html'),'utf8'),/id="weatherNextNotice"[^>]* hidden>/);
});
