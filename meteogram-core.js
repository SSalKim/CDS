/* Meteogram 순수 계산 모듈: 격자·DEM 파일 해석, 기상청 지점 격자 선택 규칙, 강수 구간 합산, 샘플 자료.
   생산 저장소(SSalKim/CDS-Public-Charts) public_charts/meteogram/grid.py, dem.py와 같은 형식·규칙을 따른다.
   브라우저(window.MeteogramCore)와 node 테스트(module.exports)에서 함께 쓴다. */
(function(global){
'use strict';

const GRID_MAGIC='CDSMGRD1';
const DEM_MAGIC='CDSMDEM1';
const GRID_FORMAT=1;
const EARTH_RADIUS_KM=6371.0;
const DEFAULT_TIE_M=50;
const BOX={south:33.0,north:38.7,west:124.5,east:132.0};
const FIELDS=[
{name:'t2m',unit:'degC',scale:0.01},
{name:'td2m',unit:'degC',scale:0.01},
{name:'u10',unit:'m/s',scale:0.01},
{name:'v10',unit:'m/s',scale:0.01},
{name:'mslp',unit:'hPa',scale:0.1},
{name:'precip',unit:'mm',scale:0.01},
// 2 m 최고·최저기온(12-18): 리드에서 끝나고 헤더 extreme_start[리드]에서 시작하는 모델 자체 구간값. 없을 수 있다.
{name:'tmax',unit:'degC',scale:0.01,optional:true},
{name:'tmin',unit:'degC',scale:0.01,optional:true},
// 등압면(12-19 주간예보가이던스): 수집기가 내는 모델만 있다. 이름은 grid.py FIELDS와 같아야 한다.
{name:'t925',unit:'degC',scale:0.01,optional:true},
{name:'u925',unit:'m/s',scale:0.01,optional:true},
{name:'v925',unit:'m/s',scale:0.01,optional:true},
{name:'t850',unit:'degC',scale:0.01,optional:true},
{name:'u850',unit:'m/s',scale:0.01,optional:true},
{name:'v850',unit:'m/s',scale:0.01,optional:true},
{name:'t700',unit:'degC',scale:0.01,optional:true},
{name:'z500',unit:'gpm',scale:1,optional:true}
];
// 12-18 이전 격자 파일은 앞의 6개 요소만 있다(최고·최저 없음).
const LEGACY_FIELD_COUNT=6;
const HOUR_MS=3600*1000;
// 표준대기 기온감률(K/m). 고도 보정 켜기에서만 쓴다(기본 표출은 보정 없음).
const LAPSE_RATE=0.0065;

function bytesOf(buffer){
if(buffer instanceof Uint8Array) return buffer;
if(ArrayBuffer.isView(buffer)) return new Uint8Array(buffer.buffer,buffer.byteOffset,buffer.byteLength);
return new Uint8Array(buffer);
}

function ascii(bytes,start,end){
let text='';
for(let k=start;k<end;k++) text+=String.fromCharCode(bytes[k]);
return text;
}

/* 파일 앞부분(prefix)에서 JSON 헤더를 읽는다. 헤더가 prefix보다 길면 {need}로 필요한 바이트 수를 알린다. */
function parseFileHeader(prefix,magic){
const bytes=bytesOf(prefix);
if(bytes.length<12) return {need:12};
if(ascii(bytes,0,8)!==magic) throw new Error('파일 형식이 다릅니다 ('+magic+')');
const length=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength).getUint32(8,true);
const end=12+length;
if(bytes.length<end) return {need:end};
const header=JSON.parse(new TextDecoder('utf-8').decode(bytes.subarray(12,end)));
return {header,dataOffset:Math.ceil(end/8)*8};
}

function parseGridHeader(prefix){
const result=parseFileHeader(prefix,GRID_MAGIC);
if(result.header){
if(result.header.format!==GRID_FORMAT) throw new Error('지원하지 않는 격자 파일 형식');
// 앞 6개 필수 요소는 순서까지 같아야 하고, 그 뒤는 알려진 선택 요소만(일부여도 된다).
const names=(result.header.fields||[]).map(field=>field.name);
const required=FIELDS.slice(0,LEGACY_FIELD_COUNT).map(field=>field.name);
const optional=new Set(FIELDS.slice(LEGACY_FIELD_COUNT).map(field=>field.name));
const rest=names.slice(LEGACY_FIELD_COUNT);
if(names.slice(0,LEGACY_FIELD_COUNT).join(',')!==required.join(',') || rest.some(name=>!optional.has(name)) || new Set(rest).size!==rest.length){
throw new Error('격자 파일 요소가 바뀌었습니다');
}
}
return result;
}

function parseDemHeader(prefix){
return parseFileHeader(prefix,DEM_MAGIC);
}

/* Python bisect.bisect_right / numpy searchsorted(side='right') */
function bisectRight(values,x){
let lo=0,hi=values.length;
while(lo<hi){
const mid=(lo+hi)>>1;
if(x<values[mid]) hi=mid; else lo=mid+1;
}
return lo;
}

function distanceKm(lat1,lon1,lat2,lon2){
const rad=Math.PI/180;
const p1=lat1*rad,p2=lat2*rad,dp=(lat2-lat1)*rad,dl=(lon2-lon1)*rad;
const a=Math.sin(dp/2)**2+Math.cos(p1)*Math.cos(p2)*Math.sin(dl/2)**2;
return 2*EARTH_RADIUS_KM*Math.asin(Math.min(1,Math.sqrt(a)));
}

function insideGrid(header,lat,lon){
const la=header.lat,lo=header.lon;
return la[0]<=lat && lat<=la[la.length-1] && lo[0]<=lon && lon<=lo[lo.length-1];
}

/* 기상청 지점일기도 기준(grid.py select_point와 동일):
   둘러싼 4개 격자 중 육지만 후보로 두고 |모델 지형 - 지점 고도|가 가장 작은 격자를 고른다.
   최소 고도차에서 tieM 안이면 같다고 보고 가장 가까운 격자를 고른다. 모두 바다면 가장 가까운 격자. */
function selectPoint(header,lat,lon,elevation,tieM){
const latitude=header.lat,longitude=header.lon;
const nx=longitude.length;
const tie=Number.isFinite(tieM)?tieM:(Number.isFinite(header.tie_tolerance_m)?header.tie_tolerance_m:DEFAULT_TIE_M);
if(!insideGrid(header,lat,lon)) throw new Error('격자 영역 밖입니다');
const j0=Math.min(Math.max(bisectRight(latitude,lat)-1,0),latitude.length-2);
const i0=Math.min(Math.max(bisectRight(longitude,lon)-1,0),nx-2);
const candidates=[];
for(const j of [j0,j0+1]){
for(const i of [i0,i0+1]){
candidates.push({j,i,distance_km:distanceKm(lat,lon,latitude[j],longitude[i]),
terrain_m:Number(header.terrain[j*nx+i]),land:Number(header.land[j*nx+i])>=0.5});
}
}
let pool=candidates.filter(item=>item.land);
let rule;
const hasElevation=elevation!==null && elevation!==undefined && elevation!=='' && Number.isFinite(Number(elevation));
if(pool.length && hasElevation){
pool.forEach(item=>{item.elevation_diff_m=Math.abs(item.terrain_m-Number(elevation));});
const best=Math.min(...pool.map(item=>item.elevation_diff_m));
pool=pool.filter(item=>item.elevation_diff_m-best<=tie);
rule='land_min_elevation_diff';
}
else if(pool.length){
rule='land_nearest';
}
else{
pool=candidates;
rule='all_sea_nearest';
}
pool.sort((a,b)=>a.distance_km-b.distance_km || a.j-b.j || a.i-b.i);
const chosen=pool[0];
return {j:chosen.j,i:chosen.i,rule,
lat:round(latitude[chosen.j],4),lon:round(longitude[chosen.i],4),
terrain_m:round(chosen.terrain_m,1),land:chosen.land,distance_km:round(chosen.distance_km,2),
candidates};
}

function round(value,digits){
const factor=10**digits;
return Math.round(value*factor)/factor;
}

function pointRange(header,dataOffset,j,i){
const start=dataOffset+(j*header.lon.length+i)*header.point_bytes;
return {start,end:start+header.point_bytes-1};
}

/* 격자점 하나의 int16[fields][leads] 기록 -> {field:[값 또는 null]} */
function decodePoint(buffer,header){
const bytes=bytesOf(buffer);
const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
const leads=header.leads.length;
const missing=Number.isFinite(header.missing)?header.missing:-32768;
const result={};
header.fields.forEach((field,f)=>{
const digits=Math.max(0,-Math.floor(Math.log10(field.scale)));
const values=new Array(leads);
for(let k=0;k<leads;k++){
const raw=view.getInt16((f*leads+k)*2,true);
values[k]=raw===missing?null:round(raw*field.scale,digits);
}
result[field.name]=values;
});
return result;
}

/* 모델마다 최근 사이클의 +0h 값을 모은 파일(생산 meteogram/analysis.py, 12-30 사용자: 지난 날짜 채우기).
   형식은 격자 파일과 같고 리드 자리에 사이클이 있다. 지형이 없으므로 격자점은 사이클 파일에서 고른 위경도로 찾는다. */
function parseAnalysisHeader(prefix){
const result=parseFileHeader(prefix,GRID_MAGIC);
if(result.header && (result.header.format!==GRID_FORMAT || !Array.isArray(result.header.cycles))) throw new Error('지원하지 않는 초기장 파일 형식');
return result;
}

/* 그 위경도의 격자점 바이트 범위. 격자가 달라 같은 점이 없으면 null. */
function analysisRange(header,dataOffset,lat,lon){
const near=(axis,value)=>axis.findIndex(item=>Math.abs(item-value)<2e-3);
const j=near(header.lat,lat),i=near(header.lon,lon);
return j<0 || i<0?null:pointRange(header,dataOffset,j,i);
}

/* 격자점 기록 -> cycle보다 앞선 초기장만 {leads:[음수 리드], values}. hours보다 오래된 것은 뺀다. */
function analysesBefore(buffer,header,cycle,hours){
const all=decodePoint(buffer,{...header,leads:header.cycles}),base=cycleTime(cycle);
const lead=k=>(cycleTime(header.cycles[k])-base)/3600000;
const keep=header.cycles.map((other,k)=>k).filter(k=>lead(k)<0 && lead(k)>=-hours);
return {leads:keep.map(lead),values:Object.fromEntries(Object.entries(all).map(([name,list])=>[name,keep.map(k=>list[k])]))};
}

/* WeatherNext 3 격자 파일 뒤에는 0.05° 관측소용 기온·이슬점이 이어진다(생산 weathernext.py grid_file).
   가장 가까운 점의 바이트 범위와, decodePoint에 넘길 헤더를 돌려준다. 이 구역이 없는 이전 파일은 null. */
function stationHeadPoint(header,dataOffset,lat,lon){
const head=header.station_head;
if(!head || !Array.isArray(head.lat) || !Array.isArray(head.lon)) return null;
const nearest=(axis,value)=>axis.reduce((best,item,k)=>Math.abs(item-value)<Math.abs(axis[best]-value)?k:best,0);
const j=nearest(head.lat,lat),i=nearest(head.lon,lon);
const fields=head.fields.map(name=>header.fields.find(field=>field.name===name));
const bytes=fields.length*header.leads.length*2;
const start=dataOffset+header.lat.length*header.lon.length*header.point_bytes+(j*head.lon.length+i)*bytes;
return {lat:head.lat[j],lon:head.lon[i],start,end:start+bytes-1,header:{...header,fields}};
}

/* 전 지점 정시 관측 파일(생산 meteogram/station_obs.py): 지점마다 int16[요소][시각]이 이어져 있어 한 지점만 읽는다. */
const OBS_MAGIC='CDSMOBS1';
function parseObsHeader(prefix){
const result=parseFileHeader(prefix,OBS_MAGIC);
if(result.header && result.header.format!==1) throw new Error('지원하지 않는 관측 파일 형식');
return result;
}

function obsRange(header,dataOffset,stn){
const k=header.stations.indexOf(Number(stn));
return k<0?null:{start:dataOffset+k*header.station_bytes,end:dataOffset+(k+1)*header.station_bytes-1};
}

/* 한 지점의 기록 -> obsSeries와 같은 모양. from(ms)이 든 UTC 날짜부터. 기상청이 품질관리(MQC)로 가린 값은 withheld_below 아래의 수로 들어 있고 빈 값이 된다.
   이슬점은 기온과 습도에서 거꾸로 셈한다. 적설은 실제 0 cm와 모르는 값이 구분되어 있다(snowKnown). */
function decodeObs(buffer,header,from){
const bytes=bytesOf(buffer),view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
const first=cycleTime(header.start),day=24*HOUR_MS,rows=[];
const columns=Object.fromEntries(header.fields.map((field,f)=>[field.name,Array.from({length:header.hours},(_,k)=>{
const raw=view.getInt16((f*header.hours+k)*2,true);
return raw<header.withheld_below?null:round(raw*field.scale,2);
})]));
for(let k=0;k<header.hours;k++){
if(first+k*HOUR_MS>=Math.floor(from/day)*day && header.fields.some(field=>columns[field.name][k]!==null)) rows.push(k);
}
const get=name=>rows.map(k=>columns[name][k]);
const ta=get('ta'),hm=get('hm'),ws=get('ws'),wd=get('wd'),rad=Math.PI/180;
const wind=part=>ws.map((speed,k)=>speed===0?0:speed===null || wd[k]===null?null:-speed*part(wd[k]*rad));
return {times:rows.map(k=>first+k*HOUR_MS),t2m:ta,rh:hm,td2m:ta.map((t,k)=>dewpoint(t,hm[k])),mslp:get('ps'),rn:null,rnd:get('rnd'),sdt:get('sd'),snowKnown:true,
u10:wind(Math.sin),v10:wind(Math.cos)};
}

/* 고층관측(존데, 생산 meteogram/sondes.py, 12-31 사용자)을 하는 지점: 지상·방재 지점번호 → 존데 번호. 885 한남은 태풍센터(47186)의 관측이다. */
const SONDES={102:'102',104:'104',135:'135',138:'138',155:'155',169:'169',885:'186',230:'230',269:'269'};
const SONDE_VALUES={925:['t925','','u925','v925'],850:['t850','','u850','v850'],700:['t700','','',''],500:['','z500','','']};

/* 관측(decodeObs·obsSeries의 결과)에 그 지점의 고층관측을 붙인다. 정시자료에 없는 시각이면 그 시각을 끼워 넣는다.
   검증이 틀린 관측으로 본 값(faults)은 뺀다: mass는 기온·고도 전체, 숫자는 그 기압의 바람. */
function withSondes(obs,file,stn,from){
const id=SONDES[Number(stn)],rows=file&&file.stations&&file.stations[id]||{};
const found=new Map(Object.entries(rows).map(([hour,levels])=>[cycleTime(hour),{levels,wrong:file.faults&&file.faults[hour]&&file.faults[hour][id]||[]}]).filter(([time])=>time>=from));
if(!found.size) return obs;
const times=[...new Set([...obs.times,...found.keys()])].sort((a,b)=>a-b),old=new Map(obs.times.map((time,k)=>[time,k]));
const out={...obs,times,aloft:{}};
Object.entries(obs).forEach(([name,list])=>{if(name!=='times' && Array.isArray(list)) out[name]=times.map(time=>old.has(time)?list[old.get(time)]:null);});
Object.entries(SONDE_VALUES).forEach(([level,names])=>names.forEach((name,n)=>{
if(!name) return;
out.aloft[name]=times.map(time=>{
const ascent=found.get(time),values=ascent&&ascent.levels[level];
if(!values || ascent.wrong.includes(n<2?'mass':level)) return null;
return Number.isFinite(values[n])?values[n]:null;
});
}));
return out;
}

function demOffset(header,dataOffset,lat,lon){
const r=Math.floor((lat-header.south)/header.step_deg);
const c=Math.floor((lon-header.west)/header.step_deg);
if(r<0 || r>=header.nlat || c<0 || c>=header.nlon) return null;
return dataOffset+(r*header.nlon+c)*2;
}

function readInt16(buffer){
const bytes=bytesOf(buffer);
return new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength).getInt16(0,true);
}

