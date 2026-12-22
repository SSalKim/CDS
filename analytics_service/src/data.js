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
export const MENU_LABELS={edit:'편집일기도',analysis:'분석장',forecast:'예보장',hazard:'위험기상',ensemble:'앙상블',radar:'레이더',typhoon:'태풍 모델예측',guidance:'주간예보가이던스'};
export const CATEGORY_LABELS={
  edit:{surf:'지상12',ghmd_s24:'지상24H예상',sfc3:'지상03',up92:'925hPa',up85:'850hPa',up70:'700hPa',up50:'500hPa',up30:'300hPa',up20:'200hPa',up10:'100hPa'},
  analysis:{asia:'분석일기도',hkor:'분석일기도(한반도)',typh:'분석일기도(태풍영역)',kas0:'분석장 영역 일기도',axas:'보조분석도',nhem:'북반구분석도',rain24:'24시간강수',skewan:'분석단열선도',skewob:'관측단열선도',grtopo:'지형과바람',ssta:'해수면온도',dust:'황사일기도'},
  forecast:{asia:'기본예상도',hkor:'기본예상도(한반도)',typh:'기본예상도(태풍영역)',lkor1:'국지모델(한반도)',lkor2:'국지모델(상세영역)',nhem:'북반구예상',radm:'구름모의영상',isen:'등온위면분석',wtem1:'상세-바람기온',wtem2:'상세바람-기온(확장영역)',skew:'예상단열선도',city:'연직시계열'},
  hazard:{stbl:'안정도(대류)',stbk:'안정도(대류)-한반도',lgtn:'낙뢰',fogv:'안개',airq:'대기안정도'},
  ensemble:{srf3:'EPS: EPSgram(단기:5.5일)',mrf6:'EPS: EPSgram(중기:12일)',lrf6:'EPS: EPSgram(중기:15일)',trd3:'EPS: 예측경향(단기:5.5일)',trd6:'EPS: 예측경향(중기:12일)',prob:'EPS: 예측경향(강수확률분포)',mp03:'EPS: 강수량(단기 3.5일)',mp06:'EPS: 강수량(단기 5.5일)',days:'EPS: 강수량(단기예보용)',mpda:'EPS: 강수량(중기)',prep:'EPS: 강수확률',snwp:'EPS: 강설확률',efie:'EPS: 극값예측지수(EFI)',stdv:'EPS: 평균/편차',spgt:'EPS: 스파게티',stmp:'EPS: Stamp map',nhem:'EPS: 북반구일기도',week:'EPS: 앙상블-주간예보',cnf1:'EPS: 주간강수신뢰도(일)',cnf2:'EPS: 주간강수신뢰도(오전/오후)',metg:'LENS: EPSgram(단기:3일)',rn03:'LENS: 강수량(3시간)',rn12:'LENS: 강수량(12시간)',rday:'LENS: 강수량(단기예보용)',pm03:'LENS: 강수량(확률매칭:3시간)',pm01:'LENS: 강수량(확률매칭:1시간)',prn3:'LENS: 강수확률(3시간)',prn1:'LENS: 강수확률(1시간)',psn3:'LENS: 강설확률(3시간)',psn1:'LENS: 강설확률(1시간)',pvis:'LENS: 시정확률(1시간)',fogf:'LENS: 시정확률-안개분율',pgst:'LENS: 강풍확률-강풍가이던스',mwnd:'LENS: 강풍확률-평균(mean)',sprd:'LENS: 평균/편차'},
  radar:{HSP:'HSR(최적)',HSR:'HSR',PPI:'PPI0',CPP:'CAPPI',CMX:'CMAX',PCPH:'누적강수',SFC:'지상',HCI:'수상체',PTY:'밝은띠',HAIL:'우박',LGT:'낙뢰',AWS:'AWS'},
  typhoon:{TYP:'태풍',TD:'열대저압부'},
  guidance:{station:'지점',point:'사용자 지점'}
};
// 뷰어에서 없어진 분류. 필터 목록에는 넣지 않고, 남아 있는 기록의 이름만 보여 준다.
const RETIRED_CATEGORY_LABELS={analysis:{skewds:'하강단열선도'}};
// 보기 방식. 원시 이벤트의 view_context는 CHECK 제약 때문에 single/compare만 담고, 네 가지 값은 view_mode에 둔다.
// 요약 테이블에는 제약이 없어 view_context 칸에 view_mode 값을 그대로 담는다.
export const MODE_LABELS={single:'기본',compare:'모델비교',overview:'종합분석',trend:'예측경향'};
export const menuLabel=menu=>MENU_LABELS[menu]||menu||'';
export const categoryLabel=(menu,id)=>CATEGORY_LABELS[menu]?.[id]||RETIRED_CATEGORY_LABELS[menu]?.[id]||id||'';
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

