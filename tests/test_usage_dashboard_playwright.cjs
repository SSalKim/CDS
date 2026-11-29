// Usage dashboard: lead popup works with mouse (hover bridge, scrolling, pin) and touch (tap to pin/close),
// one model name per model id, and aux-panel selections are visible.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {pathToFileURL}=require('node:url');
const {DatabaseSync}=require('node:sqlite');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const root=path.resolve(__dirname,'..');
const output=process.env.CDS_TEST_OUTPUT||path.join(os.tmpdir(),'cds-usage-dashboard');fs.mkdirSync(output,{recursive:true});
const types={'.html':'text/html','.js':'text/javascript','.css':'text/css'};

(async()=>{
const {default:worker}=await import(pathToFileURL(path.join(root,'analytics_service/src/worker.js')));
const {insert,cleanEvent}=await import(pathToFileURL(path.join(root,'analytics_service/src/data.js')));
const sqlite=new DatabaseSync(':memory:');
for(const file of fs.readdirSync(path.join(root,'analytics_service/migrations')).filter(file=>file.endsWith('.sql')).sort())sqlite.exec(fs.readFileSync(path.join(root,'analytics_service/migrations',file),'utf8'));
const db={prepare(sql){let args=[];return {bind(...values){assert(values.length<=100,'D1 parameter limit');args=values;return this;},async all(){return {results:sqlite.prepare(sql).all(...args)};},async run(){return sqlite.prepare(sql).run(...args);}};},async batch(items){return Promise.all(items.map(item=>item.all()));}};
const now=Date.now(),run='2026-11-18T00:00:00Z';
let order=0;
const add=(visitor,series,extra)=>insert(db,{...cleanEvent({event_id:crypto.randomUUID(),occurred_at:now-60000+order++,outcome:'view',menu:'forecast',region:'asia',
  model_id:'kim_gdps',model_label:'GDAPS_KIM',product_id:'gph500',product_label:'500 고도',run_utc:run,valid_utc:run,forecast_hour:0,...extra},now),
  visitor_key:visitor.repeat(64),session_key:'s',series_key:series}).run();
// 40 leads in one grouped row: the popup must scroll.
for(let index=0;index<40;index++){const hour=index*6;await add('a','long',{forecast_hour:hour,valid_utc:new Date(Date.parse(run)+hour*3600000).toISOString()});}
await add('b','compare',{model_label:'KIM_GDAPS',view_context:'compare'});
await add('c','analysis',{menu:'analysis',region:'asia',model_id:'kim_anal',model_label:'KIM_ANAL',product_id:'surf',product_label:'지상'});
await add('b','skewt',{region:'skew',product_id:'skewt',product_label:'예상단열선도',detail_token:'47108',detail_label:'지점 108 서울'});
await add('a','skewt-old',{region:'skew',product_id:'skewt',product_label:'예상단열선도',detail_token:'47159'});
// Same browser, model, run and product; only the station differs -> one history row with an aux list.
await add('b','skewt-busan',{region:'skew',product_id:'skewt',product_label:'예상단열선도',detail_token:'47159',detail_label:'지점 159 부산'});
await add('b','skewt',{region:'skew',product_id:'skewt',product_label:'예상단열선도',detail_token:'47108',detail_label:'지점 108 서울'});
const env={DB:db,LOCAL_PREVIEW:'true',ASSETS:{async fetch(request){const name=new URL(request.url).pathname;const file=path.join(root,'analytics_service/web',name==='/'?'index.html':name.slice(1));
  return new Response(fs.readFileSync(file),{headers:{'Content-Type':types[path.extname(file)]}});}}};
const browser=await chromium.launch({headless:true,channel:process.env.PLAYWRIGHT_CHANNEL||'msedge'});
const errors=[];
async function open(options){
  const context=await browser.newContext(options);const page=await context.newPage();page.on('pageerror',error=>errors.push(error.message));
  await page.route('**/*',async route=>{
    if(new URL(route.request().url()).hostname!=='127.0.0.1')return route.abort();
    const request=route.request();
    const response=await worker.fetch(new Request(request.url(),{method:request.method(),headers:request.headers(),...(request.method()==='GET'?{}:{body:request.postData()})}),env);
    return route.fulfill({status:response.status,headers:Object.fromEntries(response.headers),body:Buffer.from(await response.arrayBuffer())});
  });
  await page.goto('http://127.0.0.1:8791/admin/',{waitUntil:'networkidle'});
  return page;
}
const popup=page=>page.locator('.lead-tooltip');
try{
  const page=await open({viewport:{width:1440,height:900}});
  await page.locator('#topRows tr').first().waitFor();
  const text=await page.locator('main').textContent();
  assert(!text.includes('GDAPS_KIM'),'Old catalog name must not appear');
  assert.deepEqual(await page.locator('#topRows tr').evaluateAll(rows=>rows.map(row=>[...row.cells].slice(1,5).map(c=>c.textContent))),
    [['예보장','KIM_GDAPS','예상단열선도','예상단열선도'],['예보장','KIM_GDAPS','기본예상도','500 고도'],['분석장','KIM_ANAL','분석일기도','지상']]);
  assert.deepEqual(await page.locator('select[name=model_id] option').allTextContents(),['전체 모델','KIM_GDAPS','KIM_ANAL']);
  // All five main menus, in viewer order, even with no views.
  assert.deepEqual(await page.locator('.menu-tile span').allTextContents(),['편집일기도','분석장','예보장','위험기상','앙상블']);
  assert.deepEqual(await page.locator('.menu-tile strong').allTextContents(),['0','1','5','0','0']);
  assert.deepEqual(await page.locator('select[name=category] optgroup').evaluateAll(groups=>groups.map(group=>group.label)),['편집일기도','분석장','예보장','위험기상','앙상블']);
  assert.equal(await page.locator('select[name=category] option[value="forecast:city"]').textContent(),'연직시계열');
  // Category filter narrows to that menu's dropdown entry; menu tile toggles the menu filter.
  await page.locator('select[name=category]').selectOption('forecast:skew');await page.waitForFunction(()=>document.querySelectorAll('#topRows tr').length===1);
  assert.equal(await page.locator('select[name=menu]').inputValue(),'forecast');
  assert.deepEqual(await page.locator('select[name=category] optgroup').evaluateAll(groups=>groups.map(group=>group.label)),['예보장']);
  assert.match(await page.locator('#export').getAttribute('href'),/menu=forecast&region=skew/);
  await page.locator('select[name=category]').selectOption('');await page.locator('select[name=menu]').selectOption('');
  await page.waitForFunction(()=>document.querySelectorAll('#topRows tr').length===3);
  await page.locator('.menu-tile',{hasText:'분석장'}).click();await page.waitForFunction(()=>document.querySelectorAll('#topRows tr').length===1);
  assert.equal(await page.locator('.menu-tile.selected span').textContent(),'분석장');
  await page.locator('.menu-tile',{hasText:'분석장'}).click();await page.waitForFunction(()=>document.querySelectorAll('#topRows tr').length===3);
  assert.match(await page.locator('#viewsNote').textContent(),/비교 화면 1회/);
  assert.deepEqual(await page.locator('#detailRows tr').evaluateAll(rows=>rows.map(row=>[...row.cells].slice(1,5).map(c=>c.textContent))),
    [['예보장','예상단열선도','예상단열선도','지점 159 부산'],['예보장','예상단열선도','예상단열선도','지점 108 서울']]);
  await page.screenshot({path:path.join(output,'overview-desktop.png'),fullPage:true});

  await page.getByRole('button',{name:'전체 조회 이력',exact:true}).click();
  const button=page.locator('.lead-count');await button.waitFor();
  assert.equal(await button.textContent(),'[40]');
  assert.match(await page.locator('#historyRows').textContent(),/지점 108 서울/);
  assert.equal(await page.locator('#historyRows tr').count(),5,'Station-only differences share one row');
  assert.match(await page.locator('#historyRows').textContent(),/예보장 › 예상단열선도 · 단일 · 지점 108 서울/);
  assert.match(await page.locator('#historyRows').textContent(),/분석장 › 분석일기도 · 단일/);
  const aux=page.locator('.detail-count');assert.equal(await aux.count(),1);assert.equal(await aux.textContent(),'[2]');
  assert.equal(await page.locator('#historyRows tr').filter({has:aux}).locator('.lead-count').count(),0,'Same lead: no lead list');
  await aux.hover();await popup(page).waitFor();
  assert.deepEqual(await page.locator('.lead-tooltip .lead-list b').allTextContents(),['지점 108 서울','지점 159 부산']);
  assert.deepEqual(await page.locator('.lead-tooltip .lead-list span').allTextContents(),['2회']);
  assert.match(await page.locator('.lead-tooltip .lead-head').textContent(),/보조 선택 2개/);
  await page.screenshot({path:path.join(output,'aux-popup.png')});
  await aux.click();await page.mouse.move(5,5);await page.waitForTimeout(450);assert.equal(await popup(page).count(),1,'Pinned aux list stays');
  await page.keyboard.press('Escape');assert.equal(await popup(page).count(),0);
  // Hover opens it; moving the pointer onto the popup (across the gap) and scrolling keeps it open.
  await button.hover();await popup(page).waitFor();
  const list=page.locator('.lead-list');
  assert(await list.evaluate(el=>el.scrollHeight>el.clientHeight+20),'40 leads must overflow and scroll');
  const from=await button.boundingBox(),to=await list.boundingBox();
  await page.mouse.move(from.x+from.width/2,from.y+from.height/2);
  await page.mouse.move(to.x+to.width-6,to.y+20,{steps:8});
  await page.waitForTimeout(500);assert.equal(await popup(page).count(),1,'Popup must stay open while hovered');
  await page.mouse.wheel(0,400);await page.waitForFunction(()=>document.querySelector('.lead-list')?.scrollTop>100);
  await page.waitForTimeout(400);assert.equal(await popup(page).count(),1,'Scrolling inside must not close the popup');
  await page.screenshot({path:path.join(output,'lead-popup-scrolled.png')});
  await page.mouse.move(5,5);await page.waitForTimeout(500);assert.equal(await popup(page).count(),0,'Leaving closes an unpinned popup');
  // Click pins: leaving does not close; page scroll keeps it attached; outside click and Escape close it.
  await button.click();await popup(page).waitFor();await page.mouse.move(5,5);await page.waitForTimeout(500);
  assert.equal(await popup(page).count(),1);assert.equal(await button.getAttribute('aria-expanded'),'true');
  await page.mouse.click(700,40);assert.equal(await popup(page).count(),0);
  await button.click();await popup(page).waitFor();await page.keyboard.press('Escape');assert.equal(await popup(page).count(),0);
  await button.click();await button.click();assert.equal(await popup(page).count(),0,'Second click closes');
  await button.click();await page.locator('.lead-close').click();assert.equal(await popup(page).count(),0,'Close button closes');

  // Touch: tap pins, the list scrolls without closing, a second tap closes; nothing overflows the phone width.
  const phone=await open({viewport:{width:390,height:780},hasTouch:true,isMobile:true});
  assert.equal(await phone.locator('[data-tab=history]').getAttribute('aria-selected'),'false');
  await phone.getByRole('button',{name:'전체 조회 이력',exact:true}).tap();
  const tapTarget=phone.locator('.lead-count');await tapTarget.waitFor();await tapTarget.scrollIntoViewIfNeeded();
  await tapTarget.tap();await popup(phone).waitFor();
  const box=await popup(phone).boundingBox();
  assert(box.x>=0&&box.x+box.width<=390&&box.y>=0&&box.y+box.height<=780,'Popup fits the phone viewport');
  await phone.locator('.lead-list').evaluate(el=>{el.scrollTop=300;el.dispatchEvent(new Event('scroll'));});
  await phone.waitForTimeout(400);assert.equal(await popup(phone).count(),1);
  assert(await phone.locator('.lead-list').evaluate(el=>el.scrollTop>0));
  await phone.locator('.lead-list li').nth(12).tap();assert.equal(await popup(phone).count(),1,'Tapping inside keeps it open');
  assert(await phone.locator('.lead-list').evaluate(el=>el.scrollTop>0));
  await phone.screenshot({path:path.join(output,'lead-popup-touch.png')});
  await tapTarget.tap();assert.equal(await popup(phone).count(),0);
  assert.equal(await phone.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  const tabs=await phone.locator('.tabs button').evaluateAll(items=>items.map(item=>item.getBoundingClientRect().right));
  assert(Math.max(...tabs)<=390,'All three tabs are visible on a phone');
  await phone.screenshot({path:path.join(output,'history-phone.png')});
  // Tab choice persists for the next visit.
  await phone.reload({waitUntil:'networkidle'});assert.equal(await phone.locator('[data-tab=history]').getAttribute('aria-selected'),'true');
  assert.deepEqual(errors,[]);
  console.log('Usage dashboard: popup mouse/touch, canonical KIM_GDAPS, aux selections and tab persistence passed; screenshots in '+output);
}finally{await browser.close();sqlite.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
