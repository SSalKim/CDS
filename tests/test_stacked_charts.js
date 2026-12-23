// 이미지 로더(chart-utils.js): 가로 3패널 합성도를 모델비교용 세로 3패널로 쌓기, 묶음에서 한 장만 읽기
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');

const HORIZONTAL='https://cds.example/charts/gfs/2026122212/gfs_hkor_acptot_s024_2026122212_abc.webp';
const STACKED=HORIZONTAL+'#stack3';
// 묶음에 든 그림: 5바이트부터 4바이트("beta")가 한 장이다.
const PACK='https://cds.example/charts/pack/20261223/0123456789abcdef';
const PACK_BYTES='alphabetagamma';
const PACKED=`${PACK}/5-4/gfs_hkor_acptot_s024_2026122212_abc.webp`;

function setup({corsFails=false,tainted=false,size=[1752,666],files=null,answer=null}={}){
  const loads=[],draws=[],revoked=[],shown=[],reads=[],blobs=[];
  class Image{
    constructor(){this.dataset={};this.classList={add(){},remove(){}};this.parentNode=null;this.handlers={};}
    addEventListener(name,run){(this.handlers[name]??=[]).push(run);}
    fire(name){for(const run of this.handlers[name]||[]) run({type:name});}
    set src(value){
      this._src=value;loads.push({url:value,cors:this.crossOrigin||''});
      const stacked=value.startsWith('filesystem:') || blobs[value.slice(5)-1]?.type==='image/png';
      [this.naturalWidth,this.naturalHeight]=stacked?[584,1998]:size;
      queueMicrotask(()=>corsFails && this.crossOrigin ? this.onerror?.() : this.onload?.());
    }
    get src(){return this._src;}
    async decode(){}
    removeAttribute(){}
    cloneNode(){const copy=new Image();copy._src=this._src;copy.dataset={...this.dataset};return copy;}
  }
  const document={images:shown,createElement:()=>({
    getContext:()=>({drawImage:(...args)=>draws.push(args.slice(1))}),
    toBlob(done,type){if(tainted) throw new Error('SecurityError');done({type,size:9});}
  })};
  const fetch=async(url,options={})=>{
    if(url.startsWith('blob:')) return {ok:true,status:200,blob:async()=>blobs[url.slice(5)-1]};
    reads.push({url,range:options.headers?.Range,cache:options.cache});
    const [,from,to]=/^bytes=(\d+)-(\d+)$/.exec(options.headers?.Range);
    const [status,text]=answer || [206,PACK_BYTES.slice(Number(from),Number(to)+1)];
    return {ok:status<300,status,blob:async()=>new Blob([text])};
  };
  const CDSPublicCharts={packedImage:url=>{
    const place=/^(.+\/pack\/\d+\/[a-f0-9]+)\/(\d+)-(\d+)\//.exec(url);
    return place && {url:place[1]+'.bin',offset:Number(place[2]),length:Number(place[3])};
  }};
  const context={console,Image,document,setTimeout,clearTimeout,queueMicrotask,fetch,CDSPublicCharts,
    URL:{createObjectURL:blob=>`blob:${blobs.push(blob)}`,revokeObjectURL:url=>revoked.push(url)}};
  context.window=context;
  // 이름 있는 임시 파일을 쓰는 크로미움 계열 파일 시스템 흉내
  if(files) context.webkitRequestFileSystem=(type,size,done)=>done({root:{
    createReader:()=>{let rest=Object.values(files);return {readEntries(next){const batch=rest;rest=[];next(batch);}};},
    getFile(name,options,found){
      files[name]={getMetadata:next=>next({modificationTime:new Date()}),remove(){delete files[name];}};
      found({toURL:()=>`filesystem:https://site/temporary/${name}`,createWriter(ready){
        const writer={length:0,write(blob){files[name].blob=blob;writer.length=blob.size;queueMicrotask(()=>writer.onwriteend());}};ready(writer);}});
    }}});
  vm.createContext(context);
  vm.runInContext(fs.readFileSync(path.join(__dirname,'..','chart-utils.js'),'utf8'),context);
  return {loader:context.CDSChartUtils.createImageLoader(),loads,draws,revoked,shown,reads,blobs};
}

