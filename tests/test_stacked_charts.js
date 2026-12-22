// 가로 3패널 합성도를 모델비교용 세로 3패널로 쌓는 이미지 로더(chart-utils.js)
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');

const HORIZONTAL='https://cds.example/charts/gfs/2026122212/gfs_hkor_acptot_s024_2026122212_abc.webp';
const STACKED=HORIZONTAL+'#stack3';

function setup({corsFails=false,tainted=false,size=[1752,666]}={}){
  const loads=[],draws=[],revoked=[],shown=[];
  let blobs=0;
  class Image{
    constructor(){this.dataset={};this.classList={add(){},remove(){}};this.parentNode=null;}
    set src(value){
      this._src=value;loads.push({url:value,cors:this.crossOrigin||''});
      const local=value.startsWith('blob:');
      [this.naturalWidth,this.naturalHeight]=local?[584,1998]:size;
      queueMicrotask(()=>corsFails && this.crossOrigin ? this.onerror?.() : this.onload?.());
    }
    get src(){return this._src;}
    async decode(){}
    removeAttribute(){}
    cloneNode(){const copy=new Image();copy._src=this._src;copy.dataset={...this.dataset};return copy;}
  }
  const document={images:shown,createElement:()=>({
    getContext:()=>({drawImage:(...args)=>draws.push(args.slice(1))}),
    toBlob(done){if(tainted) throw new Error('SecurityError');done({});}
  })};
  const context={console,Image,document,setTimeout,clearTimeout,queueMicrotask,
    URL:{createObjectURL:()=>`blob:${++blobs}`,revokeObjectURL:url=>revoked.push(url)}};
  context.window=context;
  vm.createContext(context);
  vm.runInContext(fs.readFileSync(path.join(__dirname,'..','chart-utils.js'),'utf8'),context);
  return {loader:context.CDSChartUtils.createImageLoader(),loads,draws,revoked,shown};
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

  console.log("Stacked winter composites: panel order, reuse, preparing ahead, fallback and release passed");
}
main().catch(error=>{console.error(error);process.exitCode=1;});
