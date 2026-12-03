export const RETENTION_DAYS=30;
const DAY=86400000;

// 모델 id마다 표시 이름 하나. 뷰어 모델 메뉴(model-menu.js)와 같게 유지한다.
// 예전 단일 보기 이벤트는 카탈로그 이름(예: GDAPS_KIM)을, 비교 보기는
// 메뉴 이름(KIM_GDAPS)을 보냈다. 대시보드는 항상 표준 이름을 보여 준다.
export const MODEL_LABELS={
  kim_gdps:'KIM_GDAPS',ukmo:'UKUM',ecmwf:'ECMWF',aifs:'AIFS',gfs:'GFS',aigfs:'AIGFS',cmc:'CMC',icon:'ICON',
  kim_rdps:'KIM_RDAPS',kim_ldps:'KIM_LDAPS',kim_klfs:'KIM_KLAPS',
  kim_epsg:'KIM_EPSG',ukmo_epsg:'UKUM_EPSG',ecmwf_eps:'ECMWF_EPS',kim_lens:'KIM_LENS',
  um_gdps:'UM_GDAPS',um_rdps:'UM_RDAPS',kwrf_rdps:'WRF_RDAPS',um_ldps:'UM_LDAPS',um_klfs:'UM_KLAPS',um_vdps:'UM_VDAPS',
  um_epsg:'UM_EPSG',um_lens:'UM_LENS',
  kim_anal:'KIM_ANAL',kas:'KAS',kim_klps:'KIM_KLPS',um_anal:'UM_ANAL',ecmwf_ra:'ECMWF_RA',um_klps:'UM_KLPS',
  obs_upper:'OBS_UPPER',sat_gk2a:'SAT_GK2A',usst:'USST',edit_chart:'EDIT_CHART'
};
// 뷰어 순서의 대분류 메뉴와 메뉴별 첫 번째 드롭다운 분류 이름(id는 메뉴끼리
// 겹칠 수 있음, 예: asia). 테스트로 뷰어 카탈로그와 일치하는지 확인한다.
export const MENU_LABELS={edit:'편집일기도',analysis:'분석장',forecast:'예보장',hazard:'위험기상',ensemble:'앙상블'};
export const CATEGORY_LABELS={
  edit:{surf:'지상12',ghmd_s24:'지상24H예상',sfc3:'지상03',up92:'925hPa',up85:'850hPa',up70:'700hPa',up50:'500hPa',up30:'300hPa',up20:'200hPa',up10:'100hPa'},
  analysis:{asia:'분석일기도',hkor:'분석일기도(한반도)',typh:'분석일기도(태풍영역)',kas0:'분석장 영역 일기도',axas:'보조분석도',nhem:'북반구분석도',rain24:'24시간강수',skewan:'분석단열선도',skewob:'관측단열선도',skewds:'하강단열선도',grtopo:'지형과바람',ssta:'해수면온도',dust:'황사일기도'},
  forecast:{asia:'기본예상도',hkor:'기본예상도(한반도)',typh:'기본예상도(태풍영역)',lkor1:'국지모델(한반도)',lkor2:'국지모델(상세영역)',nhem:'북반구예상',radm:'구름모의영상',isen:'등온위면분석',wtem1:'상세-바람기온',wtem2:'상세바람-기온(확장영역)',skew:'예상단열선도',city:'연직시계열'},
  hazard:{stbl:'안정도(대류)',stbk:'안정도(대류)-한반도',lgtn:'낙뢰',fogv:'안개',airq:'대기안정도'},
  ensemble:{srf3:'EPS: EPSgram(단기:5.5일)',mrf6:'EPS: EPSgram(중기:12일)',lrf6:'EPS: EPSgram(중기:15일)',trd3:'EPS: 예측경향(단기:5.5일)',trd6:'EPS: 예측경향(중기:12일)',prob:'EPS: 예측경향(강수확률분포)',mp03:'EPS: 강수량(단기 3.5일)',mp06:'EPS: 강수량(단기 5.5일)',days:'EPS: 강수량(단기예보용)',mpda:'EPS: 강수량(중기)',prep:'EPS: 강수확률',snwp:'EPS: 강설확률',efie:'EPS: 극값예측지수(EFI)',stdv:'EPS: 평균/편차',spgt:'EPS: 스파게티',stmp:'EPS: Stamp map',nhem:'EPS: 북반구일기도',week:'EPS: 앙상블-주간예보',cnf1:'EPS: 주간강수신뢰도(일)',cnf2:'EPS: 주간강수신뢰도(오전/오후)',metg:'LENS: EPSgram(단기:3일)',rn03:'LENS: 강수량(3시간)',rn12:'LENS: 강수량(12시간)',rday:'LENS: 강수량(단기예보용)',pm03:'LENS: 강수량(확률매칭:3시간)',pm01:'LENS: 강수량(확률매칭:1시간)',prn3:'LENS: 강수확률(3시간)',prn1:'LENS: 강수확률(1시간)',psn3:'LENS: 강설확률(3시간)',psn1:'LENS: 강설확률(1시간)',pvis:'LENS: 시정확률(1시간)',fogf:'LENS: 시정확률-안개분율',pgst:'LENS: 강풍확률-강풍가이던스',mwnd:'LENS: 강풍확률-평균(mean)',sprd:'LENS: 평균/편차'}
};
export const menuLabel=menu=>MENU_LABELS[menu]||menu||'';
export const categoryLabel=(menu,id)=>CATEGORY_LABELS[menu]?.[id]||id||'';
const SYSTEM_FIRST=/^(GDAPS|RDAPS|LDAPS|KLAPS|VDAPS|EPSG|LENS|ANAL|KLPS)_(KIM|UM|UKUM|WRF)$/;