// 0006: 보기 방식(view_mode)과 화면에서 고른 분류(screen_category)를 담는다. 요약 테이블 키는 그대로 두고
// 열만 더한 뒤 트리거를 같은 트랜잭션에서 바꿔, 기존 행을 다시 쓰지 않는다(D1 읽기·쓰기 한도).
export const VIEW_MODE_SCHEMA=[
'ALTER TABLE events ADD COLUMN view_mode TEXT',
'ALTER TABLE events ADD COLUMN screen_category TEXT',
'ALTER TABLE series_daily ADD COLUMN screen_category TEXT',
'DROP TRIGGER IF EXISTS events_rollup',
`CREATE TRIGGER events_rollup AFTER INSERT ON events BEGIN
  INSERT INTO series_daily (day,visitor_key,session_key,series_key,outcome,view_context,device_class,menu,region,model_id,
    model_label,product_id,product_label,run_utc,detail_token,detail_label,events,load_sum,load_count,first_seen,last_seen,
    last_event_id,last_received_at,last_connection,screen_category)
  VALUES (strftime('%Y-%m-%d',NEW.occurred_at/1000,'unixepoch','+9 hours'),NEW.visitor_key,
    NEW.session_key,NEW.series_key,NEW.outcome,COALESCE(NEW.view_mode,NEW.view_context),NEW.device_class,NEW.menu,NEW.region,
    NEW.model_id,NEW.model_label,NEW.product_id,NEW.product_label,NEW.run_utc,NEW.detail_token,NEW.detail_label,1,
    COALESCE(NEW.load_ms,0),NEW.load_ms IS NOT NULL,NEW.occurred_at,NEW.occurred_at,NEW.event_id,NEW.received_at,
    NEW.connection_ciphertext,NEW.screen_category)
  ON CONFLICT(${ROLLUP_KEY}) DO UPDATE SET events=events+1,load_sum=load_sum+excluded.load_sum,
    load_count=load_count+excluded.load_count,model_label=max(model_label,excluded.model_label),
    product_label=max(product_label,excluded.product_label),
    detail_label=CASE WHEN detail_label IS NULL OR excluded.detail_label>detail_label THEN excluded.detail_label ELSE detail_label END,
    screen_category=CASE WHEN ${NEWER} THEN excluded.screen_category ELSE screen_category END,
    first_seen=min(first_seen,excluded.first_seen),last_seen=max(last_seen,excluded.last_seen),
    last_event_id=CASE WHEN ${NEWER} THEN excluded.last_event_id ELSE last_event_id END,
    last_received_at=CASE WHEN ${NEWER} THEN excluded.last_received_at ELSE last_received_at END,
    last_connection=CASE WHEN ${NEWER} THEN excluded.last_connection ELSE last_connection END;
END`
];