function insideBox(lat,lon,box){
const b=box||BOX;
return Number.isFinite(lat) && Number.isFinite(lon) && b.south<=lat && lat<=b.north && b.west<=lon && lon<=b.east;
}

/* 2 m 기온 고도 보정값(°C): 모델 격자가 지점보다 높으면 +. 고도를 모르면 null. */
function heightCorrection(terrainM,elevationM){
if(terrainM===null || terrainM===undefined || elevationM===null || elevationM===undefined || elevationM==='') return null;
const terrain=Number(terrainM),elevation=Number(elevationM);
if(!Number.isFinite(terrain) || !Number.isFinite(elevation)) return null;
return (terrain-elevation)*LAPSE_RATE;
}

/* 보정한 기온과, 보정한 기온을 넘지 않게 한 이슬점. 원래 값이 없으면 null. */
function correctedPair(t,td,correction){
if(!correction) return {t,td};
const temp=t===null || t===undefined?null:t+correction;
const dew=td===null || td===undefined?null:(temp===null?td:Math.min(td,temp));
return {t:temp,td:dew};
}

/* 아침최저·낮최고(periodExtremes 결과)를 같은 값만큼 옮긴다. */
function shiftPeriods(periods,correction){
if(!correction) return periods;
const move=item=>item?{...item,value:item.value+correction}:item;
return periods.map(day=>({...day,min:move(day.min),max:move(day.max)}));
}

/* 기온·이슬점(°C)으로 상대습도(%, 물 위 포화, Magnus 식 Alduchov-Eskridge 계수). 100 %를 넘지 않게 자른다. */
function relativeHumidity(t,td){
if(t===null || td===null || t===undefined || td===undefined || !Number.isFinite(t) || !Number.isFinite(td)) return null;
const es=x=>Math.exp(17.625*x/(x+243.04));
return Math.max(0,Math.min(100,100*es(td)/es(t)));
}

/* 기온(°C)과 상대습도(%)의 이슬점. relativeHumidity를 거꾸로 푼 것. */
function dewpoint(t,rh){
if(!Number.isFinite(t) || !Number.isFinite(rh) || t===null || rh===null || rh<=0) return null;
const x=Math.log(rh/100)+17.625*t/(t+243.04);
return 243.04*x/(17.625-x);
}

/* 지상 습구온도(°C, 12-21 사용자): 건구 t·이슬점 td(°C)와 지점 기압 p(hPa)로 건습계 식
   e(td) = es(tw) - 6.6e-4·(1+1.15e-3·tw)·p·(t-tw)를 이분법으로 푼다(Magnus 포화수증기압). */