export function modelLabel(id,label){
  if(Object.hasOwn(MODEL_LABELS,id)) return MODEL_LABELS[id];
  const value=String(label||id||'');
  return value.replace(SYSTEM_FIRST,'$2_$1');
}
const labelRows=rows=>{
  for(const row of rows){
    if('model_id' in row) row.model_label=modelLabel(row.model_id,row.model_label);
    if('menu' in row) row.menu_label=menuLabel(row.menu);
    if('menu' in row && 'region' in row) row.category_label=categoryLabel(row.menu,row.region);
  }
  return rows;
};

// 대시보드 집계용 요약 테이블. KST 날짜·브라우저·세션·차트 시리즈·결과·보기 방식·기기마다 한 행이며,
// 이벤트가 저장될 때 트리거가 갱신한다. 통계·사용자·이력 묶음은 원시 이벤트 대신 이 표를 읽어서
// 대시보드 조회 비용이 이벤트 수가 아니라 요약 행 수에 비례한다(2026-12-03 D1 일일 읽기 한도 초과 대응).
const ROLLUP_KEY='day,visitor_key,session_key,series_key,outcome,view_context,device_class';
const KST_DAY="strftime('%Y-%m-%d',occurred_at/1000,'unixepoch','+9 hours')";
const NEWER='(excluded.last_seen,excluded.last_event_id)>(last_seen,last_event_id)';
export const ROLLUP_SCHEMA=[
`CREATE TABLE IF NOT EXISTS series_daily (
  day TEXT NOT NULL,
  visitor_key TEXT NOT NULL,
  session_key TEXT NOT NULL,
  series_key TEXT NOT NULL,
  outcome TEXT NOT NULL,
  view_context TEXT NOT NULL,
  device_class TEXT NOT NULL,
  menu TEXT NOT NULL,
  region TEXT NOT NULL,
  model_id TEXT NOT NULL,
  model_label TEXT NOT NULL,
  product_id TEXT NOT NULL,
  product_label TEXT NOT NULL,
  run_utc TEXT NOT NULL,
  detail_token TEXT NOT NULL,
  detail_label TEXT,
  events INTEGER NOT NULL,
  load_sum INTEGER NOT NULL,
  load_count INTEGER NOT NULL,
  first_seen INTEGER NOT NULL,
  last_seen INTEGER NOT NULL,
  last_event_id TEXT NOT NULL,
  last_received_at INTEGER NOT NULL,
  last_connection TEXT,
  PRIMARY KEY (${ROLLUP_KEY})
) WITHOUT ROWID`,
`CREATE TRIGGER IF NOT EXISTS events_rollup AFTER INSERT ON events BEGIN
  INSERT INTO series_daily VALUES (strftime('%Y-%m-%d',NEW.occurred_at/1000,'unixepoch','+9 hours'),NEW.visitor_key,
    NEW.session_key,NEW.series_key,NEW.outcome,NEW.view_context,NEW.device_class,NEW.menu,NEW.region,NEW.model_id,
    NEW.model_label,NEW.product_id,NEW.product_label,NEW.run_utc,NEW.detail_token,NEW.detail_label,1,
    COALESCE(NEW.load_ms,0),NEW.load_ms IS NOT NULL,NEW.occurred_at,NEW.occurred_at,NEW.event_id,NEW.received_at,
    NEW.connection_ciphertext)
  ON CONFLICT(${ROLLUP_KEY}) DO UPDATE SET events=events+1,load_sum=load_sum+excluded.load_sum,
    load_count=load_count+excluded.load_count,model_label=max(model_label,excluded.model_label),
    product_label=max(product_label,excluded.product_label),
    detail_label=CASE WHEN detail_label IS NULL OR excluded.detail_label>detail_label THEN excluded.detail_label ELSE detail_label END,
    first_seen=min(first_seen,excluded.first_seen),last_seen=max(last_seen,excluded.last_seen),
    last_event_id=CASE WHEN ${NEWER} THEN excluded.last_event_id ELSE last_event_id END,
    last_received_at=CASE WHEN ${NEWER} THEN excluded.last_received_at ELSE last_received_at END,
    last_connection=CASE WHEN ${NEWER} THEN excluded.last_connection ELSE last_connection END;
END`,
// 이미 쌓인 이벤트를 한 번 요약한다. 같은 트랜잭션에서 트리거와 함께 만들어지므로 빠지거나 두 번 세는 이벤트가 없다.
`INSERT INTO series_daily SELECT day,visitor_key,session_key,series_key,outcome,view_context,device_class,menu,region,model_id,
  MAX(model_label),product_id,MAX(product_label),run_utc,detail_token,MAX(detail_label),COUNT(*),COALESCE(SUM(load_ms),0),
  COUNT(load_ms),MIN(occurred_at),MAX(occurred_at),MAX(CASE WHEN rn=1 THEN event_id END),
  MAX(CASE WHEN rn=1 THEN received_at END),MAX(CASE WHEN rn=1 THEN connection_ciphertext END)
  FROM (SELECT *,${KST_DAY} AS day,ROW_NUMBER() OVER (PARTITION BY ${KST_DAY},visitor_key,session_key,series_key,outcome,
    view_context,device_class ORDER BY occurred_at DESC,event_id DESC) AS rn FROM events)
  WHERE true GROUP BY ${ROLLUP_KEY} ON CONFLICT DO NOTHING`,
// 이력의 리드 목록은 (브라우저, 시리즈)로 바로 찾는다. 쓰이지 않던 events_scope 인덱스는 지워 쓰기 비용을 그대로 둔다.
'CREATE INDEX IF NOT EXISTS events_series ON events(visitor_key,series_key,occurred_at)',
'DROP INDEX IF EXISTS events_scope'
];

