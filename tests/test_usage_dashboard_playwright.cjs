// 사용 통계 대시보드: 리드 팝업이 마우스(이동 통로, 스크롤, 고정)와 터치(탭으로 고정/닫기)에서 동작하고,
// 모델 id마다 모델 이름이 하나이며, 보조 패널 선택이 보인다.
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
// 한 묶음 행에 리드 40개: 팝업이 스크롤되어야 한다.
for(let index=0;index<40;index++){const hour=index*6;await add('a','long',{forecast_hour:hour,valid_utc:new Date(Date.parse(run)+hour*3600000).toISOString()});}
await add('b','compare',{model_label:'KIM_GDAPS',view_context:'compare'});
await add('c','analysis',{menu:'analysis',region:'asia',model_id:'kim_anal',model_label:'KIM_ANAL',product_id:'surf',product_label:'지상'});
await add('b','skewt',{region:'skew',product_id:'skewt',product_label:'예상단열선도',detail_token:'47108',detail_label:'지점 108 서울'});
await add('a','skewt-old',{region:'skew',product_id:'skewt',product_label:'예상단열선도',detail_token:'47159'});
// 같은 브라우저, 모델, 런, 산출물에서 지점만 다르면 -> 보조 목록이 있는 기록 한 행.
await add('b','skewt-busan',{region:'skew',product_id:'skewt',product_label:'예상단열선도',detail_token:'47159',detail_label:'지점 159 부산'});
await add('b','skewt',{region:'skew',product_id:'skewt',product_label:'예상단열선도',detail_token:'47108',detail_label:'지점 108 서울'});
// 보기 방식별로 한 번에 본 것은 한 줄: 모델 3개 비교, 산출물 2개 종합분석, cycle 3개 예측경향.
for(const [model_id,region] of [['gfs','asia'],['ecmwf','asia'],['kim_ldps','hkor']])
  await add('d','mc-'+model_id,{view_mode:'compare',screen_category:'asia',model_id,region,product_id:'wnd850',product_label:'850 바람'});
await add('d','ov-gph',{view_mode:'overview',model_id:'gfs'});
await add('d','ov-skew',{view_mode:'overview',model_id:'gfs',region:'skew',product_id:'skewt',product_label:'예상단열선도',detail_token:'47108',detail_label:'지점 108 서울'});
for(const [index,run_utc] of ['2026-11-18T00:00:00Z','2026-11-17T18:00:00Z','2026-11-17T12:00:00Z'].entries())
  await add('d','tr-'+index,{view_mode:'trend',model_id:'ukmo',run_utc,forecast_hour:24+index*6});