function wetBulb(t,td,p){
if(![t,td,p].every(Number.isFinite)) return null;
const es=x=>6.112*Math.exp(17.67*x/(x+243.5));
const dew=Math.min(td,t);
const e=es(dew);
const f=tw=>es(tw)-6.6e-4*(1+1.15e-3*tw)*p*(t-tw)-e;
let lo=dew-0.5,hi=t;
if(f(lo)>0) return round(dew,2);
for(let n=0;n<40;n++){
const mid=(lo+hi)/2;
if(f(mid)>0) hi=mid; else lo=mid;
}
return (lo+hi)/2;
}

/* 해면기압(hPa)·기온(°C)·고도(m)로 지점 기압(hPa): 표준 감률 0.0065 K/m의 정역학 식. 고도를 모르면 해면기압 그대로. */
function stationPressure(mslp,t,z){
if(!Number.isFinite(mslp)) return null;
if(!Number.isFinite(z) || !Number.isFinite(t)) return mslp;
return mslp*Math.pow(1-0.0065*z/(t+0.0065*z+273.15),5.257);
}

// 기상청 일기도처럼 표출 구간 강수를 그대로 넣는 적설(12-22 사용자, 기상청 답변 전까지). 생산 저장소
// public_charts/policy.py의 같은 이름 상수와 함께 바꾼다: 되돌릴 때는 END에 옛 방식으로 돌아갈 첫 사이클을 적는다.
const KMA_SNOW_WINDOW_CUTOVER='2026122212';
const KMA_SNOW_WINDOW_END=null;

function kmaSnowWindow(cycle){
return !!cycle && cycle>=KMA_SNOW_WINDOW_CUTOVER && (KMA_SNOW_WINDOW_END===null || cycle<KMA_SNOW_WINDOW_END);
}

/* 적설(cm) 창 목록(12-21 사용자: 6H적설·누적적설). 일기도와 같은 기상청 매뉴얼 SR 식(생산 저장소
   public_charts/diagnostics.py snow_ratio, 자연로그)을 일기도와 같은 구간에 쓴다. 일기도의 SR 계산 방식이 바뀌면 여기도 함께 바꾼다.
   - KMA_SNOW_WINDOW_CUTOVER 사이클부터: 84h까지 3시간, 96h까지 6시간, 그 뒤 12시간 창의 강수를 그대로 넣는다.
   - 그 전 사이클: 3시간 창(리드 간격이 6시간이면 6시간 창)의 강수를 3시간 강도로 환산해 넣는다.
   창의 강수는 창 안 리드 강수의 합, 기온·습도·850 hPa 기온은 창 끝 값(850 hPa는 리드 사이 시간 선형 보간,
   고층이 +6h나 +12h부터인 WeatherNext 3은 그 전 창에 첫 값).
   12시간 창의 적설은 6시간 막대를 그릴 수 있게 앞뒤 6시간으로 나눈다(splitSnow). 두 막대의 합은 일기도 구간 적설과 같다.
   반환 {leads:[0, 창 끝 리드...], values:[0, 창 적설 cm...]} — precipBars(cycle,leads,values,6)로 6시간 합을 낸다.
   own은 같은 적설을 모델 리드마다 나눈 것(shareSnow, 누적선용). */
function snowWindows(cycle,leads,precip,t2m,td2m,t850){
const whole=kmaSnowWindow(cycle);
const value=(list,k)=>list && Number.isFinite(list[k])?list[k]:null;
const known=leads.map((lead,k)=>value(t850,k)===null?null:{lead,value:t850[k]}).filter(Boolean);
const t850At=lead=>{
const exact=known.find(item=>item.lead===lead);
if(exact) return exact.value;
let before=null,after=null;
known.forEach(item=>{if(item.lead<lead) before=item; else if(after===null && item.lead>lead) after=item;});
if(!before && after && after.lead-leads[0]<=12) return after.value;
if(!before || !after || after.lead-before.lead>12) return null;
return before.value+(after.value-before.value)*(lead-before.lead)/(after.lead-before.lead);
};
const out={leads:[leads[0]],values:[0]};
let windowStart=leads[0],rain=0,missing=false,parts=[],partRain=0;
const steps=[];
for(let k=1;k<leads.length;k++){
const step=leads[k]-leads[k-1];
const size=whole && leads[k]>96?12:step>=6 || whole && leads[k]>84?6:3;
const r=value(precip,k);
if(r===null) missing=true; else{rain+=r;partRain+=r;}
const t=value(t2m,k),rh=relativeHumidity(value(t2m,k),value(td2m,k));
const snowy=t!==null && rh!==null && snowPossible(t,rh);
steps.push({lead:leads[k],rain:r||0,snow:snowy});
if(size===12 && leads[k]%6===0){
parts.push({lead:leads[k],rain:partRain,snow:snowy});
partRain=0;
}
if(leads[k]%size!==0 && k<leads.length-1) continue;
const hours=whole?null:leads[k]-windowStart;
const tu=t850At(leads[k]);
let depth=null;
if(!missing && t!==null && rh!==null && tu!==null) depth=snowDepth(rain,t,rh,tu,hours);
if(parts.length===2 && parts[1].lead===leads[k]) splitSnow(depth,parts).forEach((part,n)=>{out.leads.push(parts[n].lead);out.values.push(part);});
else{out.leads.push(leads[k]);out.values.push(depth);}
windowStart=leads[k];
rain=partRain=0;
parts=[];
missing=false;
}
out.own=shareSnow(out,steps);
return out;
}

/* 창 적설을 그 안의 모델 리드에 강수 비율로 나눈다(12-30 사용자). 창마다 관계식은 한 번만 쓰므로 창의 합은 일기도 적설과 같다.
   눈 조건인 리드의 강수만 세고, 그런 리드가 없으면 강수 비율로 나눈다. */
function shareSnow(windows,steps){
const own={leads:[windows.leads[0]],values:[0]};
let k=0;
for(let n=1;n<windows.leads.length;n++){
const inside=[];
while(k<steps.length && steps[k].lead<=windows.leads[n]) inside.push(steps[k++]);
const depth=windows.values[n];
const snowRain=inside.map(step=>step.snow?step.rain:0);
const weights=snowRain.some(rain=>rain>0)?snowRain:inside.map(step=>step.rain);
const total=weights.reduce((sum,rain)=>sum+rain,0);
inside.forEach((step,m)=>{
own.leads.push(step.lead);
own.values.push(depth===null?null:total>0?depth*weights[m]/total:m===inside.length-1?depth:0);
});
}
return own;
}

/* 12시간 창 적설을 두 6시간에 나눈다. 그 시각이 눈 조건인 쪽의 강수 비율로, 둘 다 아니면 그냥 강수 비율로. */
function splitSnow(depth,parts){
if(depth===null) return [null,null];
const snowRain=parts.map(part=>part.snow?part.rain:0);
const weights=snowRain[0]+snowRain[1]>0?snowRain:parts.map(part=>part.rain);
const total=weights[0]+weights[1];
if(!(total>0)) return [0,depth];
return [depth*weights[0]/total,depth*weights[1]/total];
}

/* diagnostics.surface_snow_possible (매뉴얼 p88의 지상 기온·습도 조건) */
function snowPossible(t,rh){
return (rh>=75 && t<=0.9 && rh<(-100/13)*t+102.5) || (t>0.9 && rh<(-100/13)*t+89.5) || (t<=0.9 && rh<75);
}

/* diagnostics.snow_ratio (매뉴얼 p88): 깊이 cm = 강수 mm × SR / 10. hours가 null이면 강수를 3시간으로 환산하지 않는다. */
function snowDepth(rain,t,rh,t850,hours){
if(!(rain>0) || !snowPossible(t,rh)) return 0;
const a=t850>-8?(t>0?-2.912:-3.688):(t>0?-3.235:-3.738);
const b=t850>-8?(t>0?9.4944:14.914):(t>0?11.203:20.784);
const ratio=Math.max(a*Math.log(Math.max(hours===null?rain:rain*3/Math.max(1,hours),1e-12))+b,0);
return rain*ratio/10;
}

/* 구간 목록 → 누적 꺾은선 점 [{time,value}]: 첫 구간 시작에서 0, 구간 끝마다 합. 빈 구간이나 구간 사이가 빈 곳에서 끊는다(null). */
function accumulate(bars){
const points=[];
let total=0,open=false,last=null;
bars.forEach(bar=>{
if(open && bar.start>last){
points.push({time:bar.start,value:null});
open=false;
}
last=bar.end;
if(bar.value===null){
if(open) points.push({time:bar.end,value:null});
open=false;
return;
}
if(!open && !points.length) points.push({time:bar.start,value:0});
total+=bar.value;
points.push({time:bar.end,value:round(total,2)});
open=true;
});
return points;
}

/* 막대 가운데 start부터 시작하는 것만(12-22 사용자: 관측 강수·적설의 막대와 누적을 예보와 같은 시각부터). */
function barsFrom(bars,start){
return start===null || start===undefined?bars:bars.filter(bar=>bar.start>=start);
}

/* 누적선이 그 시각에 지나는 값: 구간 끝이면 {value}, 구간 안이면 {before,after,ratio}, 자료가 없으면 null. */
function totalAt(bars,time){
let total=0;
for(const bar of bars){
if(time<=bar.start) return null;
if(time<=bar.end){
if(bar.value===null) return null;
// 아주 적은 양이 0(값 표의 '-')이 되지 않게 계산 오차만 지운다.
const after=round(total+bar.value,6);
return time===bar.end?{value:after}:{before:round(total,6),after,ratio:(time-bar.start)/(bar.end-bar.start)};
}
if(bar.value!==null) total+=bar.value;
}
return null;
}

