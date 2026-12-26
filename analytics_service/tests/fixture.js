// 시험용 DB와 지어낸 조회. 실제 조회 기록은 쓰지 않는다. 화면 시험(tests/test_usage_dashboard_playwright.cjs)도 이 파일을 쓴다.
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,readdirSync} from 'node:fs';
import {cleanEvent,insert} from '../src/data.js';
import {captureConnection} from '../src/connection.js';

export function database(last='9999'){
 const sqlite=new DatabaseSync(':memory:');
 for(const file of readdirSync(new URL('../migrations/',import.meta.url)).filter(name=>name.endsWith('.sql')).sort().filter(name=>name<=last))
  sqlite.exec(readFileSync(new URL('../migrations/'+file,import.meta.url),'utf8'));
 const db={prepare(sql){let args=[];return {bind(...values){if(values.length>100)throw new Error('D1 parameter limit');args=values;return this;},async all(){return {results:sqlite.prepare(sql).all(...args)};},async run(){return sqlite.prepare(sql).run(...args);}};},async batch(items){const rows=[];for(const item of items)rows.push(await item.all());return rows;}};
 return db;
}

const HOUR=3600000,DAY=24*HOUR;
// 접속 정보 저장용 시험 열쇠와, 문서 예시용으로 비워 둔 IP 대역.
export const CONNECTION={COLLECT_CONNECTION_INFO:'true',CONNECTION_DATA_KEY:btoa('usage-dashboard-test-key-32bytes')};
const PEOPLE=[
 {key:'d1',ip:'203.0.113.24',city:'Seoul',name:'당직실',device:'desktop',days:.93,size:9,hours:[5,6,6,7,17,17,18,22]},
 {key:'e2',ip:'203.0.113.24',city:'Seoul',name:'사무실',device:'desktop',days:.68,size:7,hours:[8,9,9,10,13,14,16]},
 {key:'a3',ip:'198.51.100.71',city:'Gangneung',name:'동료 A',device:'desktop',days:.6,size:5,hours:[8,8,9,13,17]},
 {key:'b4',ip:'2001:db8:4c1f:a0e2:91d7:3bff:fe52:7c60',city:'Seoul',name:'동료 B',device:'mobile',days:.5,size:3,hours:[7,12,19,21,22]},
 {key:'c5',ip:'2001:db8:4c1f:a0e2:1c5:88e0:4d2b:9f16',city:'Seoul',name:'',device:'desktop',days:.24,size:5,hours:[10,14,15]},
 {key:'f6',ip:'203.0.113.24',city:'Seoul',name:'우진',device:'desktop',days:.9,size:12,hours:[0,1,9,13,20,23],mine:true},
 {key:'f7',ip:'192.0.2.58',city:'Incheon',name:'우진',device:'mobile',days:.4,size:3,hours:[7,12,22],mine:true}
];
const MODELS=[['kim_gdps','KIM_GDAPS',20,288],['ukmo','UKUM',11,168],['ecmwf','ECMWF',36,360],['aifs','AIFS',9,360],['gfs','GFS',13,360],['aigfs','AIGFS',2,360],['cmc','CMC',2,240],['icon','ICON',6,180]];
const CHARTS=[['asia','gph500','500 고도,기온,풍속',22],['asia','surfce','해면기압, 누적강수량',15],['asia','ept850','850 고도,상당온위',10],['asia','wnd850','850 유선,풍속',6],['asia','gph700','700 고도,상당온위',3],['asia','gph200','200/300 고도,기온,풍속',1],
 ['hkor','acptot','시간별 누적강수량',24],['hkor','acrain','총누적강수량',14],['hkor','gph500','500 고도,기온,풍속',12],['hkor','ept850','850 고도,상당온위',9],['hkor','wnd850','850 유선,풍속',8],['hkor','ept925','925 고도,상당온위',5],['hkor','wnd925','925 유선,풍속',2],['hkor','anlsfc','지상 습수(T-Td)',1]];
const OTHERS=[{menu:'guidance',region:'station',model_id:'guidance',model_label:'가이던스',product_id:'meteogram',product_label:'Forecast Meteogram',detail_token:'108',detail_label:'108 서울'},
 {menu:'verify',region:'surface',model_id:'verify',model_label:'종합검증',product_id:'verification',product_label:'Forecast Verification'},
 {menu:'verify',region:'upper',model_id:'verify',model_label:'종합검증',product_id:'verification',product_label:'Forecast Verification',detail_token:'47186',detail_label:'47186 태풍센터'},
 {menu:'analysis',region:'asia',model_id:'kim_anal',model_label:'KIM_ANAL',product_id:'surf',product_label:'지상'},
 {menu:'forecast',region:'city',model_id:'kim_gdps',model_label:'KIM_GDAPS',product_id:'city',product_label:'연직시계열',detail_token:'47108',detail_label:'지점 108 서울',forecast_hour:0},
 {menu:'radar',region:'HSP',model_id:'kma_radar',model_label:'레이더',product_id:'HSP',product_label:'HSR(최적)'}];

