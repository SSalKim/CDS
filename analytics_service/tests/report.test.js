import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,existsSync} from 'node:fs';
import vm from 'node:vm';
import {cleanEvent,filters,insert,looks,users,groupedHistory,history,saveAlias,ensureSchema} from '../src/data.js';
import worker from '../src/worker.js';
import {database,sample} from './fixture.js';
import '../web/production.js';
import '../web/report.js';

const R=globalThis.CDSReport,P=globalThis.CDSProduction;
const now=Date.parse('2026-12-22T03:00:00Z'),DAY=86400000;
const url=(query='')=>filters(new URL('https://t/?start=2026-11-23&end=2026-12-22'+query),now);
async function load(db,scope=url()){const payload=JSON.parse(await looks(db,scope));return {payload,rows:R.expand(payload)};}
const viewer=file=>readFileSync(new URL('../../'+file,import.meta.url),'utf8');
let step=0;
const see=(db,key,extra={},session='s')=>{const at=extra.occurred_at||now-3600000+step++*1000;
 const event=cleanEvent({event_id:crypto.randomUUID(),occurred_at:at,outcome:'view',menu:'forecast',region:'asia',model_id:'gfs',model_label:'GFS',product_id:'gph500',product_label:'500 고도',
  run_utc:'2026-12-22T00:00:00Z',valid_utc:'2026-12-22T00:00:00Z',forecast_hour:24,...extra},at);
 return insert(db,{...event,visitor_key:key.repeat(64),session_key:session,series_key:[event.menu,event.region,event.model_id,event.product_id,event.run_utc,event.detail_token].join('|')}).run();};
const opening={model_id:'kim_gdps',model_label:'KIM_GDAPS',forecast_hour:0};

test('the screen that opens by itself is left out of the counts until its lead is moved',async()=>{
 const db=database();
 await see(db,'a',opening);await see(db,'a',opening);                     // 두 번 열기만 함
 await see(db,'b',opening);await see(db,'b',{...opening,forecast_hour:12});// 열고 예측시간을 넘김
 await see(db,'c',{...opening,view_mode:'compare'});                      // 모델비교로 고른 것은 센다
 const {rows}=await load(db),report=R.build(rows,{start:'2026-12-22',end:'2026-12-22',aliases:[]});
 assert.equal(report.openings,1);assert.deepEqual(report.looks.map(look=>look.person[0]).sort(),['b','c']);
 assert.equal(report.visits.length,3);assert.equal(report.visits.find(visit=>visit.person[0]==='a').items[0].opening,true,'the visit itself stays visible');
 // app.js의 처음 값과 같아야 한다.
 const app=viewer('app.js');
 for(const [name,value] of [['currentModel',R.OPENING.model_id],['currentProduct',R.OPENING.product_id],['currentMainMenu',R.OPENING.menu]]) assert.match(app,new RegExp(`let ${name}='${value}';`));
});

test('browsers with one name are one person, and my browsers can be left out everywhere',async()=>{
 const db=database();
 await see(db,'a');await see(db,'b');await see(db,'b',{product_id:'wnd850'});await see(db,'c',{outcome:'missing'});await see(db,'c');
 await saveAlias(db,'a'.repeat(64),{nickname:'우진'});await saveAlias(db,'b'.repeat(64),{nickname:'우진',mine:true});await saveAlias(db,'a'.repeat(64),{mine:true});
 const {rows,payload}=await load(db),range={start:'2026-12-22',end:'2026-12-22',aliases:payload.aliases};
 const everyone=R.build(rows,range);
 assert.equal(everyone.looks.length,3,'the same chart on two browsers of one person counts once');assert.equal(R.persons(everyone.looks),2);
 const others=R.build(rows,{...range,excludeMine:true});
 assert.deepEqual([...others.people.values()].map(person=>person.name),['이름 없음 cccccc']);assert.equal(others.missing.length,1);
 assert.equal((await groupedHistory(db,url('&exclude_mine=1'),null,20)).rows.length,2);assert.equal((await history(db,url('&exclude_mine=1'),null,20)).rows.length,2);
 assert.equal((await groupedHistory(db,url('&exclude_mine=1&outcome=missing'),null,20)).rows.length,1);
 assert.equal((await groupedHistory(db,url('&visitor_key='+['a','b'].map(key=>key.repeat(64)).join(',')),null,20)).rows.length,3);
 assert.throws(()=>url('&visitor_key=abc'));assert.throws(()=>url('&visitor_key='+Array(21).fill('a'.repeat(64)).join(',')));assert.throws(()=>url('&outcome=x'));
 // 이름을 지워도 '나' 표시는 남고, 둘 다 비우면 행이 없어진다.
 assert.deepEqual(await saveAlias(db,'b'.repeat(64),{nickname:''}),{visitor_key:'b'.repeat(64),nickname:'',mine:1});
 assert.equal((await users(db,url())).find(row=>row.visitor_key[0]==='b').mine,1);
 await saveAlias(db,'b'.repeat(64),{mine:false});assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM visitor_aliases').all()).results[0].n,1);
});