/* 그 시각까지의 지난 hours시간 합(12-31 사용자: 6시간 칸 전체의 합을 적으면 아직 오지 않은 시간까지 들어가 누적보다 커진다).
   첫 구간부터 hours시간이 안 됐으면 시작부터의 합이라 누적과 같다. mix면 구간 안의 시각을 직선으로 나누고(mixed로 알린다),
   아니면 누적 칸처럼 바로 앞 자료까지로 센다. 그 사이에 빈 구간이 있으면 null. */
function lastSum(bars,time,hours,mix){
const from=time-hours*HOUR_MS;
if(!bars.some(bar=>bar.start<time && time<=bar.end) || bars.some(bar=>bar.value===null && bar.start<time && bar.end>from)) return null;
let mixed=false;
const until=at=>bars.reduce((total,bar)=>{
if(bar.end<=at) return total+(bar.value||0);
if(!mix || bar.start>=at || !bar.value) return total;
mixed=true;
return total+bar.value*(at-bar.start)/(bar.end-bar.start);
},0);
return {value:Math.max(0,round(until(time)-until(from),6)),mixed};
}

/* 관측 강수를 쌓을 간격(시간). 겨울 ASOS는 3시간마다(00·03·06 UTC …) 3시간 양을 적고 사이 시각을 0으로 채우므로
   그 밖의 시각에 비가 없으면 3시간, 매시간 적는 때는 1시간이다. */
function obsRainStep(times,rn){
return times.some((time,k)=>rn[k]>0 && time%(3*HOUR_MS))?1:3;
}

/* 그래프 순서(12-22 사용자: ↑↓로 바꾸기). 저장된 순서에서 모르는 이름과 중복은 빼고, 빠진 요소는 처음 순서의 앞 요소 바로 뒤에 넣는다. */
function normalizeOrder(saved,defaults){
const order=[...new Set(Array.isArray(saved)?saved:[])].filter(id=>defaults.includes(id));
if(!order.length) return defaults.slice();
defaults.forEach((id,n)=>{
if(!order.includes(id)) order.splice(n?order.indexOf(defaults[n-1])+1:0,0,id);
});
return order;
}

/* id를 보이는 그래프(shown) 기준으로 한 칸 위(-1)·아래(+1)로 옮긴 새 순서. 더 갈 곳이 없으면 그대로. */
function moveInOrder(order,shown,id,step){
const visible=order.filter(item=>shown.has(item));
const neighbor=visible[visible.indexOf(id)+step];
if(!visible.includes(id) || !neighbor) return order;
const next=order.filter(item=>item!==id);
next.splice(next.indexOf(neighbor)+(step>0?1:0),0,id);
return next;
}

/* 관측 신적설 구간 목록 [{start,end,value}](cm): 매시 적설 깊이가 늘어난 만큼만(12-30 사용자). 줄어든 것(녹음·가라앉음)은 0이다.
   3시간 신적설(SD_HR3)은 대관령·태백 등 여러 지점이 보고하지 않아 쓰지 않는다.
   - 눈이 없으면 깊이가 빈 값으로 온다. 기온이 있으면 0 cm로 보고, 기온도 없으면 그 시각을 건너뛰어 다음 값까지를 한 구간으로 센다.
   - 깊이가 SNOW_GAP 안에 다시 나오면 비기 전 깊이와 견준다. 센서가 끊겼다 돌아올 때 쌓여 있던 눈을 새 눈으로 세지 않게 한다.
   - t2m을 주지 않으면 실제 0 cm가 0으로 적힌 자료(decodeObs)로 본다. 빈 값은 모두 모르는 것이라 건너뛰고, 얼마나 비었든 비기 전 깊이와 견준다. */
const SNOW_GAP=24*HOUR_MS;
function obsSnow(times,depth,t2m){
const out=[];
let last=null,known=null;
times.forEach((time,k)=>{
const value=depth[k];
if(value===null && (!t2m || t2m[k]===null)) return;
const before=known && (!t2m || time-known.time<=SNOW_GAP)?known.value:0;
if(last!==null) out.push({start:last,end:time,value:value===null?0:round(Math.max(0,value-before),2)});
if(value!==null) known={time,value};
last=time;
});
return out;
}

/* 시간 창 확대·축소: center를 고정점으로 factor배(>1 축소, <1 확대). 전체 범위와 최소 폭 안으로 맞춘다. */
function zoomWindow(view,full,center,factor,minSpan){
const span=Math.min(full.end-full.start,Math.max(minSpan||0,(view.end-view.start)*factor));
const ratio=view.end>view.start?(center-view.start)/(view.end-view.start):0.5;
let start=center-span*Math.min(1,Math.max(0,ratio));
return clampWindow({start,end:start+span},full);
}

/* 시간 창 옮기기(shift ms). 폭은 그대로, 전체 범위 밖으로는 나가지 않는다. */
function panWindow(view,full,shift){
return clampWindow({start:view.start+shift,end:view.end+shift},full);
}

function clampWindow(view,full){
const span=Math.min(view.end-view.start,full.end-full.start);
let start=Math.max(full.start,Math.min(view.start,full.end-span));
return {start,end:start+span};
}

function windSpeed(u,v){
if(u===null || v===null || u===undefined || v===undefined) return null;
return Math.hypot(u,v);
}

/* 바람이 불어오는 방향(도, 북=0, 시계 방향) */
function windDirection(u,v){
if(u===null || v===null || u===undefined || v===undefined) return null;
if(u===0 && v===0) return 0;
return (Math.atan2(-u,-v)*180/Math.PI+360)%360;
}

function cycleTime(cycle){
const text=String(cycle);
return Date.UTC(Number(text.slice(0,4)),Number(text.slice(4,6))-1,Number(text.slice(6,8)),Number(text.slice(8,10)));
}

function previousLeads(leads){
return leads.map((lead,k)=>k===0?null:leads[k-1]);
}

/* 강수 구간값(직전 리드부터 이 리드까지) -> 막대 목록. binHours가 없으면 원래 구간 그대로,
   있으면 유효시각(UTC) 기준 binHours 구간으로 합친다. 구간이 다 채워지지 않은 칸은 null. */
function precipBars(cycle,leads,values,binHours){
const base=cycleTime(cycle);
const intervals=[];
for(let k=1;k<leads.length;k++){
intervals.push({start:base+leads[k-1]*HOUR_MS,end:base+leads[k]*HOUR_MS,value:values[k]});
}
if(!binHours) return intervals.map(item=>({...item,value:item.value===null || item.value===undefined?null:item.value}));
return binBars(intervals,binHours);
}

/* 구간 목록을 UTC binHours 구간으로 합친다. 빈 곳이 있거나 경계에 걸친 구간이 있으면 그 구간은 null. */
function binBars(intervals,binHours){
const size=binHours*HOUR_MS;
const bins=new Map();
intervals.forEach(item=>{
const binEnd=Math.ceil(item.end/size)*size;
const binStart=binEnd-size;
if(item.start<binStart) return;
let bin=bins.get(binEnd);
if(!bin){
bin={start:binStart,end:binEnd,value:0,covered:0,missing:false};
bins.set(binEnd,bin);
}
if(item.value===null || item.value===undefined) bin.missing=true;
else bin.value+=item.value;
bin.covered+=item.end-item.start;
});
return [...bins.values()].sort((a,b)=>a.start-b.start).map(bin=>({
start:bin.start,end:bin.end,
value:bin.missing || bin.covered!==size?null:round(bin.value,6)
}));
}

/* 최고·최저기온 구간 목록 {start,end,max,min}(ms, °C). starts[k]는 리드 k 구간의 시작 리드(시간).
   다른 구간에 들어 있는 구간(GFS 6시간 묶음의 중간값 18-19h, 18-20h …)은 뺀다.
   모델 진단 방식 차이로 최고가 구간 양 끝 기온보다 조금 낮을 수 있어, 표시값은 끝 기온을 포함하게 넓힌다. */
function extremeWindows(cycle,leads,starts,tmax,tmin,t2m,shift){
const base=cycleTime(cycle);
const add=shift||0;
const at=new Map(leads.map((lead,k)=>[lead,k]));
const items=[];
leads.forEach((lead,k)=>{
const start=starts&&starts[k];
const high=tmax&&tmax[k],low=tmin&&tmin[k];
if(start===null || start===undefined || high===null || high===undefined || low===null || low===undefined) return;
const ends=[k,at.get(start)].map(i=>i===undefined?null:t2m&&t2m[i]).filter(v=>v!==null && v!==undefined);
// 표시 시각(12-19 사용자): 모델은 극값 시각을 따로 주지 않으므로, 구간 안(양 끝 포함) 시간별 기온이
// 가장 높은·낮은 리드에 찍는다. 시간별 기온이 없으면 구간 가운데.
let maxTime=null,minTime=null,hi=-Infinity,lo=Infinity;
leads.forEach((other,i)=>{
if(other<start || other>lead || !t2m) return;
const value=t2m[i];
if(value===null || value===undefined) return;
if(value>hi){hi=value;maxTime=base+other*HOUR_MS;}
if(value<lo){lo=value;minTime=base+other*HOUR_MS;}
});
const mid=base+(start+lead)/2*HOUR_MS;
items.push({startLead:start,endLead:lead,start:base+start*HOUR_MS,end:base+lead*HOUR_MS,
max:round(Math.max(high,...ends)+add,2),min:round(Math.min(low,...ends)+add,2),
maxTime:maxTime??mid,minTime:minTime??mid});
});
return items.filter(item=>!items.some(other=>other!==item && other.startLead<=item.startLead && other.endLead>=item.endLead &&
(other.endLead-other.startLead)>(item.endLead-item.startLead)));
}