// 분석장 슬라이더로 자료시각 3개를 넘김: 1회, 한 줄.
for(const [index,run_utc] of ['2026-11-18T00:00:00Z','2026-11-17T21:00:00Z','2026-11-17T18:00:00Z'].entries())
  await add('e','an-'+index,{menu:'analysis',model_id:'kim_anal',product_id:'surf',product_label:'지상',run_utc,valid_utc:run_utc,forecast_hour:null});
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
  const topModels=await page.locator('#topRows tr td:nth-child(3)').allTextContents();
  const topCount=topModels.length;
  assert(['KIM_GDAPS','GFS','ECMWF','KIM_LDAPS','UKUM','KIM_ANAL'].every(name=>topModels.includes(name)));
  // 조회가 없어도 대분류 메뉴 다섯 개 모두를 뷰어 순서로.
  assert.deepEqual(await page.locator('#menuTiles span').allTextContents(),['편집일기도','분석장','예보장','위험기상','앙상블','레이더','태풍 모델예측']);
  assert.deepEqual(await page.locator('#modeTiles span').allTextContents(),['기본','모델비교','종합분석','예측경향']);
  assert.deepEqual(await page.locator('#modeTiles strong').allTextContents(),['6','4','2','1']);
  assert.deepEqual(await page.locator('select[name=category] optgroup').evaluateAll(groups=>groups.map(group=>group.label)),['편집일기도','분석장','예보장','위험기상','앙상블','레이더','태풍 모델예측']);
  assert.equal(await page.locator('select[name=category] option[value="forecast:city"]').textContent(),'연직시계열');
  // 분류 필터는 그 메뉴의 드롭다운 항목으로 좁히고, 메뉴 타일은 메뉴 필터를 켜고 끈다.
  await page.locator('select[name=category]').selectOption('forecast:skew');await page.waitForFunction(()=>document.querySelectorAll('#topRows tr').length===2);
  assert.equal(await page.locator('select[name=menu]').inputValue(),'forecast');
  assert.deepEqual(await page.locator('select[name=category] optgroup').evaluateAll(groups=>groups.map(group=>group.label)),['예보장']);
  assert.match(await page.locator('#export').getAttribute('href'),/menu=forecast&region=skew/);
  await page.locator('select[name=category]').selectOption('');await page.locator('select[name=menu]').selectOption('');
  await page.waitForFunction(()=>document.querySelectorAll('#topRows tr').length>3);
  await page.locator('.menu-tile',{hasText:'분석장'}).click();await page.waitForFunction(()=>document.querySelectorAll('#topRows tr').length===1);
  assert.equal(await page.locator('.menu-tile.selected span').textContent(),'분석장');
  await page.locator('.menu-tile',{hasText:'분석장'}).click();await page.waitForFunction(()=>document.querySelectorAll('#topRows tr').length>3);
  assert.match(await page.locator('#viewsNote').textContent(),/비교 화면 4회/);
  await page.locator('#modeTiles .menu-tile',{hasText:'예측경향'}).click();await page.waitForFunction(()=>document.querySelectorAll('#topRows tr').length===1);
  assert.equal(await page.locator('select[name=mode]').inputValue(),'trend');
  await page.locator('#modeTiles .menu-tile',{hasText:'예측경향'}).click();await page.waitForFunction(count=>document.querySelectorAll('#topRows tr').length===count,topCount);
  assert.deepEqual(await page.locator('#detailRows tr').evaluateAll(rows=>rows.map(row=>[...row.cells].slice(1,5).map(c=>c.textContent))),
    [['예보장','예상단열선도','예상단열선도','지점 108 서울[2]']],'one row per product');
  await page.screenshot({path:path.join(output,'overview-desktop.png'),fullPage:true});

  await page.getByRole('button',{name:'전체 조회 이력',exact:true}).click();
  const button=page.locator('.lead-count').filter({hasText:'[40]'});await button.waitFor();
  assert.match(await page.locator('#historyRows').textContent(),/지점 108 서울/);
  assert.equal(await page.locator('#historyRows tr').count(),9,'Station-only differences share one row; one row per mode view');
  assert.match(await page.locator('#historyRows').textContent(),/예보장 › 예상단열선도 · 지점 108 서울/);
  assert.match(await page.locator('#historyRows').textContent(),/분석장 › 분석일기도/);
  const rowOf=mode=>page.locator('#historyRows tr').filter({has:page.locator('td:nth-child(5)',{hasText:mode})});
  const cells=async mode=>(await rowOf(mode).locator('td').allTextContents()).slice(5,9);
  assert.equal(await rowOf('모델비교').count(),2);assert.equal((await rowOf('모델비교').filter({hasText:'GFS'}).locator('td').allTextContents())[5],'GFS, ECMWF, KIM_LDAPS');
  assert.equal(await rowOf('종합분석').count(),1);assert.match((await cells('종합분석'))[1],/^500 고도, 예상단열선도 \(지점 108 서울\)예보장 › 기본예상도, 예상단열선도$/);
  assert.equal(await rowOf('예측경향').count(),1);assert.match((await cells('예측경향'))[2],/\[3\]$/);
  await rowOf('예측경향').locator('.run-count').click();
  assert.deepEqual(await page.locator('.lead-tooltip .lead-list b').allTextContents(),['2026-11-18 00:00 UTC','2026-11-17 18:00 UTC','2026-11-17 12:00 UTC']);
  await page.keyboard.press('Escape');
  const slid=page.locator('#historyRows tr').filter({hasText:'KIM_ANAL'}).filter({has:page.locator('.run-count')});
  assert.match((await slid.locator('td').allTextContents())[7],/^2026-11-18 00:00\[3\]$/);
  const aux=rowOf('기본').locator('.detail-count');assert.equal(await aux.count(),1);assert.equal(await aux.textContent(),'[2]');
  assert.equal(await page.locator('#historyRows tr').filter({has:aux}).locator('.lead-count').count(),0,'Same lead: no lead list');
  await aux.hover();await popup(page).waitFor();
  assert.deepEqual(await page.locator('.lead-tooltip .lead-list b').allTextContents(),['지점 108 서울','지점 159 부산']);
  assert.deepEqual(await page.locator('.lead-tooltip .lead-list span').allTextContents(),['2회']);
  assert.match(await page.locator('.lead-tooltip .lead-head').textContent(),/보조 선택 2개/);
  await page.screenshot({path:path.join(output,'aux-popup.png')});
  await aux.click();await page.mouse.move(5,5);await page.waitForTimeout(450);assert.equal(await popup(page).count(),1,'Pinned aux list stays');
  await page.keyboard.press('Escape');assert.equal(await popup(page).count(),0);
  // 마우스를 올리면 열린다. 포인터를 팝업으로 옮기고(틈을 지나) 스크롤해도 열린 채 유지된다.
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
  // 클릭하면 고정: 벗어나도 닫히지 않고, 페이지를 스크롤해도 붙어 있으며, 바깥 클릭과 Escape로 닫힌다.
  await button.click();await popup(page).waitFor();await page.mouse.move(5,5);await page.waitForTimeout(500);
  assert.equal(await popup(page).count(),1);assert.equal(await button.getAttribute('aria-expanded'),'true');
  await page.mouse.click(700,40);assert.equal(await popup(page).count(),0);
  await button.click();await popup(page).waitFor();await page.keyboard.press('Escape');assert.equal(await popup(page).count(),0);
  await button.click();await button.click();assert.equal(await popup(page).count(),0,'Second click closes');
  await button.click();await page.locator('.lead-close').click();assert.equal(await popup(page).count(),0,'Close button closes');

  // 터치: 탭하면 고정, 목록은 닫히지 않고 스크롤되며, 다시 탭하면 닫힌다. 휴대폰 폭을 넘치는 것이 없다.
  const phone=await open({viewport:{width:390,height:780},hasTouch:true,isMobile:true});
  assert.equal(await phone.locator('[data-tab=history]').getAttribute('aria-selected'),'false');
  await phone.getByRole('button',{name:'전체 조회 이력',exact:true}).tap();
  const tapTarget=phone.locator('.lead-count').filter({hasText:'[40]'});await tapTarget.waitFor();await tapTarget.scrollIntoViewIfNeeded();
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
  // 탭 선택은 다음 방문에도 유지된다.
  await phone.reload({waitUntil:'networkidle'});assert.equal(await phone.locator('[data-tab=history]').getAttribute('aria-selected'),'true');
  assert.deepEqual(errors,[]);
  console.log('Usage dashboard: popup mouse/touch, canonical KIM_GDAPS, aux selections and tab persistence passed; screenshots in '+output);
}finally{await browser.close();sqlite.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