async function main(){
  let page=setup();
  assert.equal((await page.loader.getDecodedImage(STACKED)).ok,true);
  assert.equal(page.draws.length,0,'Preloading only downloads; panels are stacked when shown');
  let img=await page.loader.createDecodedDisplayImage(STACKED);
  assert.deepEqual(page.draws,[
    [0,0,584,666,0,0,584,666],[584,0,584,666,0,666,584,666],[1168,0,584,666,0,1332,584,666]],
    'Panels move at their own pixels, left to right becoming top to bottom');
  assert.equal(img.dataset.chartUrl,STACKED);
  assert.deepEqual(page.loads.filter(load=>!load.url.startsWith('blob:')),[{url:HORIZONTAL,cors:'anonymous'}]);
  img.parentNode={};
  const copy=await page.loader.createDecodedDisplayImage(STACKED);
  assert.notEqual(copy,img);
  assert.equal(copy.src,img.src,'A second pane reuses the stacked image');
  assert.equal(copy.dataset.chartUrl,STACKED);
  assert.equal(page.draws.length,3);

  // 일반 이미지는 예전 그대로 받는다.
  await page.loader.createDecodedDisplayImage(HORIZONTAL);
  assert.deepEqual(page.loads.at(-1),{url:HORIZONTAL,cors:''});

  // 쌓을 수 없으면 빈칸 대신 가로 그림을 보여 준다.
  for(const options of [{corsFails:true,tainted:true},{tainted:true}]){
    page=setup(options);
    img=await page.loader.createDecodedDisplayImage(STACKED);
    assert.equal(img.src,HORIZONTAL);
  }
  page=setup({size:[584,666]});
  img=await page.loader.createDecodedDisplayImage(STACKED);
  assert.equal(img.src,HORIZONTAL,'A one-panel chart is left alone');

  // 오래된 것은 풀어 주되, 화면에 붙어 있는 것은 남긴다.
  page=setup();
  const first=await page.loader.createDecodedDisplayImage(`${HORIZONTAL}?0#stack3`);
  page.shown.push({src:first.src});
  for(let i=1;i<=80;i++) await page.loader.createDecodedDisplayImage(`${HORIZONTAL}?${i}#stack3`);
  assert(page.revoked.length>0);
  assert(!page.revoked.includes(first.src),'An image on screen keeps its address');
  assert(!page.revoked.includes('blob:81'),'The newest images stay');

  // 앞뒤 시간을 미리 쌓아 두면 표출할 때 다시 쌓지 않고, 새 요청은 앞 요청을 멈춘다.
  page=setup();
  await page.loader.prepareStackedImages([STACKED,HORIZONTAL]);
  assert.equal(page.draws.length,3,'Only marked addresses are stacked ahead');
  await page.loader.createDecodedDisplayImage(STACKED);
  assert.equal(page.draws.length,3);
  const old=page.loader.prepareStackedImages([1,2,3,4].map(i=>`${HORIZONTAL}?${i}#stack3`));
  await page.loader.prepareStackedImages([]);
  await old;
  assert(page.draws.length<=6,'A newer request stops the older one');

  // 저장할 때는 예전 세로 파일의 이름이 나와야 한다. 누르는 순간에만 이름 있는 임시 파일 주소로 바꾼다.
  const hour=60*60*1000;
  const files={};
  for(const [name,age] of [['old.webp',30],['recent.webp',2]]) files[name]={
    getMetadata:next=>next({modificationTime:new Date(Date.now()-age*hour)}),remove(){delete files[name];}};
  page=setup({files});
  img=await page.loader.createDecodedDisplayImage(STACKED);
  const shownAddress=img.src;
  img.fire('contextmenu');
  assert.equal(img.src,shownAddress,'Nothing changes until the named copy is ready');
  await new Promise(resolve=>setTimeout(resolve,20));
  assert.deepEqual(Object.keys(files).sort(),['gfs_hkor_acptot1_s024_2026122212_abc.webp','recent.webp'],'Copies of earlier days are removed');
  img.fire('contextmenu');
  assert.equal(img.src,'filesystem:https://site/temporary/gfs_hkor_acptot1_s024_2026122212_abc.webp');
  assert.equal(img.dataset.stackedSrc,shownAddress,'Capture still reads the stacked image');
  assert.equal((await page.loader.createDecodedDisplayImage(STACKED)).src,shownAddress,'Showing it again starts from the stacked image');
  assert.equal(img.dataset.stackedSrc,undefined);

  // 임시 파일을 지원하지 않는 브라우저에서는 그대로 둔다.
  page=setup();
  img=await page.loader.createDecodedDisplayImage(STACKED);
  assert.deepEqual(img.handlers,{});

  // 묶음에 든 그림은 그 구간만 받아 blob 주소로 보여 준다. 돋보기와 캡처가 알아보도록 원래 주소를 적어 둔다.
  page=setup();
  img=await page.loader.createDecodedDisplayImage(PACKED);
  assert.deepEqual(page.reads,[{url:PACK+'.bin',range:'bytes=5-8',cache:'default'}]);
  assert.equal(img.src,'blob:1');
  assert.equal(img.dataset.chartUrl,PACKED);
  assert.equal(page.blobs[0].type,'image/webp');
  assert.equal(await page.blobs[0].text(),'beta');
  img=await page.loader.createDecodedDisplayImage(PACKED+'#stack3');
  assert.equal(page.draws.length,3);
  assert.equal(img.dataset.chartUrl,PACKED+'#stack3');
  assert.equal(page.reads.length,1,'Stacking uses the image already read');

  // 같은 묶음을 함께 읽을 때는 첫 장만 브라우저 캐시를 거친다. 캐시는 같은 파일을 한 번에 하나씩만 읽는다.
  page=setup();
  await Promise.all(['a','b','c'].map(name=>page.loader.getDecodedImage(PACKED.replace('_abc',`_${name}`))));
  await page.loader.getDecodedImage(PACKED);
  assert.deepEqual(page.reads.map(read=>read.cache),['default','no-store','no-store','default']);

  // 프록시가 구간 요청을 무시하고 전체를 줘도 그 장만 잘라 쓴다. 길이가 다르거나 실패하면 다음 주소로 넘어가게 null을 준다.
  page=setup({answer:[200,PACK_BYTES]});
  await page.loader.createDecodedDisplayImage(PACKED);
  assert.equal(await page.blobs[0].text(),'beta');
  for(const answer of [[206,'bet'],[404,'none']]){
    page=setup({answer});
    assert.equal(await page.loader.createDecodedDisplayImage(PACKED),null);
    assert.equal(page.reads.length,1);
    await page.loader.createDecodedDisplayImage(PACKED);
    assert.equal(page.reads.length,2,'A failed read is tried again the next time');
  }

  // 캐시에서 빠진 그림의 blob 주소는 풀어 준다. 화면에 붙은 것과 방금 다시 찾은 것은 남긴다.
  const nth=i=>PACKED.replace('_s024_',`_s${String(i).padStart(3,'0')}_`);
  page=setup();
  const onScreen=await page.loader.createDecodedDisplayImage(nth(0));
  page.shown.push({src:'filesystem:https://site/temporary/name.webp',dataset:{stackedSrc:onScreen.src}});
  const recent=(await page.loader.getDecodedImage(nth(1))).img.src;
  for(let i=2;i<500;i++) await page.loader.getDecodedImage(nth(i));
  assert.deepEqual(page.revoked,[]);
  await page.loader.getDecodedImage(nth(1));
  await page.loader.getDecodedImage(nth(500));
  assert.equal(page.revoked.length,250);
  assert(!page.revoked.includes(onScreen.src),'An image on screen keeps its address');
  assert(!page.revoked.includes(recent),'An image asked for again stays');
  page.shown.length=0;
  for(let i=501;i<=751;i++) await page.loader.getDecodedImage(nth(i));
  assert(page.revoked.includes(onScreen.src),'It is released once it has left the screen');

  // 저장할 때는 받은 파일이 원래 이름 그대로 나온다.
  const saved={};
  page=setup({files:saved});
  img=await page.loader.createDecodedDisplayImage(PACKED);
  img.fire('contextmenu');
  await new Promise(resolve=>setTimeout(resolve,20));
  img.fire('contextmenu');
  assert.equal(img.src,'filesystem:https://site/temporary/gfs_hkor_acptot_s024_2026122212_abc.webp');
  assert.equal(await saved['gfs_hkor_acptot_s024_2026122212_abc.webp'].blob.text(),'beta');
  assert.equal((await page.loader.createDecodedDisplayImage(PACKED)).src,'blob:1','Showing it again starts from the image read');

  console.log("Image loader: stacking (panel order, reuse, preparing ahead, fallback, release, saved name) and packed images passed");
}
main().catch(error=>{console.error(error);process.exitCode=1;});