/* 아침 최저·낮 최고(12-19 사용자): KST 하루마다 아침 최저기온은 03:01~09:00, 낮 최고기온은 09:01~18:00 사이 값이다.
   후보는 그 구간 안 시간별(리드) 기온과, 구간에 통째로 들어가는 모델 극값 구간(tmax/tmin)이다. 모델이 그 구간 끝(18시·09시)까지
   오지 않았거나 구간 시작이 사이클 시작보다 앞서면 그 날 그 값은 내지 않는다. time은 값이 나온 시각(표시 위치)이고,
   정시로는 아침최저 04~09시·낮최고 10~18시다(12-23 사용자). */
const KST_MS=9*HOUR_MS;
const DAY_MS=24*HOUR_MS;
const PERIODS={min:[3,9],max:[9,18]};
function periodExtremes(cycle,leads,starts,tmax,tmin,t2m){
const base=cycleTime(cycle);
if(!t2m) return [];
let last=null;
leads.forEach((lead,k)=>{if(t2m[k]!==null && t2m[k]!==undefined) last=base+lead*HOUR_MS;});
if(last===null) return [];
const windows=extremeWindows(cycle,leads,starts,tmax,tmin,t2m);
const days=[];
for(let day=Math.floor((base+KST_MS)/DAY_MS)*DAY_MS-KST_MS;day<=last;day+=DAY_MS){
const entry={start:day,min:null,max:null};
['min','max'].forEach(kind=>{
const from=day+PERIODS[kind][0]*HOUR_MS,to=day+PERIODS[kind][1]*HOUR_MS;
if(from<base || to>last) return;
const better=kind==='min'?(a,b)=>a<b:(a,b)=>a>b;
let best=null;
leads.forEach((lead,k)=>{
const time=base+lead*HOUR_MS,value=t2m[k];
if(time<=from || time>to || value===null || value===undefined) return;
if(!best || better(value,best.value)) best={value,time};
});
windows.forEach(item=>{
if(item.start<from || item.end>to) return;
const value=item[kind];
let time=item[kind+'Time'];
if(time<=from){
// 03~06시 구간의 가장 낮은 정시가 03시면 표시가 04~09시 밖이다. 구간 안에서 그다음으로 낮은(높은) 정시에 찍는다.
let next=null;
leads.forEach((lead,k)=>{
const at=base+lead*HOUR_MS,temp=t2m[k];
if(at<=from || at>item.end || temp===null || temp===undefined) return;
if(!next || better(temp,next.temp)) next={temp,time:at};
});
time=next?next.time:item.end;
}
if(!best || better(value,best.value)) best={value,time};
});
entry[kind]=best;
});
if(entry.min || entry.max) days.push(entry);
}
return days;
}

/* 여러 모델의 아침최저·낮최고 종합(12-21 사용자: 극값 표시 [최고-평균-최저]).
   lists: 모델마다 periodExtremes 결과. KST 날짜(start)마다 kind별 {max,mean,min,time,count}.
   두 모델 이상이 그 날 값을 낼 때만 낸다. time은 표시 위치로, 모델 발생 시각의 평균(정시로 반올림)이라
   아침최저 04~09시·낮최고 10~18시 KST에 놓인다(12-23 사용자. 값 표가 빈 시각을 내삽값으로 채우게 되어 12-22의 06·15시 고정을 풀었다). */
function ensembleExtremes(lists){
const byDay=new Map();
lists.forEach(list=>(list||[]).forEach(day=>{
if(!byDay.has(day.start)) byDay.set(day.start,{min:[],max:[]});
const slot=byDay.get(day.start);
['min','max'].forEach(kind=>{if(day[kind] && Number.isFinite(day[kind].value)) slot[kind].push(day[kind]);});
}));
return [...byDay.entries()].sort((a,b)=>a[0]-b[0]).map(([start,slot])=>{
const entry={start,min:null,max:null};
['min','max'].forEach(kind=>{
const items=slot[kind];
if(items.length<2) return;
const values=items.map(item=>item.value);
const mean=values.reduce((a,b)=>a+b,0)/values.length;
const time=Math.round(items.reduce((a,item)=>a+item.time,0)/items.length/HOUR_MS)*HOUR_MS;
entry[kind]={max:Math.max(...values),mean,min:Math.min(...values),time,count:items.length,value:mean};
});
return entry;
}).filter(entry=>entry.min || entry.max);
}

/* 리드 사이의 시각 time을 감싸는 앞뒤 리드(12-22 사용자: 값 표의 빈칸을 그래프 선이 지나는 값으로).
   has(k)가 참인 리드만 쓴다. 예보 범위 밖이거나 앞뒤가 maxGap(ms)보다 벌어지면(선도 끊긴다) null. ratio는 앞에서 뒤로 간 비율. */
function leadsAround(times,time,has,maxGap){
let before=-1,after=-1;
for(let k=0;k<times.length && after<0;k++){
if(!has(k)) continue;
if(times[k]<=time) before=k;
if(times[k]>=time) after=k;
}
if(before<0 || after<0 || times[after]-times[before]>maxGap) return null;
return {before,after,ratio:after===before?0:(time-times[before])/(times[after]-times[before])};
}

function mix(a,b,ratio){
return a+(b-a)*ratio;
}

/* 값 표의 모델 이름 옆 글자: 생산시각과 리드(00Z +32h). 내삽 별표는 값 옆에 붙인다(12-30 사용자: 같은 시각에도 지상은 예보, 고층은 내삽일 수 있다).
   예보가 있는 처음과 마지막 시각 [first,last] 밖에는 리드를 적지 않는다(12-24 사용자). */
function leadLabel(cycle,time,[first,last]){
const hours=Math.round((time-cycleTime(cycle))/3600000);
return cycle.slice(8,10)+'Z'+(time<first || time>last?'':` +${hours}h`);
}

/* 모델별 사용 사이클: target이 없으면 자료가 있는 최신 사이클. 있으면 정확히 그 사이클만(없으면 null, 12-19 사용자: 옛 사이클로 대신하지 않는다).
   previous는 그 바로 앞 사이클. */
function chooseCycle(modelRecord,target){
const cycles=Object.keys((modelRecord && modelRecord.cycles)||{})
.filter(cycle=>Number(modelRecord.cycles[cycle].filled)>0)
.sort();
const cycle=target?(cycles.includes(target)?target:null):(cycles[cycles.length-1]||null);
if(!cycle) return {cycle:null,previous:null};
const earlier=cycles.filter(other=>other<cycle);
return {cycle,previous:earlier.length?earlier[earlier.length-1]:null};
}

/* 모델마다 따로 고른 생산시각(12-30 사용자). 주소에는 kim.2026122912,gfs.latest처럼 적는다. */
function parsePicks(text){
return new Map(String(text||'').split(',').map(item=>item.split('.')).filter(([model,cycle])=>/^[a-z0-9]+$/.test(model) && /^(\d{10}|latest)$/.test(cycle||'')));
}

function formatPicks(picks){
return [...picks].map(([model,cycle])=>`${model}.${cycle}`).join(',');
}

/* 예보가 1시간부터인 모델(WeatherNext 3)에 빈 리드 0을 앞에 붙인다. 첫 강수 구간(0~1시간)의 시작이 된다. */
function fromHourZero(leads,values){
if(leads[0]===0) return {leads,values};
return {leads:[0,...leads],values:Object.fromEntries(Object.entries(values).map(([name,list])=>[name,list.length?[null,...list]:[]]))};
}

/* 겹쳐 볼 앞선 사이클: cycle보다 이른 사이클을 가까운 것부터 count개. */
function previousCycles(modelRecord,cycle,count){
return Object.keys((modelRecord && modelRecord.cycles)||{})
.filter(other=>Number(modelRecord.cycles[other].filled)>0 && other<cycle)
.sort().reverse().slice(0,count);
}

function niceStep(span,count){
const raw=span/Math.max(1,count);
const power=10**Math.floor(Math.log10(raw));
const fraction=raw/power;
const nice=fraction<=1?1:fraction<=2?2:fraction<=2.5?2.5:fraction<=5?5:10;
return nice*power;
}

function niceScale(min,max,count,options){
const opts=options||{};
let lo=min,hi=max;
if(!Number.isFinite(lo) || !Number.isFinite(hi)){
lo=opts.fallbackMin??0;
hi=opts.fallbackMax??1;
}
if(opts.zero) lo=Math.min(0,lo);
if(opts.minSpan && hi-lo<opts.minSpan){
if(opts.zero) hi=lo+opts.minSpan;
else{
const mid=(lo+hi)/2;
lo=mid-opts.minSpan/2;
hi=mid+opts.minSpan/2;
}
}
const step=niceStep(hi-lo,count||5);
const start=Math.floor(lo/step)*step;
const end=Math.ceil(hi/step)*step;
const ticks=[];
for(let value=start;value<=end+step*1e-6;value+=step) ticks.push(round(value,6));
return {min:start,max:end,step,ticks};
}

/* 확대한 y 범위의 눈금: 범위는 그대로 두고 그 안에 보기 좋은 간격으로 */
function rangeTicks(min,max,count){
const step=niceStep(max-min,count||5);
const ticks=[];
for(let value=Math.ceil(min/step-1e-9)*step;value<=max+step*1e-6;value+=step) ticks.push(round(value,6));
return {min,max,step,ticks};
}

/* 확대 비율 factor로 center를 고정한 새 [min,max] */
function zoomRange(range,center,factor){
return {min:center+(range.min-center)*factor,max:center+(range.max-center)*factor};
}