// detail_label(0004)과 요약 테이블(0005)은 Worker가 DB마다 한 번 만든다. 배포 순서와 관계없이 수집이 깨지지 않게 하고,
// 이후 `wrangler d1 migrations apply`가 같은 작업을 반복하지 않도록 마이그레이션을 적용됨으로 표시한다.
const schemaReady=new WeakMap();
const markMigration=name=>`INSERT INTO d1_migrations (name) SELECT '${name}' WHERE EXISTS
  (SELECT 1 FROM sqlite_master WHERE type='table' AND name='d1_migrations') AND NOT EXISTS (SELECT 1 FROM d1_migrations WHERE name='${name}')`;
export function ensureSchema(db){
  if(!schemaReady.has(db)) schemaReady.set(db,(async()=>{
    const info=await db.prepare('PRAGMA table_info(events)').all();
    if(!info.results.some(column=>column.name==='detail_label')){
      try{await db.prepare('ALTER TABLE events ADD COLUMN detail_label TEXT').run();}
      catch(error){if(!/duplicate column/i.test(String(error?.message||error))) throw error;}
      try{await db.prepare(markMigration('0004_detail_label.sql')).run();}catch{}
    }
    const found=await db.prepare("SELECT name FROM sqlite_master WHERE name IN ('series_daily','events_rollup','events_series')").all();
    if(found.results.length===3) return;
    await db.batch([...ROLLUP_SCHEMA,markMigration('0005_series_daily.sql')].map(sql=>db.prepare(sql)));
  })().catch(error=>{schemaReady.delete(db);throw error;}));
  return schemaReady.get(db);
}
const text=(value,max)=>typeof value==='string' ? value.trim().replace(/[\u0000-\u001f\u007f]/g,'').slice(0,max) : '';