export async function sample(db,now=Date.now(),span=30){
 let seed=20261223;const random=()=>(seed=(seed*1664525+1013904223)%4294967296)/4294967296;
 const weighted=(items,at)=>{let left=random()*items.reduce((sum,item)=>sum+item[at],0);return items.find(item=>(left-=item[at])<0)||items.at(-1);};
 const midnight=Math.floor((now+9*HOUR)/DAY)*DAY-9*HOUR,run=stamp=>new Date(stamp).toISOString();
 let session=0,events=0;
 const add=async(person,moment,extra)=>{
  const at=Math.round(moment);
  if(at>now-60000)return;
  const event=cleanEvent({event_id:crypto.randomUUID(),occurred_at:at,outcome:'view',valid_utc:run(Date.parse(extra.run_utc)+(extra.forecast_hour||0)*HOUR),load_ms:300,view_mode:'single',forecast_hour:null,screen_category:extra.region,device_class:person.device,...extra},at);
  const series=JSON.stringify([event.menu,event.region,event.model_id,event.product_id,event.run_utc,event.detail_token]);
  const connection_ciphertext=await captureConnection({headers:new Headers({'CF-Connecting-IP':person.ip}),cf:{city:person.city,country:'KR'}},CONNECTION);
  await insert(db,{...event,connection_ciphertext,visitor_key:person.key.repeat(32),session_key:String(session).padStart(6,'0')+'session',series_key:[...series].reduce((hash,char)=>(Math.imul(hash,31)+char.charCodeAt(0))>>>0,7).toString(16).padStart(16,'0')+series.length}).run();events++;
 };
 for(let back=span-1;back>=0;back--)for(const person of PEOPLE){
  if(random()>person.days)continue;
  for(let visit=0;visit<(random()<.4?2:1);visit++){
   session++;
   let at=midnight-back*DAY+(person.hours[Math.floor(random()*person.hours.length)]+random()*.8)*HOUR;
   const newest=Math.floor((at-6*HOUR)/(12*HOUR))*12*HOUR,latest=run(newest);
   if(person.device==='desktop'||random()<.5)await add(person,at,{menu:'forecast',region:'asia',model_id:'kim_gdps',model_label:'KIM_GDAPS',product_id:'gph500',product_label:'500 고도,기온,풍속',run_utc:latest,forecast_hour:0});
   for(let index=0;index<Math.max(1,Math.round(person.size*(.5+random())));index++){
    at+=(.02+random()*.07)*HOUR;
    if(random()<.13){await add(person,at,{...OTHERS[Math.floor(random()*OTHERS.length)],run_utc:latest});continue;}
    const [model_id,model_label,,farthest]=weighted(MODELS,2),[region,product_id,product_label]=weighted(CHARTS,3),sub=random()<.1&&model_id!=='cmc',compare=random()<.24;
    const reach=Math.min(farthest,random()<.6?Math.round(random()*12)*12:random()<.7?144+Math.round(random()*8)*12:240+Math.round(random()*10)*12),run_utc=run(newest-(sub?6*HOUR:0));
    const grid=model_id==='ecmwf'&&region==='hkor'?{detail_token:random()<.8?'0p1':'0p25'}:{};if(grid.detail_token)grid.detail_label=grid.detail_token==='0p1'?'ECMWF 0.1°':'ECMWF 0.25°';
    const base={menu:'forecast',region,model_id,model_label,product_id,product_label,run_utc,...grid,view_mode:compare?'compare':'single'};
    if(random()<({cmc:.12,icon:.05,gfs:.03}[model_id]||.008)){await add(person,at,{...base,outcome:'missing',forecast_hour:reach});continue;}
    for(const forecast_hour of new Set([0,Math.round(reach/24)*12,reach]))await add(person,at+forecast_hour*50,{...base,forecast_hour});
   }
  }
 }
 for(const person of PEOPLE)if(person.name||person.mine)await db.prepare('INSERT INTO visitor_aliases (visitor_key,nickname,updated_at,mine) VALUES (?,?,?,?)').bind(person.key.repeat(32),person.name,now,person.mine?1:0).run();
 return events;
}