/* ASOS 하루 파일들(verify/obs/asos/{UTC날짜}.json.gz)에서 한 지점의 매시 관측 시계열 */
function obsSeries(dayFiles,stn){
const key=String(Number(stn));
const rows=[];
(dayFiles||[]).forEach(record=>{
if(!record || !record.hours) return;
const start=Date.UTC(Number(record.date.slice(0,4)),Number(record.date.slice(4,6))-1,Number(record.date.slice(6,8)));
const columns=record.columns||[];
Object.entries(record.hours).forEach(([hour,stations])=>{
const values=stations && stations[key];
if(!values) return;
const row={time:start+Number(hour)*HOUR_MS};
columns.forEach((name,c)=>{row[name]=values[c]===undefined?null:values[c];});
rows.push(row);
});
});
rows.sort((a,b)=>a.time-b.time);
const get=name=>rows.map(row=>Number.isFinite(row[name])?row[name]:null);
const whole=name=>rows.some(row=>row[name]===undefined)?null:get(name);
const ws=get('ws'),wd=get('wd');
const rad=Math.PI/180;
return {
times:rows.map(row=>row.time),
t2m:get('ta'),td2m:get('td'),mslp:get('ps'),rn:get('rn'),
// 일강수량과 적설 깊이. 열이 없는 옛 파일이 섞이면 null(강수는 강수량 rn으로 센다).
rnd:whole('rnd'),sdt:whole('sdt'),
u10:ws.map((speed,k)=>speed===null||wd[k]===null?null:-speed*Math.sin(wd[k]*rad)),
v10:ws.map((speed,k)=>speed===null||wd[k]===null?null:-speed*Math.cos(wd[k]*rad))
};
}

/* 관측 강수 구간 목록 [{start,end,value}]: 일강수량(RN_DAY)의 차(12-30 사용자). 겨울에도 매시간 나온다.
   일강수량은 00:01부터 24:00 KST까지 쌓이므로 00시 값은 전날 것이고 01시 값부터 새 날이다.
   - 빈 시각은 건너뛰고 다음 값까지를 한 구간으로 센다. 자정을 넘겨 비면 자정까지는 모르므로 null, 자정 뒤는 그날 값 그대로다.
   - 품질검사로 값이 줄었다 다시 늘어도 두 번 세지 않게 그날의 가장 큰 값과의 차로 센다. */
function obsRain(times,rnd){
const day=24*HOUR_MS,kst=9*HOUR_MS;
const out=[];
let last=null,top=0;
times.forEach((time,k)=>{
if(rnd[k]===null) return;
const start=Math.floor((time+kst-1)/day)*day-kst;
if(last!==null){
let from=last;
if(start>=last){
if(start>last) out.push({start:last,end:start,value:null});
from=start;
top=0;
}
out.push({start:from,end:time,value:round(Math.max(0,rnd[k]-top),2)});
}
else top=0;
top=Math.max(top,rnd[k]);
last=time;
});
return out;
}

/* 관측 매시 강수를 UTC binHours 구간으로 합친다(구간의 매시 값이 다 있어야 표시). */
function obsPrecipBins(times,rn,binHours){
const size=binHours*HOUR_MS;
const bins=new Map();
times.forEach((time,k)=>{
const end=Math.ceil(time/size)*size;
if(!bins.has(end)) bins.set(end,{start:end-size,end,sum:0,count:0,missing:false});
const bin=bins.get(end);
if(rn[k]===null) bin.missing=true; else{bin.sum+=rn[k];bin.count+=1;}
});
return [...bins.values()].sort((a,b)=>a.end-b.end)
.map(bin=>({start:bin.start,end:bin.end,value:!bin.missing&&bin.count===binHours?round(bin.sum,2):null}));
}

/* 지점별 최근 잘 맞은 모델(12-22 사용자): R2 verify/stations.json(생산 저장소 verify/station_scores.py)에서 한 지점만
   화면에 쓸 모양으로 바꾼다. 예보 기간(1~3일·4~7일·8~10일)마다 자료가 min_days일 찰 때까지는 순위 없이 지금 일수와
   예상 날짜(KST YYYYMMDD)만 낸다. best는 1위, second는 1위와 차이가 뚜렷하지 않을 때의 2위다.
   corrected면 기온 요소는 고도 보정한 값의 순위(*_corrected)를 쓴다. */
function stationFit(file,id,corrected){
if(!file || file.format!==1 || !file.groups) return null;
const station=(file.stations||{})[id]||{};
return Object.entries(file.groups).map(([key,group])=>{
const [low,high]=group.leads;
const out={key,label:`${Math.ceil(low/24)}~${high/24}일`,ready:Boolean(group.ready),days:group.days,need:file.min_days,
readyOn:group.ready_on||null,from:group.from||null,to:group.to||null,models:group.models||[],elements:{}};
if(!out.ready) return out;
const items=station[key]||{};
Object.keys(items).filter(name=>!name.endsWith('_corrected')).forEach(name=>{
const item=(corrected&&items[name+'_corrected'])||items[name];
if(!item.order){
out.elements[name]={periods:item.periods};
return;
}
out.elements[name]={best:item.order[0],second:item.near[1]?item.order[1]:null};
});
return out;
});
}

/* WeatherNext 3까지 넣은 순위 파일(verify/stations-weathernext.json, 이 모델이 있는 초기일만 비교)을 순위가 준비된 기간부터
   쓴다. 그 전에는 원래 파일 그대로다. */
function fitWithGuest(file,guest){
if(!file || !guest || guest.format!==1) return file;
const ready=Object.keys(guest.groups||{}).filter(key=>guest.groups[key].ready && (file.groups||{})[key]);
if(!ready.length) return file;
const groups={...file.groups},stations={};
ready.forEach(key=>{groups[key]=guest.groups[key];});
new Set([...Object.keys(file.stations||{}),...Object.keys(guest.stations||{})]).forEach(id=>{
stations[id]={...(file.stations||{})[id]};
ready.forEach(key=>{stations[id][key]=((guest.stations||{})[id]||{})[key]||{};});
});
return {...file,groups,stations};
}

/* ---- 샘플 자료: 실제 R2 자료가 없을 때 같은 형식의 파일을 메모리에서 만들어 전체 경로를 시험한다. ---- */

function encodeFile(magic,header,body){
const text=new TextEncoder().encode(JSON.stringify(header));
const start=12+text.length;
const offset=Math.ceil(start/8)*8;
const out=new Uint8Array(offset+body.byteLength);
for(let k=0;k<8;k++) out[k]=magic.charCodeAt(k);
new DataView(out.buffer).setUint32(8,text.length,true);
out.set(text,12);
out.set(new Uint8Array(body.buffer,body.byteOffset,body.byteLength),offset);
return out.buffer;
}

function encodeGrid(header,values){
// values(field, lead, j, i) -> 물리값 또는 NaN
const ny=header.lat.length,nx=header.lon.length,nf=FIELDS.length,nl=header.leads.length;
const body=new DataView(new ArrayBuffer(ny*nx*nf*nl*2));
let pos=0;
for(let j=0;j<ny;j++) for(let i=0;i<nx;i++) for(let f=0;f<nf;f++) for(let k=0;k<nl;k++){
const value=values(f,k,j,i);
const raw=Number.isFinite(value)?Math.max(-32767,Math.min(32767,Math.round(value/FIELDS[f].scale))):-32768;
body.setInt16(pos,raw,true);
pos+=2;
}
return encodeFile(GRID_MAGIC,{...header,fields:FIELDS,missing:-32768,point_bytes:nf*nl*2},new Uint8Array(body.buffer));
}

function seededRandom(seed){
let state=seed>>>0;
return ()=>{
state=(state*1664525+1013904223)>>>0;
return state/4294967296;
};
}

/* 대략적인 한반도 육지 판정(샘플 전용): 실제 해안선이 아니다. */
function sampleLand(lat,lon){
if(lat>=33.1 && lat<=33.6 && lon>=126.1 && lon<=126.95) return true; // 제주
if(lat>=37.45 && lat<=37.56 && lon>=130.78 && lon<=130.95) return true; // 울릉도
if(lat<34.3 || lat>38.65) return false;
const west=lat<35?126.3:lat<36.5?126.45:126.55;
const east=lat<35.2?129.2:lat<36?129.5:lat<37.2?129.45:lat<38?129.1:128.7;
return lon>=west && lon<=east;
}

function sampleTerrain(lat,lon){
if(!sampleLand(lat,lon)) return 0;
const ridge=Math.max(0,1-Math.abs(lon-(128.6+(lat-36)*0.25))/0.9);
const jeju=lat<33.7?Math.max(0,1-Math.hypot(lat-33.36,lon-126.53)/0.35)*900:0;
return Math.round(40+ridge*ridge*900*(lat>35.5?1:0.6)+jeju);
}