function iso(value){
  if(typeof value!=='string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/.test(value)) throw new Error('Invalid UTC timestamp');
  const date=new Date(value);
  if(Number.isNaN(date.getTime()) || date.toISOString().slice(0,19)!==value.slice(0,19)) throw new Error('Invalid UTC timestamp');
  return date.toISOString();
}

export function cleanEvent(value,now=Date.now()){
  if(!value || typeof value!=='object' || Array.isArray(value)) throw new Error('Invalid event');
  if(!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value.event_id || '')) throw new Error('Invalid event id');
  if(!['view','missing'].includes(value.outcome)) throw new Error('Invalid outcome');
  const occurred=Number(value.occurred_at);
  if(!Number.isSafeInteger(occurred) || occurred<now-DAY || occurred>now+300000) throw new Error('Invalid event time');
  const event={event_id:value.event_id,occurred_at:occurred,received_at:now,outcome:value.outcome};
  for(const [name,max] of Object.entries({menu:30,region:40,product_id:60,product_label:100,model_id:50,
    model_label:80,detail_token:60,detail_label:80,image_source:60})) event[name]=text(value[name],max);
  for(const name of ['menu','region','product_id','model_id']){
    if(!/^[a-z0-9_-]+$/i.test(event[name])) throw new Error('Invalid chart field');
  }
  event.run_utc=iso(value.run_utc);
  event.valid_utc=iso(value.valid_utc);
  event.forecast_hour=value.forecast_hour===null ? null : Number(value.forecast_hour);
  if(event.forecast_hour!==null && (!Number.isFinite(event.forecast_hour) || event.forecast_hour<0 || event.forecast_hour>1000)) throw new Error('Invalid lead');
  event.view_context=value.view_context==='compare' ? 'compare' : 'single';
  event.device_class=['mobile','tablet'].includes(value.device_class) ? value.device_class : 'desktop';
  const count=value=>Number.isFinite(Number(value)) ? Math.min(20,Math.max(0,Math.trunc(Number(value)))) : 0;
  event.loaded_count=count(value.loaded_count);
  event.expected_count=count(value.expected_count);
  event.load_ms=typeof value.load_ms==='number' && Number.isFinite(value.load_ms)
    ?Math.min(120000,Math.max(0,Math.round(value.load_ms))):null;
  return event;
}