test('every screen adds up to the same total, whatever the range',async()=>{
 const db=database();await sample(db,now);
 const {rows,payload}=await load(db);
 for(const [start,end] of [['2026-12-22','2026-12-22'],['2026-12-16','2026-12-22'],['2026-11-23','2026-12-22']])for(const excludeMine of [false,true]){
  const report=R.build(rows,{start,end,aliases:payload.aliases,excludeMine}),total=report.looks.length,table=R.matrix(report,P);
  const cells=table.regions.flatMap(region=>[...region.products,...region.extra].flatMap(([product])=>P.MODELS.map(model=>table.cell(model.id,region.id,product)?.total||0)));
  assert.equal(cells.reduce((sum,value)=>sum+value,0)+table.others.reduce((sum,item)=>sum+item.total,0),total);
  for(const key of [look=>look.person,look=>look.day,look=>look.model_id,look=>look.mode]) assert.equal(R.count(report.looks,key).reduce((sum,[,value])=>sum+value,0),total);
  assert.equal(R.busiest(report.looks).hours.reduce((sum,value)=>sum+value,0),total);
  const daily=R.daysBetween(start,end).map(day=>R.build(rows,{start:day,end:day,aliases:payload.aliases,excludeMine}).looks.length);
  assert.equal(daily.reduce((sum,value)=>sum+value,0),total,'days add up to the range');
 }
 // 자동 갱신은 오늘만 갈아 끼운다.
 const today=await load(db,filters(new URL('https://t/?start=2026-12-22&end=2026-12-22'),now));
 assert.equal(R.replaceDays(rows,today.payload).length,rows.length);
});

test('charts made per day match the leads the viewer accepts',()=>{
 const source=viewer('public-charts.js');
 const start=source.indexOf('function validHour('),valid=source.slice(start,source.indexOf('\n}',start)+2);
 const cycle=source.slice(source.indexOf('function cycleFromDate('),source.indexOf('\n}',source.indexOf('function cycleFromDate('))+2);
 const validHour=vm.runInNewContext(`const EXTENSION_CUTOVER='2026112212',AI_3H_CUTOVER='2026122906',FINE_MODEL='ecmwf01';${cycle};${valid};validHour`);
 const leads=(model,hours)=>hours.reduce((sum,hour)=>{const run=new Date(Date.UTC(2026,11,31,hour));let count=0;for(let lead=0;lead<=400;lead++)if(validHour(model,lead,run))count++;return sum+count;},0);
 for(const model of ['aifs','gfs','aigfs','icon']) assert.deepEqual(P.DAILY[model].asia,[leads(model,[0,12]),leads(model,[6,18])],model);
 assert.deepEqual(P.DAILY.cmc.hkor,[leads('cmc',[0,12]),0]);assert.equal(P.DAILY.ukmo.asia[1],leads('ukmo',[6,18]));
 assert.deepEqual(P.DAILY.ecmwf.hkor,[leads('ecmwf',[0,12]),leads('ecmwf',[6,18])+leads('ecmwf01',[6,18])]);
 // 하루 전체 장수(12월): 생산 저장소 정책의 24,144개에서 같은 그림을 가리키는 별칭 1,162개를 뺀 값(AIFS·AIGFS 3시간 간격으로 2,352장 늘었다).
 assert.equal(R.monthly(P,'2026-12-24')/30,22982);
 const names=Object.fromEntries([...viewer('verify-core.js').matchAll(/^(\w+):\{name:'([^']+)',.*?color:'([^']+)'\}/gm)].map(match=>[match[2],match[3]]));
 for(const model of P.MODELS) assert.equal(names[model.id==='kim_gdps'?'KIM':model.name],model.color,model.name);
});

test('the lead column survives failed backfills and old databases keep collecting',async()=>{
 const db=database('0006_view_modes.sql');
 await db.prepare('CREATE TABLE d1_migrations (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT UNIQUE)').run();
 await see(db,'a',{forecast_hour:48});await see(db,'a',{forecast_hour:12});
 const broken={...db,prepare(sql){if(/^UPDATE series_daily SET max_lead/.test(sql))return {async run(){throw new Error('D1 timeout');}};return db.prepare(sql);}};
 await ensureSchema(broken);
 await see(db,'b',{forecast_hour:96});
 const {rows}=await load(db);
 assert.deepEqual(rows.map(row=>[row.visitor[0],row.max_lead]),[['a',null],['b',96]]);
 const report=R.build(rows,{start:'2026-12-22',end:'2026-12-22',aliases:[]});
 assert.equal(report.looks.length,2);assert.equal(R.reach(report.looks).total,1);
});

test('the page, its scripts and an empty database all answer',async()=>{
 const html=readFileSync(new URL('../web/index.html',import.meta.url),'utf8');
 const files=[...html.matchAll(/(?:src|href)="\/admin\/([^"]+)"/g)].map(match=>match[1]).concat('pretendard-1.3.9.woff2');
 const env={DB:database(),LOCAL_PREVIEW:'true',ASSETS:{async fetch(request){const name=new URL(request.url).pathname;return new Response(readFileSync(new URL('../web'+name,import.meta.url)));}}};
 const get=path=>worker.fetch(new Request('http://127.0.0.1/admin/'+path),env);
 for(const file of files){assert(existsSync(new URL('../web/'+file,import.meta.url)),file);assert.equal((await get(file)).status,200,file);}
 assert.match((await get('pretendard-1.3.9.woff2')).headers.get('Cache-Control'),/immutable/);assert.equal((await get('app.js')).headers.get('Cache-Control'),'no-store');
 assert.equal((await get('fixture.js')).status,404);
 const payload=await (await get('api/looks')).json();
 assert.deepEqual(payload.days,[]);
 const report=R.build(R.expand(payload),{...payload.range,aliases:payload.aliases});
 assert.equal(report.looks.length,0);assert.equal(R.matrix(report,P).unseen.length,20*7+7,'every chart we make is unseen');
});