const SAMPLE_STATIONS=[
{id:'47108',stn:108,name:'서울',group:'47108',lat:37.5714,lon:126.9658,elevation_m:85.8},
{id:'47112',stn:112,name:'인천',group:'47108',lat:37.4776,lon:126.6249,elevation_m:68.2},
{id:'47102',stn:102,name:'백령도',group:'47108',lat:37.9741,lon:124.7124,elevation_m:144.9},
{id:'47105',stn:105,name:'강릉',group:'47104',lat:37.7515,lon:128.891,elevation_m:27.1},
{id:'47100',stn:100,name:'대관령',group:'47104',lat:37.6771,lon:128.7183,elevation_m:772.43},
{id:'47133',stn:133,name:'대전',group:'47133',lat:36.372,lon:127.3721,elevation_m:68.9},
{id:'47156',stn:156,name:'광주',group:'47156',lat:35.1729,lon:126.8916,elevation_m:72.4},
{id:'47143',stn:143,name:'대구',group:'47143',lat:35.878,lon:128.653,elevation_m:53.4},
{id:'47115',stn:115,name:'울릉도',group:'47143',lat:37.4813,lon:130.8986,elevation_m:222.8},
{id:'47096',stn:96,name:'독도',group:'47143',lat:37.2395,lon:131.8698,elevation_m:96.2},
{id:'47159',stn:159,name:'부산',group:'47159',lat:35.1047,lon:129.032,elevation_m:70.0},
{id:'47184',stn:184,name:'제주',group:'47184',lat:33.5141,lon:126.5297,elevation_m:20.5}
];

const SAMPLE_MODELS={
ecmwf:{step:0.25,leads:cycle=>{const h=Number(cycle.slice(8));const a=[];for(let l=0;l<=144;l+=3)a.push(l);if(h%12===0)for(let l=150;l<=360;l+=6)a.push(l);return a;},bias:0,hours:[0,6,12,18]},
aifs:{step:0.25,leads:()=>{const a=[];for(let l=0;l<=360;l+=6)a.push(l);return a;},bias:-0.6,hours:[0,6,12,18]},
gfs:{step:0.117,leads:()=>{const a=[];for(let l=0;l<=240;l+=3)a.push(l);for(let l=246;l<=360;l+=6)a.push(l);return a;},bias:0.8,hours:[0,6,12,18]},
cmc:{step:0.15,leads:()=>{const a=[];for(let l=0;l<=240;l+=3)a.push(l);return a;},bias:-1.1,hours:[0,12]}
};

function axis(low,high,step){
const values=[];
const start=Math.floor(low/step)*step;
for(let k=0;start+k*step<=high+step;k++) values.push(round(start+k*step,5));
return values;
}

function cycleKey(time){
const d=new Date(time);
const pad=n=>String(n).padStart(2,'0');
return `${d.getUTCFullYear()}${pad(d.getUTCMonth()+1)}${pad(d.getUTCDate())}${pad(d.getUTCHours())}`;
}

/* 지점별 잘 맞은 모델 샘플: 1~3일·4~7일은 찼고 8~10일은 모으는 중. */
function sampleStationFit(now){
const day=offset=>cycleKey(now+offset*24*HOUR_MS).slice(0,8);
const rank=(order,score,near,extra)=>({order,score,near,...extra});
const near4=[1,1,0,0];
const swapped=order=>[order[1],order[0],order[2],order[3]];
const stations={};
SAMPLE_STATIONS.forEach((station,n)=>{
const order=n%2?['ecmwf','aifs','gfs','cmc']:['aifs','ecmwf','gfs','cmc'];
stations[station.id]={
d1_3:{t2m:rank(order,[0.92,0.98,1.31,2.12],near4,{bias:[0.1,-0.3,0.6,-1.8]}),
extremes:rank(order,[1.05,1.12,1.44,2.3],near4,{bias:[0.3,-0.2,0.9,-1.9]}),
t2m_corrected:rank(swapped(order),[0.81,0.9,1.02,1.75],[1,1,0,0],{bias:[-0.1,0.2,0.4,-1.5]}),
extremes_corrected:rank(swapped(order),[0.93,1.04,1.2,1.9],[1,1,0,0],{bias:[-0.1,0.3,0.6,-1.6]}),
wind:rank(['gfs','aifs','ecmwf','cmc'],[0.81,0.84,0.88,0.95],[1,1,1,1],{bias:[0.1,0.2,0.3,0.4]}),
rain:rank(order,[0.71,0.62,0.44,0.4],near4,{periods:9})},
d4_7:{t2m:rank(order,[1.52,1.66,1.93,2.71],[1,1,1,0],{bias:[0.2,-0.4,0.7,-2]}),
extremes:rank(order,[1.7,1.81,2.2,2.9],[1,1,1,0],{bias:[0.4,-0.3,1,-2.1]}),
wind:rank(['gfs','aifs','ecmwf','cmc'],[1.02,1.06,1.1,1.18],[1,1,1,1],{bias:[0.1,0.2,0.3,0.4]}),
rain:{periods:3}}
};
});
const models=Object.keys(SAMPLE_MODELS);
return {format:1,sample:true,updated_at:new Date(now).toISOString(),window_days:30,min_days:14,min_rain_periods:5,rain_mm:1,
groups:{
d1_3:{leads:[6,72],models,days:21,ready:true,from:day(-24),to:day(-4),ready_on:null},
d4_7:{leads:[78,168],models,days:17,ready:true,from:day(-24),to:day(-8),ready_on:null},
d8_10:{leads:[174,240],models,days:8,ready:false,from:day(-18),to:day(-11),ready_on:day(6)}
},stations};
}

/* 샘플 저장소: index.json, stations.json, 지점 묶음, 격자 파일, DEM을 실제와 같은 키·형식으로 만든다. */
function buildSample(nowMs){
const now=nowMs||Date.now();
const latest=Math.floor((now-8*HOUR_MS)/(6*HOUR_MS))*6*HOUR_MS;
const objects=new Map();
const index={format:1,updated_at:new Date(now).toISOString(),box:BOX,stations:'meteogram/stations.json',models:{},sample:true};
const stations={format:1,generated_at:new Date(now).toISOString(),source:'샘플',stations:SAMPLE_STATIONS,missing:[]};
objects.set('meteogram/stations.json',stations);
Object.entries(SAMPLE_MODELS).forEach(([model,spec],mIndex)=>{
const lat=axis(BOX.south,BOX.north,spec.step);
const lon=axis(BOX.west,BOX.east,spec.step);
const ny=lat.length,nx=lon.length;
const terrain=[],land=[];
for(let j=0;j<ny;j++) for(let i=0;i<nx;i++){
terrain.push(sampleTerrain(lat[j],lon[i]));
land.push(sampleLand(lat[j],lon[i])?1:0);
}
const cycles={};
for(let back=0;back<4;back++){
const time=latest-back*6*HOUR_MS;
const cycle=cycleKey(time);
if(!spec.hours.includes(new Date(time).getUTCHours())) continue;
const leads=spec.leads(cycle);
const ageHours=(now-time)/HOUR_MS;
const filledCount=Math.min(leads.length,Math.max(1,Math.round((ageHours-5)*12)));
const random=seededRandom(time/HOUR_MS+mIndex*97);
const phase=random()*6.28;
const header={format:GRID_FORMAT,model,cycle,lat,lon,leads,filled:leads.slice(0,filledCount),
layout:'point-major int16[fields][leads], points row-major lat south->north, lon west->east',
terrain,land,land_threshold:0.5,tie_tolerance_m:DEFAULT_TIE_M,box:BOX,
attribution:'샘플 자료(실제 예보 아님)',grid_note:`샘플 ${spec.step}°`};
const values=(f,k,j,i)=>{
if(k>=filledCount) return NaN;
const lead=leads[k];
const valid=time+lead*HOUR_MS;
const hourKst=((new Date(valid).getUTCHours()+9)%24);
const synoptic=Math.sin(lead/40+phase+mIndex*0.15)*4+Math.sin(lead/97+phase)*3;
const diurnal=-Math.cos((hourKst-5)/24*2*Math.PI)*4.5;
const height=terrain[j*nx+i];
const base=8-(lat[j]-33)*2.2-height*0.0065+spec.bias;
switch(f){
case 0:return base+synoptic+diurnal*(land[j*nx+i]?1:0.3);
case 1:return base+synoptic-4-Math.abs(Math.sin(lead/23+phase))*5;
case 2:return 3+Math.sin(lead/30+phase)*5+(land[j*nx+i]?0:2);
case 3:return Math.cos(lead/36+phase*1.3)*5;
case 4:return 1016-synoptic*2.5-Math.sin(lead/55+phase)*6;
case 5:{
if(k===0) return 0;
const wet=Math.max(0,Math.sin(lead/18+phase*2)+Math.sin(lead/7+mIndex)*0.4-0.55);
return round(wet*wet*(lead-leads[k-1])*1.6,2);
}
case 6:case 7:{
if(!header.extreme_start[k]&&header.extreme_start[k]!==0) return NaN;
const t=values(0,k,j,i),before=values(0,leads.indexOf(header.extreme_start[k]),j,i);
return f===6?Math.max(t,before)+0.6:Math.min(t,before)-0.6;
}
case 8:return base+synoptic*0.8-6;
case 9:return 8+Math.sin(lead/26+phase)*9;
case 10:return Math.cos(lead/31+phase)*7;
case 11:return base+synoptic*0.9-10;
case 12:return 12+Math.sin(lead/28+phase)*10;
case 13:return Math.cos(lead/33+phase)*8;
case 14:return base+synoptic-17;
case 15:return 5650+synoptic*18+Math.sin(lead/60+phase)*40;
}
return NaN;
};
// 샘플: 3시간 배수 리드마다 직전 3시간 구간(실제 ECMWF·UKMO 3시간 구간과 같은 모양). AIFS는 실제처럼 없음.
header.extreme_start=leads.map((lead,k)=>model!=='aifs' && k<filledCount && lead>=3 && lead%3===0 && leads.includes(lead-3)?lead-3:null);
const blob=encodeGrid(header,values);
const rev=('000000000000'+(Math.floor(time/HOUR_MS)*31+mIndex).toString(16)).slice(-12);
const gridKey=`meteogram/grid/${model}/${cycle}.${rev}.bin`;
const packKey=`meteogram/station/${model}/${cycle}.${rev}.json`;
objects.set(gridKey,blob);
const parsed=parseGridHeader(blob);
const pack={format:1,model,cycle,leads,filled:header.filled,fields:FIELDS.map(({name,unit})=>({name,unit})),extreme_start:header.extreme_start,
tie_tolerance_m:DEFAULT_TIE_M,attribution:header.attribution,stations:{}};
SAMPLE_STATIONS.forEach(station=>{
if(!insideGrid(parsed.header,station.lat,station.lon)) return;
const chosen=selectPoint(parsed.header,station.lat,station.lon,station.elevation_m,DEFAULT_TIE_M);
const range=pointRange(parsed.header,parsed.dataOffset,chosen.j,chosen.i);
const series=decodePoint(new Uint8Array(blob,range.start,parsed.header.point_bytes),parsed.header);
const {candidates,j,i,...grid}=chosen;
pack.stations[station.id]={grid,...series};
});
objects.set(packKey,pack);
cycles[cycle]={rev,grid:gridKey,stations:packKey,leads:leads.length,filled:filledCount,
last_lead:leads[filledCount-1],complete:filledCount===leads.length,bytes:blob.byteLength,updated_at:new Date(now).toISOString()};
}
index.models[model]={cycles};
});
// DEM: 0.02° 샘플 격자(실제 파일은 1/400°)
const step=0.02;
const nlat=Math.round((BOX.north-BOX.south)/step),nlon=Math.round((BOX.east-BOX.west)/step);
const elevation=new DataView(new ArrayBuffer(nlat*nlon*2));
for(let r=0;r<nlat;r++) for(let c=0;c<nlon;c++){
elevation.setInt16((r*nlon+c)*2,sampleTerrain(BOX.south+(r+0.5)*step,BOX.west+(c+0.5)*step),true);
}
const demKey='meteogram/dem.000000000000.bin';
objects.set(demKey,encodeFile(DEM_MAGIC,{format:1,...BOX,step_deg:step,nlat,nlon,unit:'m',source:'샘플 지형',attribution:'샘플 지형(실제 DEM 아님)'},new Uint8Array(elevation.buffer)));
index.dem={key:demKey,nlat,nlon};
// 관측 샘플: 최근 3일 매시, 지점마다 매끈한 곡선 + 흔들림
const obsColumns=['ta','td','ps','ws','wd','rn'];
const today=Math.floor(now/(24*HOUR_MS))*24*HOUR_MS;
for(let day=today-2*24*HOUR_MS;day<=today;day+=24*HOUR_MS){
const hours={};
for(let h=0;h<24;h++){
const time=day+h*HOUR_MS;
if(time>now) break;
const random=seededRandom(time/HOUR_MS);
const hourKst=(h+9)%24;
const rows={};
SAMPLE_STATIONS.forEach((station,n)=>{
const hoursFromStart=(time-latest)/HOUR_MS;
const base=8-(station.lat-33)*2.2-station.elevation_m*0.0065+Math.sin(hoursFromStart/40+n)*3;
const ta=round(base-Math.cos((hourKst-5)/24*2*Math.PI)*5+(random()-0.5)*1.2,1);
const td=round(ta-3-Math.abs(Math.sin(hoursFromStart/23+n))*6,1);
const rn=Math.max(0,Math.sin(hoursFromStart/9+n)-0.7)*3;
rows[String(station.stn)]=[ta,td,round(1016+Math.sin(hoursFromStart/50)*6,1),round(2+random()*5,1),round((250+random()*80)%360,0),round(rn,1)];
});
hours[String(h).padStart(2,'0')]=rows;
}
const date=cycleKey(day).slice(0,8);
objects.set(`verify/obs/asos/${date}.json.gz`,{format:1,date,columns:obsColumns,hours,failed_hours:[]});
}
sampleObs(objects,now);
objects.set('meteogram/index.json',index);
objects.set('verify/stations.json',sampleStationFit(now));
return objects;
}

