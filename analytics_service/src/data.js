export const RETENTION_DAYS=90;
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

// detail_label은 0003 이후에 추가됐다. DB마다 한 번만 추가해 배포 순서와 관계없이 수집이 깨지지 않게 한다.
const schemaReady=new WeakMap();
export function ensureSchema(db){
  if(!schemaReady.has(db)) schemaReady.set(db,(async()=>{
    const info=await db.prepare('PRAGMA table_info(events)').all();
    if(info.results.some(column=>column.name==='detail_label')) return;
    try{await db.prepare('ALTER TABLE events ADD COLUMN detail_label TEXT').run();}
    catch(error){if(!/duplicate column/i.test(String(error?.message||error))) throw error;}
    // 이후 `wrangler d1 migrations apply`가 같은 작업을 반복하지 않도록 0004 마이그레이션을 적용됨으로 표시한다.
    try{await db.prepare("INSERT OR IGNORE INTO d1_migrations (name) VALUES ('0004_detail_label.sql')").run();}catch{}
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
  const clauses=['occurred_at >= ?','occurred_at < ?'];
  const args=[from,to];
  for(const key of ['model_id','region','menu','product_id','visitor_key']){
    const value=url.searchParams.get(key);
    if(!value) continue;
    if(key==='visitor_key' ? !/^[0-9a-f]{64}$/.test(value) : !/^[a-z0-9_-]{1,60}$/i.test(value)) throw new Error('Invalid filter');
    clauses.push(`${key} = ?`);
    args.push(value);
  }
  return {where:clauses.join(' AND '),args,start,end};
}

const columns=['event_id','occurred_at','received_at','visitor_key','session_key','series_key','outcome','menu',
  'region','product_id','product_label','model_id','model_label','run_utc','forecast_hour','valid_utc','detail_token',
  'view_context','image_source','loaded_count','expected_count','load_ms','device_class','connection_ciphertext','detail_label'];

export function insert(db,event){
  return db.prepare(`INSERT INTO events (${columns.join(',')}) VALUES (${columns.map(()=>'?').join(',')})
    ON CONFLICT(event_id) DO NOTHING`).bind(...columns.map(key=>event[key] ?? null));
}

// 선택 기간을 두 번만 훑는다: 일별 합계, 그리고 브라우저+시리즈 묶음 하나로
// 전체 고유 수, 산출물 TOP, 보조 선택 TOP을 함께 계산한다(예전에는 다섯 번).
export async function statistics(db,scope){
  const cte=`WITH filtered AS (SELECT * FROM events WHERE ${scope.where})`;
  const query=sql=>db.prepare(`${cte} ${sql}`).bind(...scope.args);
  const [dailyResult,groupResult]=await db.batch([
    query(`SELECT strftime('%Y-%m-%d',occurred_at/1000,'unixepoch','+9 hours') AS day,
      COUNT(CASE WHEN outcome='view' THEN 1 END) AS views,
      COUNT(DISTINCT CASE WHEN outcome='view' THEN visitor_key END) AS users,
      COUNT(CASE WHEN outcome='missing' THEN 1 END) AS missing,
      COUNT(CASE WHEN outcome='view' AND view_context='compare' THEN 1 END) AS compare_views,
      SUM(CASE WHEN outcome='view' THEN load_ms END) AS load_sum,
      COUNT(CASE WHEN outcome='view' THEN load_ms END) AS load_count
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
  const result=await db.prepare(`WITH ranked AS (
    SELECT *,ROW_NUMBER() OVER (PARTITION BY visitor_key ORDER BY occurred_at DESC,event_id DESC) AS rn
    FROM events WHERE ${scope.where}) SELECT visitor_key,COUNT(*) AS events,
    COUNT(CASE WHEN outcome='view' THEN 1 END) AS views,COUNT(DISTINCT session_key) AS sessions,
    COUNT(DISTINCT CASE WHEN outcome='view' THEN series_key END) AS series_views,
    MIN(occurred_at) AS first_seen,MAX(occurred_at) AS last_seen,
    MAX(CASE WHEN rn=1 THEN connection_ciphertext END) AS connection_ciphertext,
    MAX(CASE WHEN rn=1 THEN received_at END) AS received_at,
    MAX(CASE WHEN rn=1 THEN device_class END) AS device_class,
    (SELECT nickname FROM visitor_aliases WHERE visitor_key=ranked.visitor_key) AS nickname FROM ranked
    GROUP BY visitor_key ORDER BY last_seen DESC,visitor_key LIMIT 100`).bind(...scope.args).all();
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
  const partition='visitor_key,menu,region,model_id,product_id,run_utc,outcome,view_context,device_class';
  const cte=`WITH filtered AS (SELECT * FROM events WHERE ${scope.where}), ranked AS
    (SELECT *,ROW_NUMBER() OVER (PARTITION BY ${partition} ORDER BY occurred_at DESC,event_id DESC) AS rn,
    COUNT(*) OVER (PARTITION BY ${partition}) AS view_count,
    MIN(occurred_at) OVER (PARTITION BY ${partition}) AS first_seen FROM filtered)`;
  const args=[...scope.args];let after='';
  if(cursor){
    const match=/^(\d{13}):([0-9a-f-]{36})$/.exec(cursor);if(!match)throw new Error('Invalid cursor');
    after=' AND (occurred_at < ? OR (occurred_at = ? AND event_id < ?))';args.push(Number(match[1]),Number(match[1]),match[2]);
  }
  const result=await db.prepare(`${cte} SELECT *,
    (SELECT nickname FROM visitor_aliases WHERE visitor_key=ranked.visitor_key) AS nickname
    FROM ranked WHERE rn=1 ${after} ORDER BY occurred_at DESC,event_id DESC LIMIT ?`).bind(...args,limit+1).all();
  const rows=labelRows(result.results.slice(0,limit));
  // 페이지에 나온 묶음의 리드 목록을 순서대로 모두 가져온다. 원시 이벤트 경계에서 묶음을 자르지 않는다.
  if(rows.length){
    const keys=partition.split(',');
    const queries=[];
    // 페이지에 나온 브라우저의 이벤트를 묶음들의 첫 조회~마지막 조회 구간에서 한 번만 읽고 묶음은 여기서 가른다.
    // (visitor_key, occurred_at) 인덱스를 타므로 읽는 행은 그 구간의 해당 브라우저 이벤트뿐이다. 예전에는 묶음 8개를
    // OR로 묶은 쿼리를 페이지마다 13번 보냈고, OR 항마다 같은 브라우저의 이벤트를 다시 읽어 2026-12-03 하루 D1
    // 무료 한도(500만 행)를 넘겼다. 필터 값 최대 7개 + 구간 2개 + 브라우저 91개가 바인딩 한도 100개 안에 든다.
    const visitors=[...new Set(rows.map(row=>row.visitor_key))];
    const from=Math.min(...rows.map(row=>row.first_seen)),to=Math.max(...rows.map(row=>row.occurred_at));
    for(let index=0;index<visitors.length;index+=91){
      const batch=visitors.slice(index,index+91);
      queries.push(db.prepare(`SELECT ${partition},forecast_hour,valid_utc,occurred_at,detail_token,detail_label FROM events
        WHERE ${scope.where} AND visitor_key IN (${batch.map(()=>'?').join(',')}) AND occurred_at >= ? AND occurred_at <= ?
        ORDER BY occurred_at,event_id`).bind(...scope.args,...batch,from,to));
    }
    const details=await db.batch(queries);
    const identity=row=>JSON.stringify(keys.map(key=>row[key]));
    const groups=new Map(rows.map(row=>[identity(row),row]));
    rows.forEach(row=>{row.forecasts=[];row.details=[];delete row.rn;});
    for(const detail of details)for(const item of detail.results){
      const row=groups.get(identity(item));
      if(!row) continue;// 같은 브라우저의 다른 페이지 묶음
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
