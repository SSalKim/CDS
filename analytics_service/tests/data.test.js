import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,readdirSync} from 'node:fs';
import {cleanEvent,filters,insert,statistics,history,groupedHistory,saveNickname,users,csv,ensureSchema,modelLabel,MODEL_LABELS,MENU_LABELS,CATEGORY_LABELS} from '../src/data.js';
import {captureConnection,revealConnections} from '../src/connection.js';
import {administrator,fingerprint} from '../src/auth.js';
import worker from '../src/worker.js';
import {generateKeyPair,exportJWK,SignJWT} from 'jose';

function database(last='9999'){
 const sqlite=new DatabaseSync(':memory:');
 for(const file of readdirSync(new URL('../migrations/',import.meta.url)).filter(name=>name.endsWith('.sql')).sort().filter(name=>name<=last))
  sqlite.exec(readFileSync(new URL('../migrations/'+file,import.meta.url),'utf8'));
 const db={prepare(sql){let args=[];return {bind(...values){args=values;return this;},async all(){return {results:sqlite.prepare(sql).all(...args)};},async run(){return sqlite.prepare(sql).run(...args);}};},async batch(items){const rows=[];for(const item of items)rows.push(await item.all());return rows;}};
 return db;
}
const now=Date.parse('2026-11-17T08:00:00Z');
function event(extra={}){return cleanEvent({event_id:crypto.randomUUID(),occurred_at:now,outcome:'view',menu:'forecast',region:'asia',model_id:'gfs',model_label:'GFS',product_id:'gph500',product_label:'500 고도',run_utc:'2026-11-17T00:00:00Z',valid_utc:'2026-11-18T00:00:00Z',forecast_hour:24,...extra},now);}
test('TOP deduplicates browser-series across leads and sessions, but separates cycles/regions/users',async()=>{
 const db=database();
 const add=async(visitor,series,extra={})=>insert(db,{...event(extra),visitor_key:visitor.repeat(64),session_key:crypto.randomUUID(),series_key:series}).run();
 await add('a','run1',{forecast_hour:0});await add('a','run1',{forecast_hour:3});await add('a','run1',{forecast_hour:240});await add('b','run1');await add('a','run2',{run_utc:'2026-11-17T06:00:00Z'});await add('a','korea',{region:'hkor'});
 const scope=filters(new URL('https://test/?start=2026-11-17&end=2026-11-17'),now);
 const data=await statistics(db,scope);
 assert.equal(data.overview.views,6);assert.equal(data.overview.users,2);assert.equal(data.overview.series_views,4);
 assert.equal(data.top.find(x=>x.region==='asia').series_views,3);
 assert.equal(data.top.find(x=>x.region==='hkor').series_views,1);
 const first=await history(db,scope,null,2),next=await history(db,scope,first.next,10);
 assert.equal(first.rows.length,2);assert.equal(next.rows.length,4);assert.equal(new Set([...first.rows,...next.rows].map(x=>x.event_id)).size,6);
});
test('server whitelists fields, rejects invalid timestamps, injection and dates; CSV is safe',()=>{
 assert.equal(event({email:'someone@example.com',ip:'1.2.3.4'}).email,undefined);
 assert.throws(()=>event({run_utc:'2026-02-30T00:00:00Z'}));
 assert.throws(()=>event({forecast_hour:-1}));
 assert.throws(()=>filters(new URL('https://test/?model_id=%27%20OR%201=1'),now));
 assert.throws(()=>filters(new URL('https://test/?start=2026-01-01'),now));
 assert.match(csv([{product_label:'=danger'}]),/'=danger/);
});

test('grouped history retains chronological leads, full pagination groups, devices and nicknames',async()=>{
 const db=database(),key='a'.repeat(64);
 for(const [index,hour] of [0,3,12,120,240,84].entries())await insert(db,{...event({forecast_hour:hour,occurred_at:now+index}),visitor_key:key,session_key:'one',series_key:'same'}).run();
 await insert(db,{...event({forecast_hour:6,device_class:'mobile',occurred_at:now+7}),visitor_key:key,session_key:'two',series_key:'same'}).run();
 await insert(db,{...event({region:'hkor',occurred_at:now+8}),visitor_key:key,session_key:'two',series_key:'korea'}).run();
 await saveNickname(db,key,'관측 사용자');
 const scope=filters(new URL('https://test/?start=2026-11-17&end=2026-11-17'),now);
 const first=await groupedHistory(db,scope,null,2),second=await groupedHistory(db,scope,first.next,2);
 assert.equal(first.rows.length,2);assert.equal(second.rows.length,1);assert.equal(second.next,null);
 assert.deepEqual(second.rows[0].forecasts.map(row=>row.hour),[0,3,12,120,240,84]);
 assert.equal(second.rows[0].view_count,6);assert.equal(second.rows[0].nickname,'관측 사용자');
 assert.equal((await users(db,scope))[0].nickname,'관측 사용자');
 assert.equal(first.rows.find(row=>row.device_class==='mobile').view_count,1);
 assert.equal((await history(db,scope,null,20)).rows.length,8,'CSV/raw events must remain intact');
 await saveNickname(db,key,'');assert.equal((await users(db,scope))[0].nickname,null);
 await assert.rejects(saveNickname(db,key,'a'.repeat(41)));await assert.rejects(saveNickname(db,'bad','nickname'));
});

test('nickname updates require administrator authentication and same-origin requests',async()=>{
 const env={DB:database(),LOCAL_PREVIEW:'true'};
 const request=(origin='http://127.0.0.1',host='http://127.0.0.1')=>new Request(host+'/admin/api/nickname',{
 method:'PUT',headers:{Origin:origin,'Content-Type':'application/json'},body:JSON.stringify({visitor_key:'a'.repeat(64),nickname:'Test'})});
 assert.equal((await worker.fetch(request(),env)).status,200);
 assert.equal((await worker.fetch(request('https://evil.example'),env)).status,403);
 assert.equal((await worker.fetch(request('https://public.example','https://public.example'),env)).status,403);
});
test('owner authentication fails closed, rejects forged JWT and local-preview on a public host',async()=>{
 assert.equal(await administrator(new Request('https://public.example/admin'),{}),null);
 assert.equal(await administrator(new Request('https://public.example/admin'),{LOCAL_PREVIEW:'true'}),null);
 const env={ADMIN_EMAIL:'owner@example.com',ACCESS_TEAM_DOMAIN:'team.cloudflareaccess.com',ACCESS_AUD:'test'};
 assert.equal(await administrator(new Request('https://public.example/admin',{headers:{'Cf-Access-Jwt-Assertion':'forged'}}),env),null);
 assert.equal((await administrator(new Request('http://127.0.0.1/admin'),{LOCAL_PREVIEW:'true'})).email,'local-preview');
 assert.equal((await fingerprint('secret','client')).length,64);
 assert.notEqual(await fingerprint('secret','a'),await fingerprint('secret','b'));
});
test('API and static dashboard reject anonymous calls; collector validates origin and configuration',async()=>{
 for(const path of ['/admin','/admin/app.js','/admin/api/history','/admin/api/stats']){
  assert.equal((await worker.fetch(new Request('https://test'+path),{})).status,403);
 }
 assert.equal((await worker.fetch(new Request('https://test/collect',{method:'POST'}),{})).status,403);
 assert.equal((await worker.fetch(new Request('https://test/collect',{method:'OPTIONS',headers:{Origin:'https://ssalkim.github.io'}}),{ALLOWED_ORIGINS:'https://ssalkim.github.io'})).status,204);
 assert.equal((await worker.fetch(new Request('https://test/collect',{method:'POST',headers:{Origin:'https://ssalkim.github.io'}}),{ALLOWED_ORIGINS:'https://ssalkim.github.io'})).status,503);
});
test('signed owner JWT succeeds, while wrong audience, expired token and another email fail',async()=>{
 const {publicKey,privateKey}=await generateKeyPair('RS256');
 const jwk={...await exportJWK(publicKey),kid:'test-key',alg:'RS256',use:'sig'};
 const original=globalThis.fetch;
 globalThis.fetch=async url=>{assert.equal(String(url),'https://jwt-test.cloudflareaccess.com/cdn-cgi/access/certs');return new Response(JSON.stringify({keys:[jwk]}));};
 const env={ADMIN_EMAIL:'owner@example.com',ACCESS_TEAM_DOMAIN:'jwt-test.cloudflareaccess.com',ACCESS_AUD:'expected'};
 const sign=(email='owner@example.com',aud='expected',expiry='5m')=>new SignJWT({email}).setProtectedHeader({alg:'RS256',kid:'test-key'}).setIssuer('https://jwt-test.cloudflareaccess.com').setAudience(aud).setIssuedAt().setExpirationTime(expiry).sign(privateKey);
 const check=async token=>administrator(new Request('https://public.example/admin',{headers:{'Cf-Access-Jwt-Assertion':token}}),env);
 try{
  assert.equal((await check(await sign())).email,'owner@example.com');
  assert.equal(await check(await sign('other@example.com')),null);
  assert.equal(await check(await sign('owner@example.com','wrong')),null);
  assert.equal(await check(await sign('owner@example.com','expected',Math.floor(Date.now()/1000)-60)),null);
 }finally{globalThis.fetch=original;}
});
test('retention deletes only records older than the configured limit',async()=>{
 const db=database();await insert(db,{...event(),occurred_at:Date.now()-1000,visitor_key:'a',session_key:'b',series_key:'c'}).run();
 await insert(db,{...event(),occurred_at:Date.now()-91*86400000,visitor_key:'a',session_key:'b',series_key:'c'}).run();
 await worker.scheduled({}, {DB:db,RETENTION_DAYS:'90'});
 const rows=await db.prepare('SELECT COUNT(*) AS total FROM events').all();assert.equal(rows.results[0].total,1);
});
test('collector ignores supplied IP/city and stores encrypted edge metadata; only authenticated APIs reveal it',async()=>{
 const db=database(),stamp=Date.now();
 const env={DB:db,HMAC_SECRET:'test-secret-long-enough-for-collector-only',COLLECT_LIMITER:{limit:async()=>({success:true})},
  ALLOWED_ORIGINS:'https://ssalkim.github.io',COLLECT_CONNECTION_INFO:'true',CONNECTION_DATA_KEY:btoa('12345678901234567890123456789012'),LOCAL_PREVIEW:'true'};
 const request=new Request('https://test/collect',{method:'POST',headers:{Origin:'https://ssalkim.github.io','Content-Type':'application/json','CF-Connecting-IP':'198.51.100.23','X-Forwarded-For':'203.0.113.99'},
  body:JSON.stringify({version:1,client_id:'123.456',session_id:'789',ip_address:'203.0.113.99',city:'Spoofed',
    events:[{...event(),occurred_at:stamp,ip_address:'203.0.113.99',city:'Spoofed'}]})});
 Object.defineProperty(request,'cf',{value:{city:'Seoul',country:'KR',latitude:'ignored',longitude:'ignored'}});
 assert.equal((await worker.fetch(request,env)).status,202);
 const stored=(await db.prepare('SELECT * FROM events').all()).results[0];
 assert(stored.connection_ciphertext.startsWith('v1.'));
 assert(!JSON.stringify(stored).includes('198.51.100.23'));assert(!JSON.stringify(stored).includes('Seoul'));
 for(const endpoint of ['history','users']){
  const response=await worker.fetch(new Request('http://127.0.0.1/admin/api/'+endpoint),env);
  assert.equal(response.status,200);
  const data=await response.json();assert.equal(data.rows[0].ip_address,'198.51.100.23');assert.equal(data.rows[0].city,'Seoul');
  assert.equal(data.rows[0].country,'KR');assert.equal(data.rows[0].connection_ciphertext,undefined);
  assert.equal(data.rows[0].latitude,undefined);
  assert.equal((await worker.fetch(new Request('https://public.example/admin/api/'+endpoint),env)).status,403);
 }
 const csvResponse=await worker.fetch(new Request('http://127.0.0.1/admin/api/export.csv'),env);
 assert.match(await csvResponse.text(),/198\.51\.100\.23/);
 const scope=filters(new URL('https://test/'),stamp);
 assert.equal((await users(db,scope))[0].views,1);
});
test('expired connection details are hidden immediately and pruned without deleting retained chart history',async()=>{
 const db=database(),stamp=Date.now();
 const env={DB:db,CONNECTION_RETENTION_DAYS:'7',CONNECTION_DATA_KEY:btoa('12345678901234567890123456789012'),COLLECT_CONNECTION_INFO:'true'};
 const cipher=await captureConnection(new Request('https://test',{headers:{'CF-Connecting-IP':'2001:db8::23'}}),env);
 const expired={...event(),occurred_at:stamp-8*86400000,received_at:stamp-8*86400000,
   visitor_key:'a',session_key:'b',series_key:'c',connection_ciphertext:cipher};
 await insert(db,expired).run();
 await insert(db,{...event(),occurred_at:stamp-31*86400000,received_at:stamp-31*86400000,visitor_key:'a',session_key:'b',series_key:'old'}).run();
 assert.equal((await revealConnections([expired],env,stamp))[0].ip_address,'');
 await worker.scheduled({},env);
 const rows=(await db.prepare('SELECT * FROM events').all()).results;
 assert.equal(rows.length,1);assert.equal(rows[0].connection_ciphertext,null);
 // 요약 테이블도 같은 기간을 따른다: 30일이 지난 날은 지우고, 남은 행의 접속 메타데이터는 비운다.
 const rollup=(await db.prepare('SELECT series_key,last_connection FROM series_daily').all()).results;
 assert.deepEqual(rollup.map(row=>[row.series_key,row.last_connection]),[['c',null]]);
});

test('one model id is shown and summed under the menu name, whichever label older events carried',async()=>{
 const db=database(),scope=filters(new URL('https://test/?start=2026-11-17&end=2026-11-17'),now);
 const add=(visitor,series,extra)=>insert(db,{...event({model_id:'kim_gdps',...extra}),visitor_key:visitor.repeat(64),session_key:'s',series_key:series}).run();
 await add('a','one',{model_label:'GDAPS_KIM'});await add('b','one',{model_label:'KIM_GDAPS',view_context:'compare'});
 await add('a','two',{model_label:'GDAPS_KIM',run_utc:'2026-11-17T06:00:00Z'});
 const data=await statistics(db,scope);
 assert.deepEqual(data.top.map(row=>[row.model_id,row.model_label,row.series_views,row.users,row.cycles]),[['kim_gdps','KIM_GDAPS',3,2,2]]);
 assert.deepEqual(data.distribution.map(row=>row.model_label),['KIM_GDAPS']);
 assert.equal(data.overview.views,3);assert.equal(data.overview.compare_views,1);assert.equal(data.overview.series_views,3);assert.equal(data.overview.users,2);
 assert.deepEqual([...new Set((await history(db,scope,null,10)).rows.map(row=>row.model_label))],['KIM_GDAPS']);
 assert.deepEqual([...new Set((await groupedHistory(db,scope,null,10)).rows.map(row=>row.model_label))],['KIM_GDAPS']);
 assert.match(csv((await history(db,scope,null,10)).rows),/"KIM_GDAPS"/);
 assert.doesNotMatch(csv((await history(db,scope,null,10)).rows),/GDAPS_KIM/);
 assert.equal(modelLabel('unknown_rdps','RDAPS_KIM'),'KIM_RDAPS');assert.equal(modelLabel('new_model','NEW'),'NEW');
});
test('dashboard model names match the viewer model menu',()=>{
 const menu=readFileSync(new URL('../../model-menu.js',import.meta.url),'utf8');
 const pairs=[...menu.matchAll(/\['([a-z0-9_]+)',\s*'([^']+)'\]/g)].map(match=>[match[1],match[2]]);
 assert(pairs.length>20);
 for(const [id,label] of pairs) assert.equal(MODEL_LABELS[id],id==='ecmwf_ra'?'ECMWF_RA':label,id);
});
test('aux selections are ranked per product with readable labels, also for older unlabeled events',async()=>{
 const db=database(),scope=filters(new URL('https://test/?start=2026-11-17&end=2026-11-17'),now);
 const add=(visitor,series,extra)=>insert(db,{...event({product_id:'skewt',product_label:'예상단열선도',...extra}),visitor_key:visitor.repeat(64),session_key:'s',series_key:series}).run();
 await add('a','seoul-a',{detail_token:'47108'});await add('b','seoul-b',{detail_token:'47108',detail_label:'지점 108 서울'});
 await add('b','seoul-b',{detail_token:'47108',detail_label:'지점 108 서울',forecast_hour:27});
 await add('a','busan',{detail_token:'47159'});await add('a','plain',{product_id:'gph500',product_label:'500 고도'});
 const {details}=await statistics(db,scope);
 assert.deepEqual(details.map(row=>[row.product_id,row.series_views,row.users]),[['skewt',3,2]],'one row per product');
 assert.deepEqual(details[0].options,[{token:'47108',label:'지점 108 서울',views:2},{token:'47159',label:'',views:1}]);
 assert.equal((await history(db,scope,null,10)).rows.find(row=>row.detail_label).detail_label,'지점 108 서울');
 assert.equal(event({detail_label:'x'.repeat(200)}).detail_label.length,80);
});
test('grouped history does not split one visible row by hidden image source',async()=>{
 const db=database(),scope=filters(new URL('https://test/?start=2026-11-17&end=2026-11-17'),now);
 for(const [index,source] of ['r2','drive_thumbnail','r2'].entries())
  await insert(db,{...event({forecast_hour:index*3,occurred_at:now+index,image_source:source}),visitor_key:'a'.repeat(64),session_key:'s',series_key:'same'}).run();
 const rows=(await groupedHistory(db,scope,null,10)).rows;
 assert.equal(rows.length,1);assert.deepEqual(rows[0].forecasts.map(row=>row.hour),[0,3,6]);
});
test('schema upgrade adds detail_label once on databases created before migration 0004',async()=>{
 const db=database('0003_visitor_aliases.sql');
 await db.prepare('CREATE TABLE d1_migrations (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT UNIQUE, applied_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP NOT NULL)').run();
 await assert.rejects(insert(db,{...event(),visitor_key:'a',session_key:'b',series_key:'c'}).run());
 await Promise.all([ensureSchema(db),ensureSchema(db)]);await ensureSchema(db);
 await insert(db,{...event({detail_label:'지점'}),visitor_key:'a',session_key:'b',series_key:'c'}).run();
 assert.equal((await db.prepare('SELECT detail_label FROM events').all()).results[0].detail_label,'지점');
 assert.deepEqual((await db.prepare('SELECT name FROM d1_migrations').all()).results.map(row=>row.name),['0004_detail_label.sql','0005_series_daily.sql','0006_view_modes.sql']);
});
test('grouped history merges rows that differ only by aux selection and lists the selections in order',async()=>{
 const db=database(),scope=filters(new URL('https://test/?start=2026-11-17&end=2026-11-17'),now),key='a'.repeat(64);
 const add=(index,series,extra)=>insert(db,{...event({product_id:'skewt',product_label:'예상단열선도',occurred_at:now+index,...extra}),visitor_key:key,session_key:'s',series_key:series}).run();
 await add(0,'seoul',{detail_token:'47108',detail_label:'지점 108 서울'});await add(1,'busan',{detail_token:'47159'});
 await add(2,'busan',{detail_token:'47159',detail_label:'지점 159 부산',forecast_hour:27});await add(3,'seoul',{detail_token:'47108',detail_label:'지점 108 서울'});
 await add(4,'other-run',{detail_token:'47108',run_utc:'2026-11-17T06:00:00Z'});await add(5,'gph',{product_id:'gph500',product_label:'500 고도'});
 const rows=(await groupedHistory(db,scope,null,10)).rows;
 assert.equal(rows.length,3,'skewt same run merges; other run and other product stay separate');
 const skew=rows.find(row=>row.product_id==='skewt'&&row.run_utc==='2026-11-17T00:00:00.000Z');
 assert.equal(skew.view_count,4);
 assert.deepEqual(skew.details,[{token:'47108',label:'지점 108 서울',views:2},{token:'47159',label:'지점 159 부산',views:2}]);
 assert.deepEqual(skew.forecasts.map(item=>[item.hour,item.detail_token]),[[24,'47108'],[24,'47159'],[27,'47159'],[24,'47108']]);
 assert.deepEqual(rows.find(row=>row.product_id==='gph500').details,[]);
 // 필터를 모두 걸고 묶음 20개를 조회해도 상세 쿼리마다 D1 파라미터 한도를 넘지 않는다.
 const many=database(),limited={...db,prepare(sql){const statement=many.prepare(sql);return {...statement,bind(...values){assert(values.length<=100,'D1 parameter limit');return statement.bind(...values);}};}};
 for(let index=0;index<20;index++) await insert(many,{...event({run_utc:new Date(Date.parse('2026-11-16T00:00:00Z')+index*3600000).toISOString(),occurred_at:now+index}),visitor_key:key,session_key:'s',series_key:'k'+index}).run();
 const full=filters(new URL('https://test/?start=2026-11-17&end=2026-11-17&model_id=gfs&region=asia&menu=forecast&product_id=gph500&visitor_key='+key),now);
 assert.equal((await groupedHistory(limited,full,null,20)).rows.length,20);
});
test('main menu and first-dropdown category names match the viewer catalogs',()=>{
 const read=file=>readFileSync(new URL('../../'+file,import.meta.url),'utf8');
 const menus=[...read('index.html').matchAll(/data-menu="([a-z]+)">([^<]+)</g)].map(match=>[match[1],match[2]]);
 // 레이더, 태풍 모델예측, 주간예보가이던스는 대분류 버튼이 아닌 별도 화면이다.
 assert.deepEqual(Object.entries(MENU_LABELS),[...menus,['radar','레이더'],['typhoon','태풍 모델예측'],['guidance','주간예보가이던스']]);
 const radar=read('radar-analysis.js'),catalog=radar.slice(radar.indexOf('const RADAR_PRODUCT_CATALOG=['));
 assert.deepEqual(Object.entries(CATEGORY_LABELS.radar),
  [...catalog.slice(0,catalog.indexOf('\n];')).matchAll(/^\{\s*id:'([^']+)',\s*label:'([^']+)'/gm)].map(match=>[match[1],match[2]]));
 for(const [menu,file,name] of [['edit','edit.js','EDIT_CATEGORIES'],['analysis','analysis.js','ANALYSIS_CATEGORIES'],['forecast','products.js','PRODUCT_CATEGORIES'],['hazard','hazards.js','HAZARD_CATEGORIES'],['ensemble','ensemble.js','ENSEMBLE_CATEGORIES']]){
  const source=read(file),start=source.indexOf(name+'=['),block=source.slice(start,source.indexOf('];',start));
  const pairs=[...block.matchAll(/\{\s*id\s*:\s*"([^"]+)"\s*,\s*name\s*:\s*"([^"]+)"\s*\}/g)].map(match=>[match[1],match[2]]);
  assert(pairs.length>3,file);assert.deepEqual(Object.entries(CATEGORY_LABELS[menu]),pairs,file);
 }
});
test('statistics, history and CSV carry main menu and category names; every menu is listed',async()=>{
 const db=database(),scope=filters(new URL('https://test/?start=2026-11-17&end=2026-11-17'),now);
 const add=(visitor,series,extra)=>insert(db,{...event(extra),visitor_key:visitor.repeat(64),session_key:'s',series_key:series}).run();
 await add('a','f',{});await add('a','city',{region:'city',product_id:'city',product_label:'연직시계열',detail_token:'47108'});
 await add('b','an',{menu:'analysis',region:'asia',model_id:'kim_anal',product_id:'surf',product_label:'지상'});
 const data=await statistics(db,scope);
 assert.deepEqual(data.top.map(row=>[row.menu_label,row.category_label,row.product_id]),[['분석장','분석일기도','surf'],['예보장','기본예상도','gph500'],['예보장','연직시계열','city']]);
 assert.deepEqual(data.details.map(row=>[row.menu_label,row.category_label,row.options[0].token]),[['예보장','연직시계열','47108']]);
 assert.deepEqual(data.menus.map(row=>[row.menu_label,row.series_views,row.users]),[['편집일기도',0,0],['분석장',1,1],['예보장',2,1],['위험기상',0,0],['앙상블',0,0],['레이더',0,0],['태풍 모델예측',0,0],['주간예보가이던스',0,0]]);
 const rows=(await groupedHistory(db,scope,null,10)).rows;
 assert.deepEqual(rows.map(row=>row.category_label).sort(),['기본예상도','분석일기도','연직시계열']);
 assert.match(csv((await history(db,scope,null,10)).rows),/"예보장","city","연직시계열"/);
});
test('dashboard reads the rollup; raw events only for page lead lists through the (browser, series) index',async()=>{
 const db=database(),scope=filters(new URL('https://test/?start=2026-11-17&end=2026-11-17'),now,30),key='a'.repeat(64);
 for(let index=0;index<60;index++)
  await insert(db,{...event({run_utc:new Date(Date.parse('2026-11-16T00:00:00Z')+(index%30)*3600000).toISOString(),forecast_hour:index,occurred_at:now+index}),visitor_key:key,session_key:'s',series_key:'k'+index%30}).run();
 const statements=[],traced={...db,prepare(sql){statements.push(sql);return db.prepare(sql);}};
 await statistics(traced,scope);await users(traced,scope);
 assert(statements.every(sql=>!/FROM events[^_]/.test(sql)),'statistics and users never scan raw events');
 statements.length=0;
 const first=await groupedHistory(traced,scope,null,20),second=await groupedHistory(traced,scope,first.next,20);
 assert.equal(first.rows.length+second.rows.length,30);
 for(const row of [...first.rows,...second.rows]){
  const k=(Date.parse(row.run_utc)-Date.parse('2026-11-16T00:00:00Z'))/3600000;
  assert.deepEqual(row.forecasts.map(item=>item.hour),[k,k+30],'only this group leads, in order');
 }
 const raw=statements.filter(sql=>/FROM events[^_]/.test(sql));
 assert.equal(raw.length,2,'one lead lookup per page');
 const plan=(await db.prepare('EXPLAIN QUERY PLAN '+raw[0]).bind(JSON.stringify([key]),JSON.stringify(['k0','k1']),...scope.group.base.args).all()).results.map(row=>row.detail).join(' ');
 assert.match(plan,/events_series/);
});
test('each view mode groups what was looked at together into one history row',async()=>{
 const db=database(),key='a'.repeat(64),url=query=>filters(new URL('https://test/?start=2026-11-17&end=2026-11-17'+query),now);
 let index=0;
 const add=(extra)=>{const item=event({occurred_at:now+index,screen_category:'asia',...extra});index++;
  return insert(db,{...item,visitor_key:key,session_key:'s',series_key:[item.menu,item.region,item.product_id,item.model_id,item.run_utc,item.detail_token].join('|')}).run();};
 // 모델비교: 모델 3개 x 리드 2개. kim_ldps는 아시아 분류에서 한반도로 전환된다.
 for(const forecast_hour of [24,27]) for(const [model_id,region] of [['gfs','asia'],['ecmwf','asia'],['kim_ldps','hkor']])
  await add({view_mode:'compare',model_id,region,forecast_hour});
 // 종합분석: 산출물 3개, 단열선도는 지점 두 곳.
 await add({view_mode:'overview'});await add({view_mode:'overview',product_id:'wnd850',product_label:'850 바람'});
 for(const [detail_token,detail_label] of [['47108','서울'],['47159','부산']])
  await add({view_mode:'overview',region:'skew',product_id:'skewt',product_label:'예상단열선도',detail_token,detail_label});
 // 예측경향: 같은 시점을 cycle 3개로.
 for(const [offset,run] of ['2026-11-17T00:00:00Z','2026-11-16T18:00:00Z','2026-11-16T12:00:00Z'].entries())
  await add({view_mode:'trend',run_utc:run,forecast_hour:24+offset*6});
 // 기본: 리드만 다름. 예전 뷰어는 view_mode 없이 보낸다.
 await add({forecast_hour:3});await add({forecast_hour:6});

 const {rows}=await groupedHistory(db,url(''),null,20);
 assert.deepEqual(rows.map(row=>row.view_mode).sort(),['compare','overview','single','trend']);
 const row=mode=>rows.find(item=>item.view_mode===mode);
 assert.deepEqual(row('compare').models.map(item=>item.label),['GFS','ECMWF','KIM_LDAPS']);
 assert.equal(row('compare').region,'asia');assert.equal(row('compare').view_count,6);
 assert.deepEqual(row('overview').products.map(item=>[item.product_id,item.details]),[['gph500',[]],['wnd850',[]],['skewt',['서울','부산']]]);
 assert.equal(row('trend').runs.length,3);assert.equal(row('trend').view_count,3);
 assert.equal(row('single').view_count,2);

 // 모델·산출물 필터를 걸어도 걸린 묶음은 함께 본 것을 모두 보여 준다.
 const filtered=(await groupedHistory(db,url('&model_id=ecmwf'),null,20)).rows;
 assert.deepEqual(filtered.map(item=>item.view_mode),['compare']);assert.equal(filtered[0].models.length,3);
 assert.equal((await groupedHistory(db,url('&product_id=wnd850'),null,20)).rows[0].products.length,3);
 assert.deepEqual((await groupedHistory(db,url('&mode=trend'),null,20)).rows.map(item=>item.runs.length),[3]);
 assert.equal((await history(db,url('&mode=overview'),null,20)).rows.length,4);
 assert.throws(()=>url('&mode=other'),/Invalid filter/);

 const stats=await statistics(db,url(''));
 assert.deepEqual(stats.modes.map(item=>[item.mode_label,item.series_views]),[['기본',1],['모델비교',3],['종합분석',4],['예측경향',1]],'cycles of one trend view count once');
 assert.equal((await statistics(db,url('&mode=trend'))).top[0].cycles,3);
 assert.equal((await statistics(db,url('&mode=compare'))).overview.views,6);
 const exported=csv((await history(db,url(''),null,30)).rows);
 assert.match(exported,/"compare","compare"/);assert.match(exported,/"single","trend"/);
});
test('view mode migration keeps already collected rows and the rollup trigger',async()=>{
 const db=database('0005_series_daily.sql'),scope=filters(new URL('https://test/?start=2026-11-17&end=2026-11-17'),now);
 await db.prepare('CREATE TABLE d1_migrations (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT UNIQUE)').run();
 const old=await db.prepare('SELECT COUNT(*) AS n FROM series_daily').all();assert.equal(old.results[0].n,0);
 await db.prepare(`INSERT INTO events (event_id,occurred_at,received_at,visitor_key,session_key,series_key,outcome,menu,region,product_id,product_label,
  model_id,model_label,run_utc,forecast_hour,valid_utc,detail_token,view_context,image_source,loaded_count,expected_count,load_ms,device_class)
  VALUES ('old',?,?,'a','s','one','view','forecast','asia','gph500','500','gfs','GFS','2026-11-17T00:00:00.000Z',24,'2026-11-18T00:00:00.000Z','','compare','',1,1,5,'desktop')`).bind(now,now).run();
 await ensureSchema(db);
 await insert(db,{...event({view_mode:'overview'}),visitor_key:'a',session_key:'s',series_key:'one'}).run();
 const {modes,overview}=await statistics(db,scope);
 assert.equal(overview.views,2);assert.deepEqual(modes.map(item=>item.series_views),[0,1,1,0]);
});
// D1은 compound SELECT 항을 5개까지만 받는다(일반 SQLite는 500개라 시험에서 드러나지 않는다).
function compoundTerms(sql){
 const stack=[1];let most=1;
 for(const [token] of sql.matchAll(/\(|\)|\b(?:UNION|INTERSECT|EXCEPT)\b/gi)){
  if(token==='(') stack.push(1);else if(token===')') stack.pop();else most=Math.max(most,++stack[stack.length-1]);
 }
 return most;
}
test('every dashboard query stays within the D1 compound SELECT limit',async()=>{
 const db=database(),statements=[],traced={...db,prepare(sql){statements.push(sql);return db.prepare(sql);}};
 await insert(db,{...event(),visitor_key:'a'.repeat(64),session_key:'s',series_key:'k'}).run();
 const scope=filters(new URL('https://test/?start=2026-11-17&end=2026-11-17&model_id=gfs'),now);
 await statistics(traced,scope);await users(traced,scope);await history(traced,scope,null,10);await groupedHistory(traced,scope,null,10);
 assert(statements.length>4);
 for(const sql of statements) assert(compoundTerms(sql)<=5,sql.slice(0,80));
});
test('analysis and edit time sliders count once and make one history row listing the times',async()=>{
 const db=database(),scope=filters(new URL('https://test/?start=2026-11-17&end=2026-11-17'),now),key='a'.repeat(64);
 let index=0;
 const add=extra=>{const item=event({occurred_at:now+index,forecast_hour:null,...extra});index++;
  return insert(db,{...item,visitor_key:key,session_key:'s',series_key:[item.menu,item.region,item.product_id,item.model_id,item.run_utc,item.detail_token].join('|')}).run();};
 // 슬라이더로 자료시각 100개를 넘긴다(한 행에 시리즈가 100개를 넘어도 한 번에 읽는다).
 for(let hour=0;hour<100;hour++){const run=new Date(Date.parse('2026-11-12T00:00:00Z')+hour*3600000).toISOString();
  await add({menu:'analysis',model_id:'kim_anal',product_id:'surf',run_utc:run,valid_utc:run});}
 await add({menu:'edit',region:'surf',model_id:'edit_chart',product_id:'sfc'});
 await add({menu:'edit',region:'surf',model_id:'edit_chart',product_id:'sfc',run_utc:'2026-11-16T12:00:00Z'});
 // 예보장은 초기시각이 다르면 따로 센다.
 await add({forecast_hour:24});await add({forecast_hour:24,run_utc:'2026-11-16T12:00:00Z'});
 const stats=await statistics(db,scope);
 assert.equal(stats.overview.views,104,'every displayed chart is still counted');
 assert.equal(stats.overview.series_views,4);
 assert.deepEqual(stats.menus.map(row=>row.series_views),[1,1,2,0,0,0,0,0]);
 assert.deepEqual(stats.modes.map(row=>row.series_views),[4,0,0,0]);
 assert.deepEqual(stats.top.filter(row=>row.menu==='analysis').map(row=>[row.series_views,row.cycles]),[[1,100]]);
 assert.equal((await users(db,scope))[0].series_views,4);
 const rows=(await groupedHistory(db,scope,null,10)).rows;
 assert.equal(rows.length,4);
 const analysis=rows.find(row=>row.menu==='analysis');
 assert.equal(analysis.runs.length,100);assert.equal(analysis.view_count,100);assert.equal(analysis.forecasts.length,100);
 assert.equal(rows.find(row=>row.menu==='edit').runs.length,2);
});

test('weekly guidance is its own menu and leaves every chart number as it was',async()=>{
 const db=database(),scope=filters(new URL('https://test/?start=2026-11-17&end=2026-11-17'),now);
 let index=0;
 const add=(visitor,extra)=>{const item=event({occurred_at:now+index++,...extra});
  return insert(db,{...item,visitor_key:visitor.repeat(64),session_key:'s',series_key:[item.menu,item.region,item.model_id,item.product_id,item.run_utc,item.detail_token].join('|')}).run();};
 const guidance=extra=>({menu:'guidance',region:'station',model_id:'guidance',model_label:'가이던스',product_id:'meteogram',product_label:'Forecast Meteogram',
  forecast_hour:null,valid_utc:'2026-11-17T00:00:00Z',load_ms:null,detail_token:'47108',detail_label:'108 서울',...extra});
 await add('a',{load_ms:900});await add('b',{menu:'analysis',model_id:'kim_anal',product_id:'surf',forecast_hour:null,load_ms:300});
 const before=await statistics(db,scope);
 await add('a',guidance());await add('a',guidance());// 같은 지점·사이클을 다시 봄: 조회 2, 중복 제외 1
 await add('a',guidance({detail_token:'47159',detail_label:'159 부산'}));
 await add('a',guidance({run_utc:'2026-11-16T12:00:00Z'}));
 await add('c',guidance({region:'point',detail_token:'',detail_label:''}));
 const after=await statistics(db,scope);
 const charts=data=>[data.menus.filter(row=>row.menu!=='guidance'),data.top.filter(row=>row.menu!=='guidance'),data.details.filter(row=>row.menu!=='guidance')];
 assert.deepEqual(charts(after),charts(before));
 assert.equal(after.overview.average_load_ms,before.overview.average_load_ms);assert.equal(after.overview.missing,0);
 assert.equal(after.overview.guidance_views,5);assert.equal(after.overview.views-after.overview.guidance_views,before.overview.views);
 assert.deepEqual(after.menus.at(-1),{menu:'guidance',menu_label:'주간예보가이던스',series_views:4,users:2});
 assert.deepEqual(after.details.filter(row=>row.menu==='guidance').map(row=>[row.category_label,row.options.map(option=>[option.label,option.views])]),[['지점',[['108 서울',2],['159 부산',1]]]]);
 const rows=(await groupedHistory(db,scope,null,20)).rows.filter(row=>row.menu==='guidance');
 assert.deepEqual(rows.map(row=>[row.category_label,row.run_utc.slice(0,13),row.view_count]),[['사용자 지점','2026-11-17T00',1],['지점','2026-11-16T12',1],['지점','2026-11-17T00',3]]);
});
test('slider menus and trend mode count once per KST day, not once per date range',async()=>{
 const DAY=86400000,now=Date.parse('2026-12-17T03:00:00Z'),key='a'.repeat(64);
 const cases=[['analysis',{menu:'analysis',model_id:'kim_anal',product_id:'surf'},1],
  ['edit',{menu:'edit',region:'surf',model_id:'edit_chart',product_id:'surf'},1],
  ['trend',{view_mode:'trend',forecast_hour:24},1],
  ['radar',{menu:'radar',region:'HSP',model_id:'kma_radar',product_id:'hsp'},1],
  ['typhoon',{menu:'typhoon',region:'TYP',model_id:'vtg',product_id:'2026_typ_26'},1]];
 for(const [name,extra] of cases){
  const db=database();
  // 5일 동안 매일, 하루에 자료시각 3개를 넘겨 본다.
  for(let day=4;day>=0;day--) for(let step=0;step<3;step++){
   const at=now-day*DAY+step*60000;
   const event=cleanEvent({event_id:crypto.randomUUID(),occurred_at:at,outcome:'view',menu:'forecast',region:'asia',
    model_id:'gfs',product_id:'gph500',product_label:'x',run_utc:new Date(at-(step+1)*6*3600000).toISOString(),
    valid_utc:new Date(at).toISOString(),forecast_hour:null,...extra},at);
   await insert(db,{...event,visitor_key:key,session_key:'s'+day,
    series_key:JSON.stringify([event.menu,event.region,event.model_id,event.product_id,event.run_utc,event.detail_token])}).run();
  }
  const scope=filters(new URL('https://t/?start=2026-12-13&end=2026-12-17'),now);
  const stats=await statistics(db,scope);
  assert.equal(stats.overview.views,15,name);
  assert.equal(stats.overview.series_views,5,name);
  assert.equal(stats.top[0].series_views,5,name);
  assert.equal((await users(db,scope))[0].series_views,5,name);
  const {rows}=await groupedHistory(db,scope,null,100);
  assert.deepEqual(rows.map(row=>row.view_count),[3,3,3,3,3],name);
  assert.deepEqual(rows.map(row=>row.runs.length),[3,3,3,3,3],name);
  assert.ok(rows.every(row=>!('g_day' in row)),name);
  const first=await groupedHistory(db,scope,null,2),rest=await groupedHistory(db,scope,first.next,100);
  assert.equal(first.rows.length+rest.rows.length,5,name);
  const today=filters(new URL('https://t/?start=2026-12-17&end=2026-12-17'),now);
  assert.equal((await statistics(db,today)).overview.series_views,1,name);
 }
});

test('one bad event does not discard its batch, and a wrong device clock is corrected',async()=>{
 const db=database();
 const env={DB:db,HMAC_SECRET:'x'.repeat(48),ALLOWED_ORIGINS:'https://viewer.example',COLLECT_LIMITER:{limit:async()=>({success:true})}};
 const post=body=>worker.fetch(new Request('https://stats.example/collect',{method:'POST',
  headers:{Origin:'https://viewer.example','Content-Type':'application/json'},body:JSON.stringify({version:1,client_id:'1.2',session_id:'3',...body})}),env);
 const event=(at,extra={})=>({event_id:crypto.randomUUID(),occurred_at:at,outcome:'view',menu:'forecast',region:'asia',model_id:'gfs',
  product_id:'gph500',run_utc:'2026-12-17T00:00:00.000Z',valid_utc:'2026-12-18T00:00:00.000Z',forecast_hour:24,...extra});
 const t=Date.now();
 let response=await post({events:[event(t),event(t,{product_id:'a.b'}),null,event(t,{run_utc:'nope'}),event(t)]});
 assert.equal(response.status,202);assert.equal((await response.json()).accepted,2);
 response=await post({events:[event(t,{product_id:'a.b'})]});
 assert.equal(response.status,400);
 for(const offset of [6*60000,-3*86400000,5*3600000]){
  const clock=Date.now()+offset,sent=event(clock-2000);
  response=await post({sent_at:clock,events:[sent]});
  assert.equal(response.status,202,String(offset));
  const {results}=await db.prepare('SELECT occurred_at FROM events WHERE event_id=?').bind(sent.event_id).all();
  assert.ok(Math.abs(results[0].occurred_at-(Date.now()-2000))<10000,String(offset));
 }
 // sent_at을 보내지 않는 예전 뷰어는 그대로 검사한다.
 response=await post({events:[event(Date.now()+6*60000)]});
 assert.equal(response.status,400);
});