// 샘플의 방재(AWS) 지점
const SAMPLE_AWS=[
{id:'400',stn:400,name:'강남',group:'47108',lat:37.49810,lon:127.08161,elevation_m:15.3,address:'서울특별시 강남구 일원동'},
{id:'419',stn:419,name:'중구',group:'47108',lat:37.55236,lon:126.98736,elevation_m:267.05,address:'서울특별시 중구 예장동'},
{id:'350',stn:350,name:'조침령',group:'47104',lat:37.99534,lon:128.49556,elevation_m:607,address:'(산지)강원특별자치도 인제군 기린면 진동리'}
];

/* 전 지점 관측 파일의 샘플. 적설은 하루 전에 6시간 동안 쌓인 뒤 조금씩 가라앉는다. */
function sampleObs(objects,now){
const hours=18*24,last=Math.floor(now/HOUR_MS)*HOUR_MS,first=last-(hours-1)*HOUR_MS;
const places=[...SAMPLE_STATIONS,...SAMPLE_AWS].sort((a,b)=>a.stn-b.stn);
const fields=['ta','hm','ps','ws','wd','rnd','sd'].map(name=>({name,scale:0.1}));
const body=new Int16Array(places.length*fields.length*hours);
places.forEach((station,n)=>{
const random=seededRandom(station.stn);
let rain=0;
for(let k=0;k<hours;k++){
const time=first+k*HOUR_MS,hourKst=(new Date(time).getUTCHours()+9)%24,since=(time-last)/HOUR_MS;
if(hourKst===1) rain=0;
rain+=Math.max(0,Math.sin(since/9+n)-0.8)*2;
const snow=station.elevation_m<200?0:since<-24?0:since<-18?(since+24)*1.5:9-(since+18)*0.1;
const ta=8-(station.lat-33)*2.2-station.elevation_m*0.0065+Math.sin(since/40+n)*3-Math.cos((hourKst-5)/24*2*Math.PI)*5+random()-0.5;
[ta,60+Math.sin(since/23+n)*30,1016+Math.sin(since/50)*6,2+random()*5,(250+random()*80)%360,rain,snow]
.forEach((value,f)=>{body[(n*fields.length+f)*hours+k]=Math.round(value*10);});
}
});
const key='meteogram/obs/000000000000.bin',list='meteogram/obs/stations.000000000000.json';
objects.set(key,encodeFile(OBS_MAGIC,{format:1,start:cycleKey(first),hours,stations:places.map(station=>station.stn),fields,missing:-32768,withheld:-3000,withheld_below:-2000,
station_bytes:fields.length*hours*2},body));
objects.set(list,{format:1,stations:places});
objects.set('meteogram/obs.json',{format:1,key,stations:list});
}

// 지점 목록의 묶음 이름은 지방청으로 적는다(12-22 사용자).
const OFFICES={'서울':'수도권청','북강릉':'강원청','청주':'청주지청','대전':'대전청','전주':'전주지청','광주':'광주청','대구':'대구청','부산':'부산청','제주':'제주청'};

/* 지점 선택 목록 [{label, options:[{value,text}]}] (주간예보가이던스와 검증 페이지가 같이 쓴다) */
function officeName(representative){
return OFFICES[representative]||representative;
}

function stationGroups(stations){
const names=new Map(stations.map(station=>[station.id,station.name]));
const groups=new Map();
stations.forEach(station=>{
const key=station.group||station.id;
if(!groups.has(key)) groups.set(key,[]);
groups.get(key).push({value:station.id,text:`${String(station.stn).padStart(3,'0')} ${station.name}`});
});
return [...groups].map(([key,options])=>({label:names.has(key)?officeName(names.get(key)):key,options}));
}

/* 바람깃을 그릴 시간 간격(시간). 자료 시작이 달라도 모든 줄이 같은 시각에 놓이게, 이 간격의 배수인 UTC 시각에만 그린다(12-30 사용자).
2시간은 3시간 간격 모델과 어긋나므로 쓰지 않는다. */
function barbStep(hourWidth,gap){
return [1,3,6,12].find(step=>step*hourWidth>=gap)||24;
}

const api={GRID_MAGIC,DEM_MAGIC,BOX,FIELDS,DEFAULT_TIE_M,HOUR_MS,relativeHumidity,zoomWindow,panWindow,barsFrom,normalizeOrder,moveInOrder,
parseGridHeader,parseDemHeader,bisectRight,distanceKm,insideGrid,selectPoint,pointRange,decodePoint,parseAnalysisHeader,analysisRange,parseObsHeader,obsRange,decodeObs,SONDES,withSondes,dewpoint,officeName,analysesBefore,stationHeadPoint,
demOffset,readInt16,insideBox,windSpeed,windDirection,cycleTime,cycleKey,previousLeads,precipBars,extremeWindows,PERIODS,periodExtremes,ensembleExtremes,leadsAround,mix,leadLabel,LAPSE_RATE,heightCorrection,correctedPair,shiftPeriods,chooseCycle,parsePicks,formatPicks,previousCycles,fromHourZero,
niceScale,rangeTicks,zoomRange,obsSeries,obsPrecipBins,obsSnow,lastSum,wetBulb,stationPressure,snowWindows,snowDepth,kmaSnowWindow,KMA_SNOW_WINDOW_CUTOVER,accumulate,stationFit,fitWithGuest,encodeGrid,buildSample,SAMPLE_STATIONS,stationGroups,barbStep,totalAt,obsRain,obsRainStep,binBars};

if(typeof module!=='undefined' && module.exports) module.exports=api;
else global.MeteogramCore=api;
})(typeof window!=='undefined'?window:globalThis);
