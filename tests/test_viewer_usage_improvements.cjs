const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const root=path.resolve(__dirname,'..');
const output=path.join(root,'outputs/viewer-usage-20261118');fs.mkdirSync(output,{recursive:true});
const types={'.html':'text/html','.js':'text/javascript','.css':'text/css','.json':'application/json','.png':'image/png'};
(async()=>{
const browser=await chromium.launch({headless:true,channel:'msedge'});
try{
const page=await browser.newPage({viewport:{width:1440,height:960}}),errors=[];
page.on('pageerror',error=>errors.push(error.message));
await page.route('**/*',async route=>{
const url=new URL(route.request().url());
if(url.hostname==='127.0.0.1'){
const file=path.resolve(root,url.pathname==='/'?'index.html':decodeURIComponent(url.pathname.slice(1)));
if(file.startsWith(root+path.sep)&&fs.existsSync(file)&&fs.statSync(file).isFile())return route.fulfill({body:fs.readFileSync(file),contentType:types[path.extname(file)]||'application/octet-stream'});
return route.fulfill({status:404,body:'not found'});
}
if(['data.kma.go.kr','dmdw.kma.go.kr'].includes(url.hostname))return route.fulfill({body:fs.readFileSync(path.join(root,'outputs/ukmo-extrema-20261118/after-gph500-hkor.png')),contentType:'image/png'});
return route.abort();
});
await page.goto('http://127.0.0.1:8992/',{waitUntil:'domcontentloaded'});
await page.waitForFunction(()=>typeof showViewerNotice==='function'&&typeof CDSChartCapture==='object');
const fitBorders=await page.locator('.viewer-fit-control').evaluate(control=>[control,...control.querySelectorAll('.compare-fit-toggle,.viewer-fit-direction')].map(el=>getComputedStyle(el).borderLeftWidth));
assert.deepEqual(fitBorders,['1px','0px','0px'],'Fit toggle and arrow share one outer button border');
await page.evaluate(()=>{if(selectionConfirmation)selectionConfirmation(false);showViewerNotice('모델 비교는 최대 10개까지 선택할 수 있습니다.');});
await page.locator('dialog[open]').waitFor();assert.match(await page.locator('dialog p').textContent(),/최대 10개/);
assert.equal(await page.locator('dialog button').count(),1);
assert.equal(await page.locator('.sidebar').evaluate(el=>getComputedStyle(el).filter),'none');
await page.screenshot({path:path.join(output,'comparison-limit-desktop.png')});
await page.getByRole('button',{name:'확인',exact:true}).click();
await page.evaluate(()=>{invalidateSelectionAsyncWork();void confirmSelectionChange('선택된 시각의 해당 모델 예측자료가 아직 존재하지 않습니다.\n가장 최근 자료시각으로 이동할까요?');});
await page.locator('dialog[open]').waitFor();await page.setViewportSize({width:390,height:844});
assert(await page.locator('dialog').evaluate(el=>el.getBoundingClientRect().right<=innerWidth));
await page.screenshot({path:path.join(output,'missing-confirmation-mobile.png')});
await page.getByRole('button',{name:'취소',exact:true}).click();
await page.setViewportSize({width:1440,height:960});
// 원래 크기의 여러 소스 패널. 페이지의 맞춤 레이아웃은 일부러 더 작게 했다.
await page.evaluate(async()=>{
invalidateSelectionAsyncWork();chartImages.innerHTML='';chartImages.className='chart-images compare-images fit-screen';chartImages.style.setProperty('--compare-columns','2');
for(const [width,height,color]of [[600,2000,'#ef4444'],[640,730,'#10b981'],[910,660,'#3b82f6']]){
const c=document.createElement('canvas');c.width=width;c.height=height;const ctx=c.getContext('2d');ctx.fillStyle=color;ctx.fillRect(0,0,width,height);
const item=document.createElement('div');item.className='compare-image-item';const img=new Image();img.src=c.toDataURL();await img.decode();item.append(img);chartImages.append(item);
}
modelStatus.classList.add('hidden');renderTimelineTopControls();
});
await page.getByRole('button',{name:'일기도 캡처',exact:true}).click();
await page.locator('.capture-preview img').waitFor();
const dimensions=await page.locator('.capture-preview img').evaluate(img=>[img.naturalWidth,img.naturalHeight]);
assert.deepEqual(dimensions,[1553,2663]);
const pixels=await page.locator('.capture-preview img').evaluate(img=>{const c=document.createElement('canvas');c.width=img.naturalWidth;c.height=img.naturalHeight;const x=c.getContext('2d');x.drawImage(img,0,0);return [[200,20],[920,650],[20,2010]].map(([a,b])=>[...x.getImageData(a,b,1,1).data]);});
assert.deepEqual(pixels,[[239,68,68,255],[16,185,129,255],[59,130,246,255]]);
await page.screenshot({path:path.join(output,'capture-desktop.png')});
const download=page.waitForEvent('download');await page.getByRole('button',{name:'PNG 다운로드',exact:true}).click();await (await download).saveAs(path.join(output,'capture-original.png'));
await page.evaluate(()=>{navigator.clipboard.write=async items=>{window.copiedType=items[0].types[0];};});
await page.getByRole('button',{name:'이미지 복사',exact:true}).click();await page.waitForFunction(()=>window.copiedType==='image/png');
await page.setViewportSize({width:390,height:844});await page.screenshot({path:path.join(output,'capture-mobile.png')});
await page.getByRole('button',{name:'닫기',exact:true}).click();
assert.equal(await page.locator('dialog[open]').count(),0);assert(!await page.locator('.viewer-wrap').evaluate(el=>el.classList.contains('selection-blurred')));
// 높이 맞춤: 한 줄이 가로로 넘칠 수 있다. 폭 맞춤: 세로로 긴 차트는 세로로 스크롤된다.
await page.setViewportSize({width:1440,height:960});
await page.evaluate(()=>{modelCompareMode=true;compareModels=['kim_gdps','ecmwf','gfs','cmc','icon'];currentProduct='acptot';productCategory.value='hkor';compareFitToScreen=true;renderTimelineTopControls();});
assert.equal(await page.evaluate(()=>getActiveCompareLayout().cols),5);
await page.getByRole('button',{name:'맞춤 방향',exact:true}).click();
// 이 합성 픽셀 테스트에서는 원격 재렌더링을 막고 현재 패널을 유지한다.
await page.evaluate(()=>{renderCompareImages=()=>{};});
await page.getByRole('radio',{name:'상하',exact:true}).check();
await page.waitForFunction(()=>document.getElementById('chartImages').classList.contains('fit-height'));
let bounds=await page.evaluate(()=>{const viewer=document.querySelector('.viewer-wrap'),img=chartImages.querySelector('img').getBoundingClientRect();return {imageHeight:img.height,viewHeight:viewer.clientHeight,overflowY:viewer.scrollHeight>viewer.clientHeight+2};});
assert(bounds.imageHeight<=bounds.viewHeight&&bounds.imageHeight>bounds.viewHeight-60);assert.equal(bounds.overflowY,false);
await page.screenshot({path:path.join(output,'height-fit-desktop.png')});
await page.getByRole('radio',{name:'좌우',exact:true}).check();await page.waitForFunction(()=>!chartImages.classList.contains('fit-height'));
await page.getByRole('button',{name:'맞춤 방향',exact:true}).click();
await page.setViewportSize({width:390,height:844});await page.getByRole('button',{name:'맞춤 방향',exact:true}).click();
await page.getByRole('radio',{name:'상하',exact:true}).check();await page.waitForFunction(()=>chartImages.classList.contains('fit-height'));
assert(await page.evaluate(()=>document.querySelector('.viewer-wrap').scrollWidth>document.querySelector('.viewer-wrap').clientWidth));
await page.screenshot({path:path.join(output,'height-fit-mobile.png')});

assert.deepEqual(errors,[]);console.log('Desktop/mobile popups, natural-pixel capture/download/copy passed');
}finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