// detail_label(0004)과 요약 테이블(0005), 보기 방식(0006)은 Worker가 DB마다 한 번 만든다. 배포 순서와 관계없이 수집이 깨지지 않게 하고,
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
    if(found.results.length!==3) await db.batch([...ROLLUP_SCHEMA,markMigration('0005_series_daily.sql')].map(sql=>db.prepare(sql)));
    const hasModes=async()=>(await db.prepare('PRAGMA table_info(events)').all()).results.some(column=>column.name==='view_mode');
    if(await hasModes()) return;
    try{await db.batch([...VIEW_MODE_SCHEMA,markMigration('0006_view_modes.sql')].map(sql=>db.prepare(sql)));}
    catch(error){if(!/duplicate column/i.test(String(error?.message||error))||!(await hasModes())) throw error;}// 다른 인스턴스가 먼저 적용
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
  // 예전 뷰어는 view_mode를 보내지 않는다.
  event.view_mode=Object.hasOwn(MODE_LABELS,value.view_mode) ? value.view_mode : value.view_context==='compare' ? 'compare' : 'single';
  event.view_context=event.view_mode==='compare' ? 'compare' : 'single';
  event.screen_category=/^[a-z0-9_-]{1,40}$/i.test(value.screen_category||'') ? value.screen_category : '';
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
  const clauses=[],values=[],viewer={clauses:[],values:[]},chart={clauses:[],values:[]};
  for(const key of ['model_id','region','menu','product_id','visitor_key']){
    const value=url.searchParams.get(key);
    if(!value) continue;
    if(key==='visitor_key' ? !/^[0-9a-f]{64}$/.test(value) : !/^[a-z0-9_-]{1,60}$/i.test(value)) throw new Error('Invalid filter');
    clauses.push(`${key} = ?`);
    values.push(value);
    const part=key==='visitor_key'?viewer:chart;
    part.clauses.push(`${key} = ?`);part.values.push(value);
  }
  // 보기 방식은 원시 이벤트와 요약 테이블에서 담는 열이 다르다.
  const mode=url.searchParams.get('mode'),raw=[...clauses],rolled=[...clauses];
  if(mode){
    if(!Object.hasOwn(MODE_LABELS,mode)) throw new Error('Invalid filter');
    raw.push('COALESCE(view_mode,view_context) = ?');rolled.push('view_context = ?');values.push(mode);viewer.values.push(mode);
  }
  const base={where:['occurred_at >= ?','occurred_at < ?',...viewer.clauses,...(mode?['COALESCE(view_mode,view_context) = ?']:[])].join(' AND '),
    args:[from,to,...viewer.values]};
  const baseDaily={where:['day >= ?','day <= ?',...viewer.clauses,...(mode?['view_context = ?']:[])].join(' AND '),args:[start,end,...viewer.values]};
  const match={where:chart.clauses.join(' AND '),args:chart.values};
  // 원시 이벤트는 시각으로, 요약 테이블은 KST 날짜로 같은 기간을 고른다. 차트 필터는 두 표에 같은 이름으로 있다.
  return {where:['occurred_at >= ?','occurred_at < ?',...raw].join(' AND '),args:[from,to,...values],
    daily:{where:['day >= ?','day <= ?',...rolled].join(' AND '),args:[start,end,...values]},
    // 이력 묶음용: 사용자·보기 방식 조건(base)과 차트 조건(match)을 나눈 것.
    group:{base,baseDaily,match},start,end};
}

const columns=['event_id','occurred_at','received_at','visitor_key','session_key','series_key','outcome','menu',
  'region','product_id','product_label','model_id','model_label','run_utc','forecast_hour','valid_utc','detail_token',
  'view_context','image_source','loaded_count','expected_count','load_ms','device_class','connection_ciphertext','detail_label',
  'view_mode','screen_category'];

export function insert(db,event){
  return db.prepare(`INSERT INTO events (${columns.join(',')}) VALUES (${columns.map(()=>'?').join(',')})
    ON CONFLICT(event_id) DO NOTHING`).bind(...columns.map(key=>event[key] ?? null));
}

// 분석장·편집일기도와 예측경향은 슬라이더가 자료시각(cycle)을 넘기고, 레이더·태풍 모델예측은 시각이 계속 바뀐다.
// 예보장에서 리드를 넘기는 것과 같으므로 자료시각이 달라도 한 번 본 것이다. 다만 자료시각이 구분해 주던 "다른 날"은
// 남아야 하므로 KST 하루 안에서만 합친다.
const RUN_SLIDER="menu IN ('edit','analysis','radar','typhoon')";
const DAILY_LOOK=`(${RUN_SLIDER} OR view_context='trend')`;
const LOOK=`CASE WHEN ${DAILY_LOOK} THEN json_array(day,menu,region,model_id,product_id,detail_token) ELSE series_key END`;

