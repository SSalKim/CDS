// 네 화면이 함께 쓰는 세는 기준. Worker가 준 요약 행(/admin/api/looks)만으로 계산하고 화면에는 손대지 않는다.
//
// 1번: 한 사람이 하루(KST)에 같은 그림(모델·대분류·분류·산출물·초기시각·보조 선택)을 본 것. 예측시간을 넘기거나 다시 열어도 1번이다.
//      분석장·편집일기도·레이더·태풍과 예측경향은 슬라이더가 초기시각을 넘기므로 초기시각이 달라도 1번이다.
//      날마다 따로 세므로 날짜·사람·모델 어느 쪽으로 더해도 합계가 같다.
// 사람: 이름을 붙인 브라우저는 이름이 같으면 한 사람, 이름이 없으면 브라우저 하나가 한 사람.
// 저절로 뜬 첫 화면: 메인을 열면 뜨는 그림에서 예측시간을 넘기지 않은 것. 고른 그림이 아니므로 횟수에서 뺀다.
globalThis.CDSReport=(()=>{
const DAY=86400000,KST=9*3600000;
const RUN_SLIDER=new Set(['edit','analysis','radar','typhoon']);
const OPENING={menu:'forecast',region:'asia',model_id:'kim_gdps',product_id:'gph500'};// app.js의 처음 값
const kst=stamp=>new Date(Number(stamp)+KST);
const dayOf=stamp=>kst(stamp).toISOString().slice(0,10);
const hourOf=stamp=>{const at=kst(stamp);return at.getUTCHours()+at.getUTCMinutes()/60;};
const addDays=(day,count)=>new Date(Date.parse(day+'T00:00:00Z')+count*DAY).toISOString().slice(0,10);
const daysBetween=(start,end)=>{const days=[];for(let day=start;day<=end&&days.length<400;day=addDays(day,1))days.push(day);return days;};

function expand(payload){
  const rows=[];
  for(const [day,visitor,list] of payload.days||[])for(const values of list){
    const row={day,visitor};
    payload.fields.forEach((name,index)=>{row[name]=values[index];});
    rows.push(row);
  }
  return rows;
}
// 자동 갱신은 오늘만 다시 읽으므로, 새로 읽은 날짜만 갈아 끼운다.
function replaceDays(rows,payload){
  const {start,end}=payload.range;
  return [...rows.filter(row=>row.day<start||row.day>end),...expand(payload)];
}

function people(aliases){
  const known=new Map((aliases||[]).map(item=>[item.visitor_key,item]));
  return visitor=>{
    const alias=known.get(visitor),name=alias?.nickname||'';
    return {id:name?'name:'+name:visitor,name:name||'이름 없음 '+visitor.slice(0,6),named:Boolean(name),mine:Boolean(alias?.mine)};
  };
}
const isOpening=row=>row.mode==='single'&&row.max_lead===0&&Object.entries(OPENING).every(([key,value])=>row[key]===value);
const slides=row=>RUN_SLIDER.has(row.menu)||row.mode==='trend';
const chartKey=row=>slides(row)
  ?[row.menu,row.region,row.model_id,row.product_id,row.detail_token].join('|')
  :[row.menu,row.region,row.model_id,row.product_id,row.detail_token,row.run_utc].join('|');

const FIELDS=['menu','region','model_id','model_label','product_id','product_label','detail_token','detail_label','run_utc'];
function merge(map,key,row,extra){
  let look=map.get(key);
  if(!look){
    look={...extra,...Object.fromEntries(FIELDS.map(name=>[name,row[name]])),mode:row.mode,first:row.first_seen,last:row.last_seen,lead:null,events:0,opening:true,runs:new Set()};
    map.set(key,look);
  }
  if(row.first_seen<look.first){look.first=row.first_seen;look.mode=row.mode;}
  look.last=Math.max(look.last,row.last_seen);
  if(row.max_lead!==null&&(look.lead===null||row.max_lead>look.lead))look.lead=row.max_lead;
  if(row.detail_label)look.detail_label=row.detail_label;
  look.events+=row.events;look.runs.add(row.run_utc);
  look.opening&&=isOpening(row);
  return look;
}

// 기간과 '나 빼고 보기'를 적용한 조회(looks), 방문(visits), 못 띄운 그림(missing), 저절로 뜬 첫 화면(openings).
function build(rows,{start,end,aliases,excludeMine=false}){
  const who=people(aliases),names=new Map(),looks=new Map(),missing=new Map(),visits=new Map();
  for(const row of rows){
    if(row.day<start||row.day>end)continue;
    const person=who(row.visitor);
    if(excludeMine&&person.mine)continue;
    const known=names.get(person.id)||{...person,visitors:new Set(),devices:new Set()};
    known.visitors.add(row.visitor);known.devices.add(row.device);names.set(person.id,known);
    const key=[person.id,row.day,chartKey(row)].join('|'),base={person:person.id,day:row.day};
    if(row.outcome==='missing'){merge(missing,key,row,base);continue;}
    merge(looks,key,row,base);
    const visitKey=row.visitor+row.session;
    const visit=visits.get(visitKey)||{key:visitKey,person:person.id,start:row.first_seen,end:row.last_seen,items:new Map()};
    visit.start=Math.min(visit.start,row.first_seen);visit.end=Math.max(visit.end,row.last_seen);
    merge(visit.items,chartKey(row)+'|'+row.mode,row,base);
    visits.set(visitKey,visit);
  }
  const all=[...looks.values()];
  return {start,end,people:names,looks:all.filter(look=>!look.opening),openings:all.filter(look=>look.opening).length,missing:[...missing.values()],
    visits:[...visits.values()].map(visit=>({...visit,day:dayOf(visit.start),items:[...visit.items.values()].sort((a,b)=>a.first-b.first)})).sort((a,b)=>a.start-b.start)};
}

function count(items,key){
  const totals=new Map();
  for(const item of items){const id=key(item);if(id!==undefined&&id!==null)totals.set(id,(totals.get(id)||0)+1);}
  return [...totals].sort((a,b)=>b[1]-a[1]||String(a[0]).localeCompare(String(b[0])));
}
const persons=items=>new Set(items.map(item=>item.person)).size;
const chartOf=look=>[look.menu,look.region,look.product_id].join('|');

// 많이 연 그림: 산출물마다 한 줄, 많이 본 모델 순서를 함께.
function topCharts(looks,limit=10){
  return count(looks,chartOf).slice(0,limit).map(([key,total])=>{
    const rows=looks.filter(look=>chartOf(look)===key),{menu,region,product_id,product_label}=rows.at(-1);
    return {menu,region,product_id,product_label,total,people:persons(rows),models:count(rows,look=>look.model_id).map(([id])=>id)};
  });
}
// 두 시간 창 가운데 가장 많이 본 때.
function busiest(looks){
  const hours=Array(24).fill(0);for(const look of looks)hours[Math.floor(hourOf(look.first))]++;
  let best=0;for(let hour=1;hour<23;hour++)if(hours[hour]+hours[hour+1]>hours[best]+hours[best+1])best=hour;
  return {hours,from:best,to:best+2,total:hours[best]+hours[best+1]};
}
// 예측시간이 있는 조회 가운데 그보다 먼 예보까지 본 비율(0일은 전부).
function reach(looks,maximum=15){
  const leads=looks.filter(look=>look.lead!==null&&look.menu==='forecast').map(look=>look.lead);
  return {total:leads.length,share:Array.from({length:maximum+1},(_,day)=>leads.length?leads.filter(lead=>lead>=day*24).length/leads.length:0)};
}
const isSub=look=>['06','18'].includes(String(look.run_utc).slice(11,13));

// 생산표: 만드는 산출물 x 모델. 표에 못 들어간 조회는 전부 '다른 화면'으로 가므로 두 합은 언제나 전체와 같다.
function matrix(report,production){
  const columns=new Set(production.MODELS.map(model=>model.id)),cells=new Map(),others=new Map(),regions=production.REGIONS.map(region=>({...region,extra:[]}));
  const key=(model,region,product)=>[model,region,product].join('|');
  for(const look of report.looks){
    const region=look.menu==='forecast'&&columns.has(look.model_id)?regions.find(item=>item.id===look.region):null;
    if(!region){
      const id=[look.menu,look.region].join('|'),other=others.get(id)||{menu:look.menu,region:look.region,looks:[]};
      other.looks.push(look);others.set(id,other);continue;
    }
    if(![...region.products,...region.extra].some(([id])=>id===look.product_id))region.extra.push([look.product_id,look.product_label]);
    const id=key(look.model_id,look.region,look.product_id),cell=cells.get(id)||{total:0,people:new Set(),grids:new Map()};
    cell.total++;cell.people.add(look.person);
    if(look.detail_label)cell.grids.set(look.detail_label,(cell.grids.get(look.detail_label)||0)+1);
    cells.set(id,cell);
  }
  const unseen=[];let made=0;
  for(const region of regions)for(const [product,label] of region.products)for(const model of production.MODELS){
    const month=30*production.daily(model.id,region.id,product,report.end).reduce((sum,value)=>sum+value,0);
    made+=month;
    if(month&&!cells.has(key(model.id,region.id,product)))unseen.push({model:model.id,region:region.id,product,label,month});
  }
  return {regions,cell:(model,region,product)=>cells.get(key(model,region,product)),made,unseen,
    unseenMonth:unseen.reduce((sum,item)=>sum+item.month,0),
    others:[...others.values()].map(item=>({menu:item.menu,region:item.region,total:item.looks.length,people:persons(item.looks)})).sort((a,b)=>b.total-a.total)};
}
function monthly(production,day,pick=([main,sub])=>main+sub,only=()=>true){
  let total=0;
  for(const model of production.MODELS)if(only(model.id))for(const region of production.REGIONS)for(const [product] of region.products)
    total+=30*pick(production.daily(model.id,region.id,product,day),model.id);
  return total;
}
// 보조 선택(지점·고도·0.1°/0.25°): 산출물마다 많이 고른 순서.
function selections(looks){
  return count(looks.filter(look=>look.detail_token),chartOf).map(([key,total])=>{
    const rows=looks.filter(look=>look.detail_token&&chartOf(look)===key),{menu,region,product_id,product_label}=rows.at(-1);
    return {menu,region,product_id,product_label,total,options:count(rows,look=>look.detail_token).map(([token,views])=>({token,views,label:rows.findLast(look=>look.detail_token===token&&look.detail_label)?.detail_label||token}))};
  });
}
return {DAY,OPENING,dayOf,hourOf,addDays,daysBetween,expand,replaceDays,people,build,count,persons,topCharts,busiest,reach,isSub,matrix,monthly,selections};
})();
