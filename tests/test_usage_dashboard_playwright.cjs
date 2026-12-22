// 이용 통계 화면을 실제 브라우저로 연다(지어낸 조회, 메모리 DB). 네 화면이 PC·노트북·휴대폰 폭에서 넘치지 않고,
// 화면 사이 이동과 '나 빼고 보기', 이름·나 표시, 목록 팝업이 동작하는지 보고 그림을 남긴다.
// PLAYWRIGHT_MODULE=playwright-core PLAYWRIGHT_CHANNEL=chrome node tests/test_usage_dashboard_playwright.cjs
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {pathToFileURL}=require('node:url');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const root=path.resolve(__dirname,'..'),service=path.join(root,'analytics_service');
const output=process.env.CDS_TEST_OUTPUT||path.join(os.tmpdir(),'cds-usage-dashboard');fs.mkdirSync(output,{recursive:true});
const types={'.html':'text/html','.js':'text/javascript','.css':'text/css','.woff2':'font/woff2'};
const load=file=>import(pathToFileURL(path.join(service,file)));

(async()=>{
const {default:worker}=await load('src/worker.js'),{database,sample,CONNECTION}=await load('tests/fixture.js');
// 한낮(KST)으로 고정해, 자정 무렵에 돌려도 같은 화면이 나오게 한다.
const now=Date.parse('2026-12-22T14:40:00Z');Date.now=()=>now;
const environment=db=>({DB:db,LOCAL_PREVIEW:'true',...CONNECTION,ASSETS:{async fetch(request){const name=new URL(request.url).pathname,file=path.join(service,'web',name==='/'?'index.html':name.slice(1));
  return new Response(fs.readFileSync(file),{headers:{'Content-Type':types[path.extname(file)]}});}}});
const full=database();await sample(full,now);
const browser=await chromium.launch({headless:true,channel:process.env.PLAYWRIGHT_CHANNEL||'msedge'}),errors=[];
async function open(options,db=full){
  const context=await browser.newContext({locale:'ko-KR',timezoneId:'Asia/Seoul',...options}),page=await context.newPage(),env=environment(db);
  await page.clock.setFixedTime(now);
  page.on('pageerror',error=>errors.push(error.message));page.on('console',message=>{if(message.type()==='error')errors.push(message.text());});
  page.calls=[];
  await page.route('**/*',async route=>{
    const request=route.request();
    if(new URL(request.url()).hostname!=='127.0.0.1')return route.abort();
    page.calls.push(request.url());
    const response=await worker.fetch(new Request(request.url(),{method:request.method(),headers:request.headers(),...(request.method()==='GET'?{}:{body:request.postData()})}),env);
    return route.fulfill({status:response.status,headers:Object.fromEntries(response.headers),body:Buffer.from(await response.arrayBuffer())});
  });
  await page.goto('http://127.0.0.1:8791/admin/',{waitUntil:'networkidle'});await page.evaluate(()=>document.fonts.ready);
  return page;
}
// 가로로 넘치는 것이 없고, 글자가 든 칸이 서로 겹치거나 잘리지 않는지.
async function tidy(page,name){
  const found=await page.evaluate(()=>{
    const width=document.documentElement.clientWidth,bad=[];
    if(document.documentElement.scrollWidth>width)bad.push('page '+document.documentElement.scrollWidth+'>'+width);
    for(const el of document.querySelectorAll('.band *,.view:not([hidden]) *')){
      if(el.closest('.table-scroll,.matrix-scroll,.lane-track,svg')||el.matches('.day-grid>small'))continue;
      const box=el.getBoundingClientRect();if(!box.width||!box.height)continue;
      if(box.right>width+1)bad.push('right '+el.tagName+'.'+el.className+' '+el.textContent.slice(0,30));
      if(!el.children.length&&el.textContent.trim()&&el.scrollWidth>el.clientWidth+1&&el.clientWidth&&!['ellipsis'].includes(getComputedStyle(el).textOverflow)&&!el.matches('.sr,option,select'))bad.push('cut '+el.className+' '+el.textContent.slice(0,30));
    }
    for(const row of document.querySelectorAll('.view:not([hidden]) .row,.band,.model-counts,.title-row')){
      const boxes=[...row.children].filter(el=>getComputedStyle(el).position==='static').map(el=>[el,el.getBoundingClientRect()]).filter(([,box])=>box.width&&box.height);
      boxes.forEach(([a,one],i)=>boxes.slice(i+1).forEach(([b,two])=>{if(Math.min(one.right,two.right)-Math.max(one.left,two.left)>1.5&&Math.min(one.bottom,two.bottom)-Math.max(one.top,two.top)>1.5)bad.push('overlap '+a.textContent.slice(0,20)+' | '+b.textContent.slice(0,20));}));
    }
    return [...new Set(bad)].slice(0,12);
  });
  await page.screenshot({path:path.join(output,name+'.png'),fullPage:true});
  if(/-4-history$|-3-people-7$/.test(name))console.log(`SCREEN ${name} ${(await page.screenshot({type:'jpeg',quality:80,scale:name.startsWith('phone')?'device':'css',fullPage:name.includes('people')})).toString('base64')}`);
  if(found.length)problems.push(name+': '+found.join(' ; '));
}
const problems=[],tab=(page,name)=>page.locator(`[data-tab=${name}]`).click();
const settle=async page=>{await page.waitForTimeout(60);await page.waitForFunction(()=>!document.querySelector('[aria-busy]'));await page.waitForLoadState('networkidle');};
try{
  for(const [label,options] of [['pc',{viewport:{width:1920,height:1080}}],['laptop',{viewport:{width:1536,height:730}}],['small',{viewport:{width:1280,height:720}}],['phone',{viewport:{width:390,height:844},hasTouch:true,isMobile:true,deviceScaleFactor:2}]]){
    const page=await open(options);
    await page.locator('.lead').waitFor();await tidy(page,label+'-1-summary');
    await tab(page,'charts');await page.locator('.matrix').waitFor();await tidy(page,label+'-2-charts-7');
    await page.locator('[data-days="30"]').click();await tidy(page,label+'-2-charts-30');
    await tab(page,'people');await settle(page);await page.locator('.day-grid').waitFor();await tidy(page,label+'-3-people-30');
    await page.locator('[data-days="7"]').click();await settle(page);await page.locator('.timeline').waitFor();await tidy(page,label+'-3-people-7');
    await page.locator('[data-days="1"]').click();await settle(page);await tidy(page,label+'-3-people-1');
    await page.locator('[data-days="7"]').click();await tab(page,'history');await settle(page);await page.locator('#historyRows tr').nth(3).waitFor();await tidy(page,label+'-4-history');
    await page.context().close();
  }

  const page=await open({viewport:{width:1440,height:900}});
  // 자료는 처음 한 번 읽고, 기간을 바꾸거나 화면을 옮겨도 다시 읽지 않는다.
  const reads=route=>page.calls.filter(url=>url.includes('/api/'+route)).length;
  await page.locator('[data-days="30"]').click();await tab(page,'charts');await tab(page,'summary');assert.equal(reads('looks'),1);assert.equal(reads('users')+reads('history'),0);
  // 요약의 목록 보기 -> 생산표 30일의 안 본 그림
  await page.getByRole('button',{name:'목록 보기'}).click();await page.locator('#unseen').waitFor();
  assert.equal(await page.locator('[data-days="30"]').getAttribute('aria-pressed'),'true');
  const unseen=Number((await page.locator('#unseen .hero').textContent()).replace(/\D/g,''));assert.equal(await page.locator('.cell-box.unseen').count(),unseen);
  // 생산표의 칸 -> 그 그림의 이력. 뒤로 가면 생산표.
  const box=page.locator('.cell-box.seen').first(),title=await box.getAttribute('title');await box.click();await settle(page);
  assert.equal(await page.locator('[data-tab=history]').getAttribute('aria-current'),'page');
  const picked=await page.locator('#filters select[name=model_id]').evaluate(el=>el.selectedOptions[0].textContent);assert(title.startsWith(picked));
  assert((await page.locator('#historyRows td.model').allTextContents()).every(text=>text.includes(picked)));
  await page.goBack();await page.locator('.matrix').waitFor();
  // 사람 -> 그 사람의 이력, 모든 사람 보기로 해제
  await tab(page,'summary');await page.locator('.who-rows .row').first().click();await settle(page);
  assert.match(await page.locator('#historyTitle').textContent(),/본 것$/);assert.equal(new Set(await page.locator('#historyRows td:nth-child(2)').allTextContents()).size,1);
  await page.locator('#clearUser').click();await settle(page);assert.equal(await page.locator('#historyTitle').textContent(),'조회 이력');
  assert(!(await page.locator('#historyRows').textContent()).includes('우진'),'내 조회는 빠져 있다');
  // 유효시각은 초기시각에 예측시간을 더한 것이다(못 띄운 그림도).
  const times=await page.locator('#historyRows tr').evaluateAll(rows=>rows.map(row=>[5,6,7,10].map(at=>row.cells[at].textContent)));
  const stamp=text=>Date.parse(text.slice(0,16).replace(' ','T')+'Z'),leads=times.filter(([,lead])=>/^\+\d/.test(lead));
  assert(leads.length>3&&leads.some(([,lead])=>!lead.startsWith('+000')));
  for(const [run,lead,valid] of leads)assert.equal(stamp(valid)-stamp(run),(parseInt(lead,10)+9)*3600000,`${run} ${lead} ${valid}`);
  assert.match(await page.locator('#export').getAttribute('href'),/exclude_mine=1/);
  await page.locator('label:has(#excludeMine)').click();await settle(page);assert((await page.locator('#historyRows').textContent()).includes('우진'));
  // 거르기: 분류는 대분류를 따라가고, 표출도 거른다.
  await page.locator('#filters select[name=category]').selectOption('forecast:hkor');await settle(page);assert.equal(await page.locator('#filters select[name=menu]').inputValue(),'forecast');
  assert((await page.locator('#historyRows td.chart').allTextContents()).every(text=>text.includes('기본예상도(한반도)')));
  assert.match(await page.locator('#historyRows').textContent(),/ECMWF 0\.1°/);
  await page.locator('#filters button[type=reset]').click();await settle(page);assert.equal(await page.locator('#filters select[name=menu]').inputValue(),'');
  // 접속 IP와 도시는 처음부터 보이고, 끄면 숨는다. 숨긴 것은 다음에 열 때도 그대로다.
  const place=()=>page.locator('#historyTable th.net').first().isVisible();
  assert.equal(await place(),true);assert.match(await page.locator('#historyRows').textContent(),/203\.0\.113\.24Seoul · KR/);
  await page.locator('label:has(#showNetwork)').click();assert.equal(await place(),false);await page.locator('label:has(#showNetwork)').click();assert.equal(await place(),true);
  // 조회 이력에서 붙인 이름은 같은 브라우저의 줄에 모두 적히고, 이력을 다시 읽지 않는다.
  await page.locator('[data-days="30"]').click();await settle(page);while(await page.locator('#more').isVisible()&&!(await page.locator('#historyRows').textContent()).includes('이름 없음')){await page.locator('#more').click();await settle(page);}
  const nameless=page.locator('#historyRows tr').filter({hasText:'이름 없음'}),many=await nameless.count(),reread=reads('history');assert(many>1);
  assert.match(await nameless.first().textContent(),/같은 IP: 동료 B에 묶기/);
  await nameless.first().locator('.pencil').click();await page.getByLabel('브라우저 이름').fill('새 사람');await page.getByLabel('이름 저장').click();
  await page.waitForFunction(()=>!document.getElementById('historyRows').textContent.includes('이름 없음'));
  assert.equal(await page.locator('#historyRows tr').filter({hasText:'새 사람'}).count(),many);assert.equal(reads('history'),reread);
  // 목록 팝업: 마우스를 올리면 열리고, 누르면 고정되고, Esc로 닫힌다.
  const count=page.locator('.lead-count').first(),popup=page.locator('.lead-tooltip');
  await count.hover();await popup.waitFor();await page.mouse.move(5,5);await page.waitForTimeout(450);assert.equal(await popup.count(),0);
  await count.click();await page.mouse.move(5,5);await page.waitForTimeout(450);assert.equal(await popup.count(),1);await page.keyboard.press('Escape');assert.equal(await popup.count(),0);
  // 브라우저 목록: 이름을 같게 붙이면 한 사람이 되고, '나'로 표시하면 빠진다.
  await page.locator('[data-days="7"]').click();await tab(page,'people');await settle(page);const names=()=>page.locator('.lane-name b').allTextContents();
  const before=await names();assert(before.includes('새 사람'));
  const row=page.locator('.browser-table tbody tr').filter({hasText:'새 사람'}).first();await row.locator('.pencil').click();await page.getByLabel('브라우저 이름').fill('동료 A');await page.getByLabel('이름 저장').click();
  await page.waitForFunction(()=>![...document.querySelectorAll('.lane-name b')].some(el=>el.textContent==='새 사람'));
  await page.locator('.browser-table tbody tr').filter({hasText:'당직실'}).locator('input[type=checkbox]').click();await page.waitForFunction(()=>document.getElementById('excludeMine').checked&&![...document.querySelectorAll('.lane-name b')].some(el=>el.textContent==='당직실'));
  // 같은 IP를 쓴 사람과 한 번에 묶는다. 여럿이 쓰는 IP는 저절로 묶지 않고 고르게 한다.
  const freed=page.locator('.browser-table tbody tr').filter({hasText:'동료 A'}).first();assert.match(await page.locator('.browser-table').textContent(),/같은 IP: /);
  await freed.locator('.pencil').click();await page.getByLabel('브라우저 이름').fill('');await page.getByLabel('이름 저장').click();
  await page.locator('.browser-table .join').first().click();await page.waitForFunction(()=>![...document.querySelectorAll('.browser-table .who')].some(el=>el.textContent.includes('이름 없음')));
  assert.equal(await page.locator('.browser-table .who').filter({hasText:'동료 B'}).count(),2);
  await page.getByLabel('브라우저 찾기').pressSequentially('사무');assert.equal(await page.locator('.browser-table tbody tr').count(),1);
  // 막대 묶음을 누르면 아래 목록이 그 방문으로 바뀐다.
  const visit=page.locator('.visit').first();const label=await visit.getAttribute('title');await visit.click();assert(label.startsWith(await page.locator('.people-bottom h2').first().evaluate(el=>el.firstChild.textContent)));

  // 조회가 하나도 없을 때와 서버가 옛 버전일 때도 화면이 깨지지 않는다.
  const empty=await open({viewport:{width:1440,height:900}},database());
  for(const [name,text] of [['summary','본 그림이 없어요'],['charts','다른 화면은 안 봤어요'],['people','들어온 사람이 없어요'],['history','맞는 조회가 없어요']]){await tab(empty,name);await settle(empty);assert.match(await empty.locator('#'+name).textContent(),new RegExp(text));await tidy(empty,'empty-'+name);}
  const old=await browser.newPage();await old.route('**/*',async route=>route.request().url().includes('/api/looks')?route.fulfill({status:404,body:'{}'}):(async()=>{
    const response=await worker.fetch(new Request(route.request().url()),environment(database()));return route.fulfill({status:response.status,headers:Object.fromEntries(response.headers),body:Buffer.from(await response.arrayBuffer())});})());
  await old.goto('http://127.0.0.1:8791/admin/',{waitUntil:'networkidle'});assert.match(await old.locator('#error').textContent(),/옛 버전/);
  assert.deepEqual(problems,[]);assert.deepEqual(errors,[]);
  console.log('Usage dashboard: four views, links between them, names and my-browser mark passed; screenshots in '+output);
}finally{if(problems.length)console.log(problems.join('\n'));if(errors.length)console.log(errors.join('\n'));await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