// D1은 한 단계의 UNION을 5개 SELECT로 제한하므로 순위 묶음은 괄호로 나눠 잇는다.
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
      COALESCE(SUM(CASE WHEN outcome='view' AND menu='guidance' THEN events END),0) AS guidance_views,
      SUM(CASE WHEN outcome='view' THEN load_sum END) AS load_sum,
      COALESCE(SUM(CASE WHEN outcome='view' THEN load_count END),0) AS load_count
      FROM filtered GROUP BY day ORDER BY day`),
    query(`, pairs AS MATERIALIZED (SELECT visitor_key,menu,model_id,MAX(model_label) AS model_label,product_id,
      MAX(product_label) AS product_label,region,run_utc,detail_token,MAX(detail_label) AS detail_label,
      visitor_key||${LOOK} AS look FROM filtered WHERE outcome='view' GROUP BY visitor_key,series_key,view_context='trend',CASE WHEN ${DAILY_LOOK} THEN day ELSE '' END)
      SELECT * FROM (SELECT 'top' AS kind,menu,model_id,MAX(model_label) AS model_label,product_id,MAX(product_label) AS product_label,region,
        NULL AS detail_token,NULL AS detail_label,COUNT(DISTINCT look) AS series_views,COUNT(DISTINCT visitor_key) AS users,
        COUNT(DISTINCT run_utc) AS cycles FROM pairs GROUP BY menu,model_id,product_id,region
      UNION ALL SELECT 'detail',menu,NULL,NULL,product_id,MAX(product_label),region,detail_token,MAX(detail_label),
        COUNT(DISTINCT look),COUNT(DISTINCT visitor_key),COUNT(DISTINCT model_id) FROM pairs WHERE detail_token<>''
        GROUP BY menu,region,product_id,detail_token
      UNION ALL SELECT 'menu',menu,NULL,NULL,NULL,NULL,NULL,NULL,NULL,COUNT(DISTINCT look),COUNT(DISTINCT visitor_key),NULL FROM pairs GROUP BY menu
      ) UNION ALL SELECT * FROM (SELECT 'aux' AS kind,menu,NULL,NULL,product_id,MAX(product_label),region,NULL,NULL,
        COUNT(DISTINCT look),COUNT(DISTINCT visitor_key),COUNT(DISTINCT model_id) FROM pairs WHERE detail_token<>''
        GROUP BY menu,region,product_id
      UNION ALL SELECT 'mode',view_context,NULL,NULL,NULL,NULL,NULL,NULL,NULL,
        COUNT(DISTINCT visitor_key||${LOOK}),COUNT(DISTINCT visitor_key),NULL FROM filtered WHERE outcome='view' GROUP BY view_context
      UNION ALL SELECT 'total',NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,COUNT(DISTINCT look),COUNT(DISTINCT visitor_key),NULL FROM pairs)`)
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
  // 산출물마다 한 행. 지점 등 선택값은 행 안의 목록으로 담는다.
  const auxKey=row=>JSON.stringify([row.menu,row.region,row.product_id]);
  const options=new Map();
  for(const row of rows.filter(row=>row.kind==='detail').sort(rank)){
    const list=options.get(auxKey(row))||[];options.set(auxKey(row),list);
    list.push({token:row.detail_token,label:row.detail_label||'',views:row.series_views});
  }
  const details=labelRows(rows.filter(row=>row.kind==='aux').sort(rank).slice(0,50)
    .map(({kind,model_id,model_label,detail_token,detail_label,cycles,...row})=>({...row,models:cycles,options:options.get(auxKey(row))||[]})));
  const modes=Object.entries(MODE_LABELS).map(([mode,mode_label])=>{const row=rows.find(item=>item.kind==='mode'&&item.menu===mode);
    return {mode,mode_label,series_views:row?.series_views||0,users:row?.users||0};});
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
      compare_views:sum('compare_views'),guidance_views:sum('guidance_views'),average_load_ms:loadCount?sum('load_sum')/loadCount:null},
    top:top.slice(0,50),details,menus,modes,daily:daily.map(({load_sum,load_count,...item})=>item),
    distribution:[...models.values()].sort((a,b)=>b.series_views-a.series_views),range:{start:scope.start,end:scope.end}};
}

export async function users(db,scope){
  // 최근 접속 정보(접속 메타데이터, 기기)는 브라우저마다 가장 늦게 갱신된 요약 행에서 가져온다.
  const result=await db.prepare(`WITH ranked AS (
    SELECT *,ROW_NUMBER() OVER (PARTITION BY visitor_key ORDER BY last_seen DESC,last_event_id DESC) AS rn
    FROM series_daily WHERE ${scope.daily.where}) SELECT visitor_key,SUM(events) AS events,
    COALESCE(SUM(CASE WHEN outcome='view' THEN events END),0) AS views,COUNT(DISTINCT session_key) AS sessions,
    COUNT(DISTINCT CASE WHEN outcome='view' THEN ${LOOK} END) AS series_views,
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
    model_id,model_label,run_utc,forecast_hour,valid_utc,detail_token,detail_label,view_context,
    COALESCE(view_mode,view_context) AS view_mode,image_source,load_ms,device_class,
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