export function filters(url,now=Date.now(),retention=RETENTION_DAYS){
  const today=new Date(now+9*3600000).toISOString().slice(0,10);
  const start=url.searchParams.get('start') || today;
  const end=url.searchParams.get('end') || today;
  function day(value){
    if(!/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new Error('Invalid date');
    const stamp=Date.parse(value+'T00:00:00+09:00');
    if(!Number.isFinite(stamp) || new Date(stamp+9*3600000).toISOString().slice(0,10)!==value) throw new Error('Invalid date');
    return stamp;
  }
  const from=day(start),to=day(end)+DAY;
  if(from>=to || to-from>retention*DAY || from<day(today)-(retention-1)*DAY || end>today) throw new Error('Date outside retained range');
  const clauses=[],values=[];
  for(const key of ['model_id','region','menu','product_id','visitor_key']){
    const value=url.searchParams.get(key);
    if(!value) continue;
    if(key==='visitor_key' ? !/^[0-9a-f]{64}$/.test(value) : !/^[a-z0-9_-]{1,60}$/i.test(value)) throw new Error('Invalid filter');
    clauses.push(`${key} = ?`);
    values.push(value);
  }
  // 원시 이벤트는 시각으로, 요약 테이블은 KST 날짜로 같은 기간을 고른다. 차트 필터는 두 표에 같은 이름으로 있다.
  return {where:['occurred_at >= ?','occurred_at < ?',...clauses].join(' AND '),args:[from,to,...values],
    daily:{where:['day >= ?','day <= ?',...clauses].join(' AND '),args:[start,end,...values]},start,end};
}

const columns=['event_id','occurred_at','received_at','visitor_key','session_key','series_key','outcome','menu',
  'region','product_id','product_label','model_id','model_label','run_utc','forecast_hour','valid_utc','detail_token',
  'view_context','image_source','loaded_count','expected_count','load_ms','device_class','connection_ciphertext','detail_label'];

export function insert(db,event){
  return db.prepare(`INSERT INTO events (${columns.join(',')}) VALUES (${columns.map(()=>'?').join(',')})
    ON CONFLICT(event_id) DO NOTHING`).bind(...columns.map(key=>event[key] ?? null));
}

// 요약 테이블을 두 번 읽는다: 일별 합계, 그리고 브라우저+시리즈 묶음 하나로 전체 고유 수, 산출물 TOP,
// 보조 선택 TOP을 함께 계산한다. 결과는 원시 이벤트로 계산하던 때와 같다.
export async function statistics(db,scope){
  const cte=`WITH filtered AS (SELECT * FROM series_daily WHERE ${scope.daily.where})`;
  const query=sql=>db.prepare(`${cte} ${sql}`).bind(...scope.daily.args);
  const [dailyResult,groupResult]=await db.batch([
    query(`SELECT day,
      COALESCE(SUM(CASE WHEN outcome='view' THEN events END),0) AS views,
      COUNT(DISTINCT CASE WHEN outcome='view' THEN visitor_key END) AS users,
      COALESCE(SUM(CASE WHEN outcome='missing' THEN events END),0) AS missing,
      COALESCE(SUM(CASE WHEN outcome='view' AND view_context='compare' THEN events END),0) AS compare_views,
      SUM(CASE WHEN outcome='view' THEN load_sum END) AS load_sum,
      COALESCE(SUM(CASE WHEN outcome='view' THEN load_count END),0) AS load_count
      FROM filtered GROUP BY day ORDER BY day`),
    query(`, pairs AS MATERIALIZED (SELECT visitor_key,menu,model_id,MAX(model_label) AS model_label,product_id,
      MAX(product_label) AS product_label,region,run_utc,detail_token,MAX(detail_label) AS detail_label
      FROM filtered WHERE outcome='view' GROUP BY visitor_key,series_key)
      SELECT 'top' AS kind,menu,model_id,MAX(model_label) AS model_label,product_id,MAX(product_label) AS product_label,region,
        NULL AS detail_token,NULL AS detail_label,COUNT(*) AS series_views,COUNT(DISTINCT visitor_key) AS users,
        COUNT(DISTINCT run_utc) AS cycles FROM pairs GROUP BY menu,model_id,product_id,region
      UNION ALL SELECT 'detail',menu,NULL,NULL,product_id,MAX(product_label),region,detail_token,MAX(detail_label),
        COUNT(*),COUNT(DISTINCT visitor_key),COUNT(DISTINCT model_id) FROM pairs WHERE detail_token<>''
        GROUP BY menu,region,product_id,detail_token
      UNION ALL SELECT 'menu',menu,NULL,NULL,NULL,NULL,NULL,NULL,NULL,COUNT(*),COUNT(DISTINCT visitor_key),NULL FROM pairs GROUP BY menu
      UNION ALL SELECT 'total',NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,COUNT(*),COUNT(DISTINCT visitor_key),NULL FROM pairs`)
  ]);
  const daily=dailyResult.results,rows=groupResult.results;
  const sum=key=>daily.reduce((total,item)=>total+Number(item[key]||0),0);
  const total=rows.find(row=>row.kind==='total')||{series_views:0,users:0};
  const text=value=>String(value??'');
  const rank=(a,b)=>b.series_views-a.series_views||b.users-a.users||text(a.menu).localeCompare(text(b.menu))||
    text(a.model_id).localeCompare(text(b.model_id))||text(a.region).localeCompare(text(b.region))||
    text(a.product_id).localeCompare(text(b.product_id))||text(a.detail_token).localeCompare(text(b.detail_token));
  const strip=({kind,...row})=>row;
  const top=labelRows(rows.filter(row=>row.kind==='top').sort(rank).map(strip));
  const details=labelRows(rows.filter(row=>row.kind==='detail').sort(rank).slice(0,50)
    .map(({kind,model_id,model_label,cycles,...row})=>({...row,models:cycles})));
  // 기간 안에 조회가 없는 메뉴까지 포함해 모든 대분류 메뉴를 뷰어 순서로.
  const menuRows=rows.filter(row=>row.kind==='menu');
  const menus=[...Object.keys(MENU_LABELS),...menuRows.map(row=>row.menu).filter(menu=>!Object.hasOwn(MENU_LABELS,menu))]
    .map(menu=>{const row=menuRows.find(item=>item.menu===menu);return {menu,menu_label:menuLabel(menu),series_views:row?.series_views||0,users:row?.users||0};});
  const models=new Map();
  for(const row of top) models.set(row.model_id,{model_id:row.model_id,model_label:row.model_label,
    series_views:(models.get(row.model_id)?.series_views||0)+row.series_views});
  const loadCount=sum('load_count');
  return {
    overview:{views:sum('views'),users:total.users,series_views:total.series_views,missing:sum('missing'),
      compare_views:sum('compare_views'),average_load_ms:loadCount?sum('load_sum')/loadCount:null},
    top:top.slice(0,50),details,menus,daily:daily.map(({load_sum,load_count,...item})=>item),
    distribution:[...models.values()].sort((a,b)=>b.series_views-a.series_views),range:{start:scope.start,end:scope.end}};
}

export async function users(db,scope){
  // 최근 접속 정보(접속 메타데이터, 기기)는 브라우저마다 가장 늦게 갱신된 요약 행에서 가져온다.
  const result=await db.prepare(`WITH ranked AS (
    SELECT *,ROW_NUMBER() OVER (PARTITION BY visitor_key ORDER BY last_seen DESC,last_event_id DESC) AS rn
    FROM series_daily WHERE ${scope.daily.where}) SELECT visitor_key,SUM(events) AS events,
    COALESCE(SUM(CASE WHEN outcome='view' THEN events END),0) AS views,COUNT(DISTINCT session_key) AS sessions,
    COUNT(DISTINCT CASE WHEN outcome='view' THEN series_key END) AS series_views,
    MIN(first_seen) AS first_seen,MAX(last_seen) AS last_seen,
    MAX(CASE WHEN rn=1 THEN last_connection END) AS connection_ciphertext,
    MAX(CASE WHEN rn=1 THEN last_received_at END) AS received_at,
    MAX(CASE WHEN rn=1 THEN device_class END) AS device_class,
    (SELECT nickname FROM visitor_aliases WHERE visitor_key=ranked.visitor_key) AS nickname FROM ranked
    GROUP BY visitor_key ORDER BY last_seen DESC,visitor_key LIMIT 100`).bind(...scope.daily.args).all();
  return result.results;
}

export async function history(db,scope,cursor,limit=100){
  const args=[...scope.args];
  let clause=scope.where;
  if(cursor){
    const match=/^(\d{13}):([0-9a-f-]{36})$/.exec(cursor);
    if(!match) throw new Error('Invalid cursor');
    clause+=' AND (occurred_at < ? OR (occurred_at = ? AND event_id < ?))';
    args.push(Number(match[1]),Number(match[1]),match[2]);
  }
  const result=await db.prepare(`SELECT event_id,occurred_at,received_at,connection_ciphertext,visitor_key,outcome,menu,region,product_id,product_label,
    model_id,model_label,run_utc,forecast_hour,valid_utc,detail_token,detail_label,view_context,image_source,load_ms,device_class,
    (SELECT nickname FROM visitor_aliases WHERE visitor_key=events.visitor_key) AS nickname
    FROM events WHERE ${clause} ORDER BY occurred_at DESC,event_id DESC LIMIT ?`).bind(...args,limit+1).all();
  const rows=labelRows(result.results.slice(0,limit));
  const last=rows.at(-1);
  return {rows,next:result.results.length>limit && last ? `${last.occurred_at}:${last.event_id}` : null};
}

export async function saveNickname(db,key,value){
  if(!/^[0-9a-f]{64}$/.test(key) || typeof value!=='string' || value.trim().length>40 || /[\u0000-\u001f\u007f]/.test(value)) throw new Error('Invalid nickname');
  const nickname=value.trim();
  if(nickname) await db.prepare(`INSERT INTO visitor_aliases (visitor_key,nickname,updated_at) VALUES (?,?,?)
    ON CONFLICT(visitor_key) DO UPDATE SET nickname=excluded.nickname,updated_at=excluded.updated_at`).bind(key,nickname,Date.now()).run();
  else await db.prepare('DELETE FROM visitor_aliases WHERE visitor_key=?').bind(key).run();
  return {visitor_key:key,nickname};
}

export async function groupedHistory(db,scope,cursor,limit=100){
  // 브라우저와 차트 시리즈마다 한 행. 표에 나오지 않는 값(image_source)과
  // 보조 패널 선택(지점, 고도 등)은 묶음 기준에서 빼고, 선택값은 리드 시간처럼 행마다 목록으로 보여 준다.
  // 묶음은 요약 테이블에서 만들고, 원시 이벤트는 페이지에 나온 묶음의 리드 목록만 (브라우저, 시리즈) 인덱스로 읽는다.
  const partition='visitor_key,menu,region,model_id,product_id,run_utc,outcome,view_context,device_class';
  const args=[...scope.daily.args];let after='';
  if(cursor){
    const match=/^(\d{13}):([0-9a-f-]{36})$/.exec(cursor);if(!match)throw new Error('Invalid cursor');
    after='WHERE occurred_at < ? OR (occurred_at = ? AND event_id < ?)';args.push(Number(match[1]),Number(match[1]),match[2]);
  }
  const result=await db.prepare(`WITH ranked AS (SELECT *,ROW_NUMBER() OVER (PARTITION BY ${partition}
      ORDER BY last_seen DESC,last_event_id DESC) AS rn FROM series_daily WHERE ${scope.daily.where}),
    grouped AS (SELECT ${partition},MAX(model_label) AS model_label,MAX(product_label) AS product_label,
      SUM(events) AS view_count,MIN(first_seen) AS first_seen,MAX(last_seen) AS occurred_at,
      MAX(CASE WHEN rn=1 THEN last_event_id END) AS event_id,MAX(CASE WHEN rn=1 THEN last_received_at END) AS received_at,
      MAX(CASE WHEN rn=1 THEN last_connection END) AS connection_ciphertext,
      MAX(CASE WHEN rn=1 THEN detail_token END) AS detail_token,MAX(CASE WHEN rn=1 THEN detail_label END) AS detail_label,
      json_group_array(DISTINCT series_key) AS series FROM ranked GROUP BY ${partition})
    SELECT *,(SELECT nickname FROM visitor_aliases WHERE visitor_key=grouped.visitor_key) AS nickname
    FROM grouped ${after} ORDER BY occurred_at DESC,event_id DESC LIMIT ?`).bind(...args,limit+1).all();
  const rows=labelRows(result.results.slice(0,limit));
  if(rows.length){
    const keys=partition.split(',');
    const identity=row=>JSON.stringify(keys.map(key=>row[key]));
    const groups=new Map(rows.map(row=>[identity(row),row]));
    // 브라우저 x 시리즈 IN 목록으로 events_series 인덱스를 탄다. 필터 7개 + 브라우저 + 시리즈가 바인딩 한도 100개 안에 들도록 나눈다.
    const pairs=rows.flatMap(row=>JSON.parse(row.series).map(series=>[row.visitor_key,series]));
    const queries=[];
    for(let index=0;index<pairs.length;){
      const visitors=new Set(),series=new Set();
      while(index<pairs.length){
        const [visitor,key]=pairs[index];
        const size=visitors.size+series.size+(visitors.has(visitor)?0:1)+(series.has(key)?0:1);
        if(size>90 && visitors.size) break;
        visitors.add(visitor);series.add(key);index++;
      }
      queries.push(db.prepare(`SELECT ${partition},event_id,forecast_hour,valid_utc,occurred_at,detail_token,detail_label FROM events
        WHERE visitor_key IN (${[...visitors].map(()=>'?').join(',')}) AND series_key IN (${[...series].map(()=>'?').join(',')})
        AND ${scope.where}`).bind(...visitors,...series,...scope.args));
    }
    // 나뉜 쿼리끼리 같은 이벤트가 겹칠 수 있어 event_id로 한 번만 쓰고, 조회 순서대로 정렬한다.
    const events=new Map();
    for(const detail of await db.batch(queries)) for(const item of detail.results) events.set(item.event_id,item);
    const ordered=[...events.values()].sort((a,b)=>a.occurred_at-b.occurred_at||(a.event_id<b.event_id?-1:a.event_id>b.event_id?1:0));
    rows.forEach(row=>{row.forecasts=[];row.details=[];delete row.series;});
    for(const item of ordered){
      const row=groups.get(identity(item));
      if(!row) continue;// 같은 브라우저가 같은 시리즈를 다른 기기·보기 방식으로 본 다른 묶음
      row.forecasts.push({hour:item.forecast_hour,valid_utc:item.valid_utc,occurred_at:item.occurred_at,
        detail_token:item.detail_token||'',detail_label:item.detail_label||''});
      if(!item.detail_token) continue;
      const known=row.details.find(entry=>entry.token===item.detail_token);
      if(known){known.views++;known.label||=item.detail_label||'';}
      else row.details.push({token:item.detail_token,label:item.detail_label||'',views:1});
    }
  }
  const last=rows.at(-1);
  return {rows,next:result.results.length>limit && last?`${last.occurred_at}:${last.event_id}`:null};
}

// 매일 보관 기간이 지난 이벤트와 요약 행을 지우고, 접속 메타데이터는 따로 정한 기간 뒤에 비운다.
// 요약 행은 KST 날짜 단위라 조회 가능한 첫날(오늘-보관일수+1)보다 이른 날만 지운다.
export async function cleanup(db,now,retention,connectionRetention){
  const connectionCutoff=now-connectionRetention*DAY;
  const firstDay=new Date(now+9*3600000-(retention-1)*DAY).toISOString().slice(0,10);
  // 조회 시각은 수신 시각보다 최대 5분 늦을 수 있다(cleanEvent). 그 범위로 인덱스를 타서 전체 표를 훑지 않는다.
  const latest=connectionCutoff+300000,latestDay=new Date(latest+9*3600000).toISOString().slice(0,10);
  await db.batch([
    db.prepare(`UPDATE events SET connection_ciphertext = NULL WHERE occurred_at < ? AND received_at < ?
      AND connection_ciphertext IS NOT NULL`).bind(latest,connectionCutoff),
    db.prepare(`UPDATE series_daily SET last_connection = NULL WHERE day <= ? AND last_received_at < ?
      AND last_connection IS NOT NULL`).bind(latestDay,connectionCutoff),
    db.prepare('DELETE FROM events WHERE occurred_at < ?').bind(now-retention*DAY),
    db.prepare('DELETE FROM series_daily WHERE day < ?').bind(firstDay)
  ]);
}

export function csv(rows){
  const names=['occurred_at','received_at','visitor_key','ip_address','city','country','outcome','menu','menu_label','region','category_label','model_id','model_label','product_id','product_label',
    'detail_token','detail_label','run_utc','forecast_hour','valid_utc','view_context','load_ms','nickname','device_class'];
  const cell=value=>{
    let str=String(value ?? '');
    if(/^[\s]*[=+@-]/.test(str)) str="'"+str;
    return '"'+str.replaceAll('"','""')+'"';
  };
  const value=(row,name)=>['occurred_at','received_at'].includes(name) && Number.isFinite(row[name]) ? new Date(row[name]).toISOString() : row[name];
  return '\ufeff'+[names.map(cell).join(','),...rows.map(row=>names.map(name=>cell(value(row,name))).join(','))].join('\r\n');
}