// 이력 한 행으로 묶는 기준. 보기 방식마다 "한 번에 본 것"이 한 줄이 되도록 아래 값을 비운다.
// 기본: 리드·보조 선택만 다르면 한 줄. 모델비교: 모델도 합친다(모델별 분류 전환은 화면에서 고른 분류로 맞춘다).
// 종합분석: 산출물·분류도 합친다. 예측경향(같은 시점을 여러 cycle로 봄)과 분석장·편집일기도(슬라이더가
// 자료시각을 넘김)는 초기시각도 합치되, 날짜(KST)가 다르면 다른 줄이다.
const GROUP_COLUMNS=`CASE WHEN mode='trend' OR ${RUN_SLIDER} THEN day ELSE '' END AS g_day,
  CASE mode WHEN 'compare' THEN COALESCE(NULLIF(screen_category,''),region) WHEN 'overview' THEN '' ELSE region END AS g_region,
  CASE mode WHEN 'compare' THEN '' ELSE model_id END AS g_model,CASE mode WHEN 'overview' THEN '' ELSE product_id END AS g_product,
  CASE WHEN mode='trend' OR ${RUN_SLIDER} THEN '' ELSE run_utc END AS g_run`;
const PARTITION='visitor_key,menu,g_day,g_region,g_model,g_product,g_run,outcome,mode,device_class';

export async function groupedHistory(db,scope,cursor,limit=100){
  // 표에 나오지 않는 값(image_source)은 묶음 기준에서 뺀다. 묶음은 요약 테이블에서 만들고,
  // 원시 이벤트는 페이지에 나온 묶음의 목록(리드·모델·산출물·cycle)만 (브라우저, 시리즈) 인덱스로 읽는다.
  const {base,baseDaily,match}=scope.group;
  const args=[...baseDaily.args,...match.args];let after='';
  if(cursor){
    const match=/^(\d{13}):([0-9a-f-]{36})$/.exec(cursor);if(!match)throw new Error('Invalid cursor');
    after='WHERE occurred_at < ? OR (occurred_at = ? AND event_id < ?)';args.push(Number(match[1]),Number(match[1]),match[2]);
  }
  const latest=column=>`MAX(CASE WHEN rn=1 THEN ${column} END)`;
  const result=await db.prepare(`WITH keyed AS (SELECT *,${GROUP_COLUMNS} FROM
      (SELECT *,view_context AS mode FROM series_daily WHERE ${baseDaily.where})),
    ranked AS (SELECT *,ROW_NUMBER() OVER (PARTITION BY ${PARTITION} ORDER BY last_seen DESC,last_event_id DESC) AS rn FROM keyed),
    grouped AS (SELECT ${PARTITION},${latest('model_id')} AS model_id,${latest('model_label')} AS model_label,
      ${latest('region')} AS region,${latest('product_id')} AS product_id,${latest('product_label')} AS product_label,
      ${latest('run_utc')} AS run_utc,SUM(events) AS view_count,MIN(first_seen) AS first_seen,MAX(last_seen) AS occurred_at,
      ${latest('last_event_id')} AS event_id,${latest('last_received_at')} AS received_at,
      ${latest('last_connection')} AS connection_ciphertext,
      ${latest('detail_token')} AS detail_token,${latest('detail_label')} AS detail_label,
      json_group_array(DISTINCT series_key) AS series FROM ranked GROUP BY ${PARTITION}
      ${match.where?`HAVING MAX(${match.where})=1`:''})
    SELECT *,(SELECT nickname FROM visitor_aliases WHERE visitor_key=grouped.visitor_key) AS nickname
    FROM grouped ${after} ORDER BY occurred_at DESC,event_id DESC LIMIT ?`).bind(...args,limit+1).all();
  const rows=result.results.slice(0,limit);
  if(rows.length){
    const keys=PARTITION.split(',');
    const identity=row=>JSON.stringify(keys.map(key=>row[key]));
    const groups=new Map(rows.map(row=>[identity(row),row]));
    // 브라우저 x 시리즈 IN 목록으로 events_series 인덱스를 탄다. 목록은 JSON 하나로 넘겨 바인딩 한도(100개)와 무관하게 한 번에 읽는다.
    const visitors=JSON.stringify([...new Set(rows.map(row=>row.visitor_key))]);
    const series=JSON.stringify([...new Set(rows.flatMap(row=>JSON.parse(row.series)))]);
    const {results:events}=await db.prepare(`SELECT *,${GROUP_COLUMNS} FROM (SELECT visitor_key,menu,region,model_id,model_label,
        product_id,product_label,run_utc,outcome,device_class,COALESCE(view_mode,view_context) AS mode,screen_category,event_id,
        forecast_hour,valid_utc,occurred_at,detail_token,detail_label,${KST_DAY} AS day FROM events
      WHERE visitor_key IN (SELECT value FROM json_each(?)) AND series_key IN (SELECT value FROM json_each(?))
      AND ${base.where})`).bind(visitors,series,...base.args).all();
    const ordered=events.sort((a,b)=>a.occurred_at-b.occurred_at||(a.event_id<b.event_id?-1:a.event_id>b.event_id?1:0));
    rows.forEach(row=>{Object.assign(row,{forecasts:[],details:[],models:[],products:[],runs:[]});delete row.series;});
    const count=(list,id,extra)=>{
      const known=list.find(entry=>entry.id===id);
      if(known) known.views++; else list.push({id,views:1,...extra()});
    };
    for(const item of ordered){
      const row=groups.get(identity(item));
      if(!row) continue;// 같은 브라우저가 같은 시리즈를 다른 기기·보기 방식으로 본 다른 묶음
      const model_label=modelLabel(item.model_id,item.model_label);
      row.forecasts.push({hour:item.forecast_hour,valid_utc:item.valid_utc,occurred_at:item.occurred_at,run_utc:item.run_utc,
        model_id:item.model_id,detail_token:item.detail_token||'',detail_label:item.detail_label||''});
      count(row.models,item.model_id,()=>({label:model_label}));
      const productKey=`${item.region}:${item.product_id}`;
      count(row.products,productKey,()=>({product_id:item.product_id,label:item.product_label||item.product_id,
        region:item.region,category_label:categoryLabel(item.menu,item.region),details:[]}));
      const detail=item.detail_label||item.detail_token;
      const chosen=row.products.find(entry=>entry.id===productKey).details;
      if(detail&&!chosen.includes(detail)) chosen.push(detail);
      count(row.runs,item.run_utc,()=>({}));
      if(!item.detail_token) continue;
      const known=row.details.find(entry=>entry.token===item.detail_token);
      if(known){known.views++;known.label||=item.detail_label||'';}
      else row.details.push({token:item.detail_token,label:item.detail_label||'',views:1});
    }
    for(const row of rows){
      row.view_mode=row.mode;
      if(row.mode==='compare') row.region=row.g_region;
      for(const key of ['mode','g_day','g_region','g_model','g_product','g_run']) delete row[key];
    }
  }
  labelRows(rows);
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
    'detail_token','detail_label','run_utc','forecast_hour','valid_utc','view_context','view_mode','load_ms','nickname','device_class'];
  const cell=value=>{
    let str=String(value ?? '');
    if(/^[\s]*[=+@-]/.test(str)) str="'"+str;
    return '"'+str.replaceAll('"','""')+'"';
  };
  const value=(row,name)=>['occurred_at','received_at'].includes(name) && Number.isFinite(row[name]) ? new Date(row[name]).toISOString() : row[name];
  return '\ufeff'+[names.map(cell).join(','),...rows.map(row=>names.map(name=>cell(value(row,name))).join(','))].join('\r\n');
}
