(function(global){
'use strict';

const MODEL_IDS=new Set(['aifs','gfs','aigfs','cmc','icon','weathernext']);
const SOURCE_MODEL_IDS=new Set([...MODEL_IDS,'ecmwf','ukmo']);
const COMMON_PRODUCTS=new Set(['gph200','gph500','gph700','ept850','ept925','wnd850','wnd925','anltpw','anlsfc']);
const ROW_PRODUCTS=new Set([...COMMON_PRODUCTS,'gph300','surfce','acptot','acptot1','acrain','acrain1']);
const DRIVE_HOSTS=new Set(['drive.google.com','drive.usercontent.google.com','lh3.googleusercontent.com']);
const REMOTE_MANIFEST='https://raw.githubusercontent.com/SSalKim/CDS-Public-Charts/main/data/public_charts_manifest.json';
// 끝에 슬래시가 붙은 R2 사용자 도메인 주소, 예: 'https://charts.example.com/'.
// 비워 두면 Git 매니페스트만 소스로 쓴다.
const R2_BASE='https://cds.uzo1o1.party/';
const R2_SCHEMA=2;
const R2_FETCH_CONCURRENCY=6;
// AIGFS 겨울철 합성도(acptot1/acrain1 포함)는 이 사이클부터 생산된다.
const AIGFS_WINTER_START_CYCLE='2026120412';
const R2_RUN=/^(aifs|gfs|aigfs|cmc|ecmwf|ecmwf01|icon|ukmo)\/(\d{10})$/;
const R2_EXTRA_FIELDS=['kma_confirmed_at','kma_reference_hour'];
// charts/{model}/{cycle}/ 아래 생산 쪽 객체 이름. 별칭 행은 재사용하는 이미지를 가리킨다.
// ECMWF는 2026122406 사이클부터 앞부분이 격자를 뜻한다: ecmw1은 0.1도, ecmw2는 0.25도(생산 쪽 policy.image_prefix).
// UKMO는 2026122812 사이클부터 앞부분이 ukum이다. 폴더와 모델 이름은 ukmo 그대로다.
// 등온위면은 영역과 산출물 자리에 korea_isen_300K가 온다(목록의 행은 hkor, isen300).
const R2_IMAGE=/^(aifs|gfs|aigfs|cmc|ecmwf|ecmwf01|ecmw1|ecmw2|icon|ukmo|ukum)_(?:(asia|hkor)_([a-z0-9]+)|korea_isen_\d{3}K)_s(\d{3})_(\d{10})_([a-f0-9]{16})\.webp$/;
// 그림 여러 장을 이어 붙인 묶음 안의 자리 "날짜/해시/시작-길이". 생산 쪽 public_charts/r2.py의 PACK_PLACE와 같다.
const R2_PACK=/^(\d{8}\/[a-f0-9]{16})\/(\d{1,8})-([1-9]\d{0,7})$/;
const R2_PREFIX_MODELS={ecmw1:['ecmwf','ecmwf01'],ecmw2:['ecmwf'],ukum:['ukmo']};
const DRIVE_FILE_ID=/^[A-Za-z0-9_-]{1,200}$/;
const ZERO_ACRAIN_CUTOVER='2026111612';
const UKMO_WINTER_CUTOVER='2026111800';
// 이 사이클부터 가로 합성도(acptot·acrain)는 584x666 패널 3개이고, 세로(acptot1·acrain1)는 같은 패널을 쌓은 것이다.
// 세로 이미지가 없는 런은 가로 이미지에 이 표시를 붙여 화면에서 쌓는다(chart-utils.js).
const STACKABLE_CUTOVER='2026120518';
const STACKED_SUFFIX='#stack3';
// 이 사이클부터 GFS/AIFS/AIGFS는 360 h까지 돌고, ECMWF 00/12Z는 KMA 이미지(240 h까지)를 360 h까지 이어 간다.
const EXTENSION_CUTOVER='2026112212';
// AIFS·AIGFS 3시간 간격(84 h까지)의 첫 사이클. models.js의 AI_3H_START, 생산의 policy.AI_3H_CUTOVER와 같다.
const AI_3H_CUTOVER='2026122906';
// WeatherNext 3(6~84 h)의 첫 사이클. models.js의 WN3_3H_START, 생산의 policy.WN3_3H_CUTOVER와 같다.
const WN3_3H_CUTOVER='2026122912';
// 이 사이클부터 ECMWF 00/12Z 한반도는 KMA가 내는 0~240 h도 0.1도로 직접 만든다.
const KOREA_HIRES_CUTOVER='2026122212';
// 06/18Z 한반도 0.1도는 0.25도 차트(ecmwf)와 따로 생산 쪽 모델 'ecmwf01'로 오고, 뷰어에서는 ECMWF의 고해상도로 쓴다.
const FINE_MODEL='ecmwf01';
// 등온위면 일기도: ECMWF 00/12Z 한반도 0.1도만 직접 만든다(12-24). 온위면마다 산출물 하나(isen280)이고, 어떤 면이 있는지는
// 생산 쪽이 계절마다 정하므로 목록에서 읽는다.
const ISENTROPIC_CUTOVER='2026122412';
const ISENTROPIC_PRODUCT=/^isen(\d{3})$/;
const KOREA_FINE_CUTOVER='2026122206';

// WeatherNext 3은 로그인한 사람에게만 있다(private-access.js). 공개 목록에는 없고 비공개 서버의 목록을 따로 읽는다.
const PRIVATE_MODEL='weathernext';
const PRIVATE_POLL_MS=120000;
const PRIVATE_CHART=/^(gph200|gph300|gph500|gph700|ept850|ept925|wnd850|wnd925|anltpw|anlsfc|surfce|acptot|acrain)_(asia|hkor)$/;
// 2026122406 사이클부터 비공개 목록에는 다른 모델과 같은 모양의 파일 이름이 그대로 온다.
const PRIVATE_IMAGE=/^wn3_(asia|hkor)_([a-z0-9]+)_s(\d{3})_(\d{10})_[a-f0-9]{16}$/;

// AIFS-ENS(앙상블 메뉴)는 목록이 따로다: ensemble/index.json이 사이클을, ensemble/aifsens/{사이클}.{rev}.json이 그림을 적는다.
// 행은 [종류, 변형, 리드 또는 지점, 묶음 자리]. 목록이 커서 이 모델을 처음 물어볼 때부터 읽는다.
const ENSEMBLE_MODEL='aifs_ens';
const ENSEMBLE_FOLDER='aifsens';
const ENSEMBLE_POLL_MS=60000;
const ENSEMBLE_LAST_HOUR=360;
const ENSEMBLE_IMAGE=/^aifs_ens_[a-z0-9_]+_\d{10}\.webp$/;
// 파일 이름은 KIM_EPSG와 같고 앞만 aifs_ens_다(사용자 12-29). 여기 없는 종류는 이름이 종류와 같다.
const ENSEMBLE_NAMES={days:'rain_days',prob:'prob_rain',spgt:'stdv_spgt',nhem:'nhem_spgt'};
const ENSEMBLE_STATION_CHART=/^(srf3|mrf6|lrf6)$/;
const ENSEMBLE_RAIN_CHART=/^(mp03|mp06|mpda|days)$/;
const ENSEMBLE_LEAD_CHARTS={
'prep:prep':['prob'],'stdv:mslp':['stdv','mslp'],'stdv:h500':['stdv','h500'],'stdv:t850':['stdv','t850'],
'spgt:spgt':['spgt'],'nhem:stdv':['nhem','mean'],'nhem:spgt':['nhem']
};

// 뷰어의 산출물 → 생산 쪽 목록의 [종류, 변형]. 변형이 비면 보조 선택값(지점, 기준값, 등고선)이 정한다. 없는 산출물은 null.
function ensembleChart(product){
if(ENSEMBLE_STATION_CHART.test(product?.id) && product.category===product.id) return {kind:product.id,variant:'eps',station:true};
if(ENSEMBLE_RAIN_CHART.test(product?.id) && product.category===product.id) return {kind:product.id};
const found=ENSEMBLE_LEAD_CHARTS[product?.category+':'+product?.id];
return found ? {kind:found[0],variant:found[1],leads:true} : null;
}

// R2 색인으로 보아 기기 시계가 확실히 틀렸을 때 Date.now()에 더하는 보정값.
let clockOffsetMs=0;

function clockNow(){
return Date.now()+clockOffsetMs;
}

function calibrateClock(generatedAt){
const reference=Date.parse(generatedAt);
if(!Number.isFinite(reference)) return;
const local=Date.now();
// generated_at은 항상 과거이므로 시계가 그보다 이르면 틀린 것이다. 생산 실행 사이에는
// 색인이 수십 분 묵을 수 있으므로, 시계가 두 시간 넘게 앞설 때만 틀린 것으로
// 본다. 그보다 작은 차이는 이 시계가 정하는 48시간 구간에 영향이 없다.
clockOffsetMs=local<reference-60000 || local>reference+2*3600000 ? reference-local : 0;
}

function driveUrl(fileId){
return `https://drive.usercontent.google.com/download?id=${fileId}&export=view&authuser=0`;
}

function r2BaseFor(location,explicit){
const value=explicit!==undefined ? explicit :
(typeof global.CDS_PUBLIC_CHARTS_R2_BASE==='string' ? global.CDS_PUBLIC_CHARTS_R2_BASE :
(isLocalHost(location) ? '' : R2_BASE));
if(!value) return '';
try{
const url=new URL(value);
const local=['localhost','127.0.0.1','[::1]'].includes(url.hostname);
if(url.protocol!=='https:' && !(local && url.protocol==='http:') || url.search || url.hash ||
url.username || url.password) return '';
return url.href.endsWith('/') ? url.href : url.href+'/';
}catch(error){
return '';
}
}

function isLocalHost(location){
const host=location?.hostname || '';
return ['localhost','127.0.0.1','[::1]','::1'].includes(host) || host.endsWith('.localhost');
}

function isReplacementProduct(modelId,product){
return ownsProduct(modelId,product) || modelId==='ukmo' && product?.category==='hkor' && ['acptot','acrain'].includes(product.id);
}

function supportsReplacement(modelId,product,runUTC,nowMs=clockNow()){
const month=runUTC?.getUTCMonth?.()+1;
const age=nowMs-runUTC?.getTime?.();
return modelId==='ukmo' && isReplacementProduct(modelId,product) &&
cycleFromDate(runUTC)>=UKMO_WINTER_CUTOVER && age>=0 && age<=48*3600000 &&
(month>=10 || month<=4) && [0,12].includes(runUTC?.getUTCHours?.());
}

// UKMO와 ECMWF 공개 차트(06/18Z, UKMO +156/168 h, ECMWF 00/12Z +252-360 h)는 사이클 후 48시간 동안
// 유지된다. 그 뒤에는 KMA 자체 이미지만 남는다: UKMO는 +144 h, ECMWF 00/12Z는 +240 h까지.
const PUBLIC_WINDOW_MODELS=new Set(['ukmo','ecmwf']);
const PUBLIC_WINDOW_MS=48*3600000;

function publicWindowCurrent(modelId,runUTC,nowMs=clockNow()){
if(!PUBLIC_WINDOW_MODELS.has(modelId)) return true;
const age=nowMs-runUTC?.getTime?.();
return Number.isFinite(age) && age>=0 && age<=PUBLIC_WINDOW_MS &&
(modelId!=='ukmo' || cycleFromDate(runUTC)>=UKMO_WINTER_CUTOVER);
}

function publicWindowExpired(modelId,runUTC,nowMs=clockNow()){
return PUBLIC_WINDOW_MODELS.has(modelId) && nowMs-runUTC?.getTime?.()>PUBLIC_WINDOW_MS;
}

function ukmoCurrent(runUTC,nowMs=clockNow()){
return publicWindowCurrent('ukmo',runUTC,nowMs);
}

function ukmoFullCatalog(runUTC,forecastHour=0){
return cycleFromDate(runUTC)>=UKMO_WINTER_CUTOVER &&
([6,18].includes(runUTC?.getUTCHours?.()) || forecastHour>144);
}

function isModel(modelId){
return MODEL_IDS.has(modelId) || modelId===ENSEMBLE_MODEL;
}

function ecmwfExtension(runUTC,forecastHour){
return Number.isFinite(runUTC?.getTime?.()) && [0,12].includes(runUTC.getUTCHours()) &&
cycleFromDate(runUTC)>=EXTENSION_CUTOVER && forecastHour>240;
}

// 00/12Z에 KMA 이미지와 함께 있는 0.1도 한반도 이미지의 자리인지(만들어졌는지는 koreaHiresState).
function koreaHiresLead(runUTC,forecastHour){
return Number.isFinite(runUTC?.getTime?.()) && [0,12].includes(runUTC.getUTCHours()) &&
cycleFromDate(runUTC)>=KOREA_HIRES_CUTOVER && forecastHour<=240;
}

function usesSource(modelId,runUTC,forecastHour=0){
return isModel(modelId) || (modelId==='ecmwf' &&
Number.isFinite(runUTC?.getTime?.()) && ([6,18].includes(runUTC.getUTCHours()) || ecmwfExtension(runUTC,forecastHour))) ||
(modelId==='ukmo' && ukmoFullCatalog(runUTC,forecastHour));
}

// 기상청에는 없고 이 저장소에만 있는 ECMWF 산출물(등온위면). 이미지 주소는 늘 resolveUrls만 쓴다.
function ownsProduct(modelId,product){
return modelId==='ecmwf' && product?.category==='isen';
}

function supportsProduct(modelId,product){
if(modelId===ENSEMBLE_MODEL) return !!ensembleChart(product);
if(ownsProduct(modelId,product)) return true;
if(!SOURCE_MODEL_IDS.has(modelId) || !['asia','hkor'].includes(product?.category)) return false;
return COMMON_PRODUCTS.has(product.id) ||
(product.category==='asia' ? product.id==='surfce' : ['surfce','acptot','acrain'].includes(product.id));
}

// 이 사이클에서 이 산출물이 자체 생산 이미지로만 있어 보관 기간이 지나면 사라지는지. ECMWF 00/12Z와 UKMO 00/12Z처럼
// 기상청 이미지가 계속 남는 산출물은 뒤쪽 리드나 0.1도 그림이 자체 생산이어도 아니다.
function isTemporaryProduct(modelId,product,runUTC){
// ECMWF 등온위면은 00/12Z도 모두 자체 생산이다. 산출물 표에 자리만 잡아 둔 patternByModel.ecmwf가 있다.
if(modelId==='ecmwf' && product?.category==='isen') return true;
return supportsProduct(modelId,product) &&
(usesSource(modelId,runUTC) || !product.patternByModel?.[modelId]);
}

// 예측시간이 없는 한 장짜리 산출물(EPSgram, 강수량)은 앙상블에만 있다.
function usesForecastHour(modelId,product){
return supportsProduct(modelId,product) && (modelId!==ENSEMBLE_MODEL || !!ensembleChart(product).leads);
}

function parseCycle(cycle){
if(typeof cycle!=='string' || !/^\d{10}$/.test(cycle)) return null;
const date=new Date(Date.UTC(Number(cycle.slice(0,4)),Number(cycle.slice(4,6))-1,
Number(cycle.slice(6,8)),Number(cycle.slice(8,10))));
return cycleFromDate(date)===cycle ? date : null;
}

function cycleFromDate(date){
if(!date || typeof date.getTime!=='function' || !Number.isFinite(date.getTime())) return '';
return [date.getUTCFullYear(),date.getUTCMonth()+1,date.getUTCDate(),date.getUTCHours()]
.map((part,index)=>String(part).padStart(index===0?4:2,'0')).join('');
}

function supportsZeroAccumulation(runUTC){
return cycleFromDate(runUTC)>=ZERO_ACRAIN_CUTOVER;
}

function validHour(model,hour,runUTC){
const extended=cycleFromDate(runUTC)>=EXTENSION_CUTOVER;
const maximum=model==='ukmo'?([6,18].includes(runUTC?.getUTCHours?.())?69:168):
model===FINE_MODEL?144:model==='ecmwf'?([0,12].includes(runUTC?.getUTCHours?.())&&extended?360:144):
model==='icon'?([6,18].includes(runUTC?.getUTCHours?.())?120:180):
['gfs','aifs','aigfs'].includes(model)&&extended?360:240;
if(!Number.isInteger(hour) || hour<0 || hour>maximum) return false;
const sixHourly=(model==='weathernext' && cycleFromDate(runUTC)<WN3_3H_CUTOVER) ||
(['aifs','aigfs'].includes(model) && cycleFromDate(runUTC)<AI_3H_CUTOVER);
if(hour<=84) return hour%(sixHourly?6:3)===0;
return hour===90 || hour===96 || (hour>=108 && hour%12===0);
}

function validUrl(value){
try{
const url=new URL(value);
return typeof value==='string' && value===value.trim() && url.protocol==='https:' && DRIVE_HOSTS.has(url.hostname) &&
!url.username && !url.password && !url.port &&
!Array.from(url.searchParams.keys()).some(key=>/^(access_token|refresh_token|api_key|key|token)$/i.test(key)) &&
(url.hostname==='lh3.googleusercontent.com' ? url.pathname.length>1 : !!url.searchParams.get('id'));
}catch(error){
return false;
}
}

function browserImageCandidates(value){
if(!validUrl(value)) return [];
const url=new URL(value);
if(!['drive.google.com','drive.usercontent.google.com'].includes(url.hostname)) return [];
const id=url.searchParams.get('id');
if(!id || !/^[A-Za-z0-9_-]{1,200}$/.test(id)) return [];
return [...new Set([
`https://lh3.googleusercontent.com/d/${encodeURIComponent(id)}=s0`,
value,
`https://drive.google.com/thumbnail?id=${encodeURIComponent(id)}&sz=w2400`
])];
}

function manifestUrl(location=global.location){
return isLocalHost(location)?'data/public_charts_manifest.json':REMOTE_MANIFEST;
}

function createStore({fetchImpl=(...args)=>global.fetch(...args),location=global.location,r2Base}={}){
const r2Origin=r2BaseFor(location,r2Base);
const access=global.CDSPrivate;
const privateBase=access?.base() || '';
// 'off' 보이지 않음, 'loading', 'login' 다시 로그인 필요, 'ready', 'failed'.
let privateState=privateBase && access.isMember()?'loading':'off';
let privateRuns={};
// 사이클마다 첫 일기도와 전부가 목록에 오른 시각({first,last}). 시간표가 쓴다.
let privateTimes={};
let privateReadAt=-Infinity;
let lastManifest=null;
let entries=new Map();
let byRun=new Map();
let leadsByRun=new Map();
let hiresEntries=new Map();
let fragments=new Map();
let r2Key='';
let source='';
let signature='';
let revision=0;
// 이미지 목록(색인) 상태: 'loading' 처음 불러오는 중, 'ready' 한 번이라도 읽음, 'failed' 한 번도 못 읽음.
let status='loading';
let pending=null;
// 'idle': 아직 아무도 묻지 않음, 그다음은 status와 같다.
let ensembleStatus='idle';
let ensembleRuns=new Map();
let ensemblePending=null;
let ensembleReadAt=-Infinity;
let timer=null;
let lastPollAt=0;
const listeners=new Set();

function notifyChange(){
revision++;
for(const listener of listeners){
try{Promise.resolve(listener()).catch(()=>{});}catch(error){}
}
}

function expireReplacements(){
let changed=false;
for(const [key,row] of entries){
if(publicWindowCurrent(row.model,parseCycle(row.cycle))) continue;
entries.delete(key);
byRun.delete(row.model+'/'+row.cycle);
changed=true;
}
if(changed){
signature=JSON.stringify([...entries].sort(([a],[b])=>a.localeCompare(b)));
notifyChange();
}
return changed;
}

// 앙상블 메뉴가 이 모델을 처음 물으면 목록을 읽기 시작한다.
function wantEnsemble(){
if(ensembleStatus!=='idle') return;
ensembleStatus='loading';
Promise.resolve().then(loadEnsemble).catch(()=>{});
}

async function loadEnsemble(){
if(ensembleStatus==='idle' || Date.now()-ensembleReadAt<ENSEMBLE_POLL_MS) return ensemblePending || false;
ensembleReadAt=Date.now();
ensemblePending=(async()=>{
const before=ensembleStatus;
let changed=false;
try{
if(!r2Origin) throw new Error('No R2 origin');
await withTimeout(30000,async options=>{
const response=await fetchImpl(r2Origin+'ensemble/index.json',{cache:'no-cache',credentials:'omit',...options});
// 첫 생산 전에는 목록 파일이 없다.
if(!response.ok && response.status!==404) throw new Error('HTTP '+response.status);
const cycles=response.ok ? (await response.json())?.cycles || {} : {};
const next=new Map();
await Promise.all(Object.entries(cycles).map(async([cycle,item])=>{
if(!parseCycle(cycle) || !/^[a-f0-9]{16}$/.test(String(item?.rev))) return;
const known=ensembleRuns.get(cycle);
const stage={complete:item.complete===true,updatedAt:item.updated_at};
if(known?.rev===item.rev){next.set(cycle,{...known,...stage});return;}
try{
const run=await fetchJson(`${r2Origin}ensemble/${ENSEMBLE_FOLDER}/${cycle}.${item.rev}.json`,options);
if(run?.model!==ENSEMBLE_FOLDER || run.cycle!==cycle || !Array.isArray(run.charts)) throw new Error('Invalid ensemble list');
next.set(cycle,{rev:item.rev,...stage,places:new Map(run.charts.filter(row=>Array.isArray(row) && R2_PACK.test(String(row[3])))
.map(([kind,variant,place,pack])=>[[kind,variant,place].join('/'),pack]))});
changed=true;
}catch(error){
// 새 목록을 못 읽으면 이 런은 읽어 둔 것을 그대로 쓰고 다음 확인 때 다시 읽는다.
if(known) next.set(cycle,known);
}
}));
changed=changed || next.size!==ensembleRuns.size;
ensembleRuns=next;
});
ensembleStatus='ready';
}catch(error){
if(before!=='ready') ensembleStatus='failed';
}
if(changed || before!==ensembleStatus) notifyChange();
return changed;
})();
try{return await ensemblePending;}
finally{ensemblePending=null;}
}

// 시간표용: 메뉴를 열지 않았어도 목록을 읽고, 사이클마다 다 나왔는지와 마지막으로 올린 시각을 준다. 못 읽었으면 null.
async function readEnsembleRuns(){
wantEnsemble();
await loadEnsemble();
return ensembleStatus==='ready'?Object.fromEntries([...ensembleRuns].map(([cycle,{complete,updatedAt}])=>[cycle,{complete,updatedAt}])):null;
}

function ensembleUrls({product,runUTC,forecastHour=0,detail}){
const chart=ensembleChart(product),cycle=cycleFromDate(runUTC),run=ensembleRuns.get(cycle);
const variant=chart?.variant || detail;
if(!run || !variant || chart.station && !detail) return [];
const place=chart.leads?forecastHour:chart.station?Number(detail):0;
const pack=run.places.get([chart.kind,variant,place].join('/'));
const name=[ENSEMBLE_MODEL,ENSEMBLE_NAMES[chart.kind] || chart.kind,chart.station?place:variant,
...(chart.leads?['s'+String(place).padStart(3,'0')]:[]),cycle].join('_');
return pack ? [`${r2Origin}charts/pack/${pack}/${name}.webp`] : [];
}

// 이 런에 나온 예측시간. 한 장짜리 산출물은 [0]. 보조 선택값은 가리지 않는다.
function ensembleHours({product,runUTC}){
const chart=ensembleChart(product),run=ensembleRuns.get(cycleFromDate(runUTC));
if(!chart || !run) return [];
const found=[...run.places.keys()].map(key=>key.split('/')).filter(([kind,variant])=>kind===chart.kind && (!chart.variant || variant===chart.variant));
return chart.leads ? [...new Set(found.map(key=>Number(key[2])))].sort((a,b)=>a-b) : found.length?[0]:[];
}

// R2 조각(fragment)에는 생산 쪽 리드 목록이 있고, Git 매니페스트는 로컬 규칙으로 대신한다.
function hourAllowed(model,hour,runUTC,leads=leadsByRun){
if(model===ENSEMBLE_MODEL) return Number.isInteger(hour) && hour>=0 && hour<=ENSEMBLE_LAST_HOUR;
const runLeads=leads.get(model+'/'+cycleFromDate(runUTC));
return runLeads ? Number.isInteger(hour) && runLeads.has(hour) : validHour(model,hour,runUTC);
}

function isPrivateImageUrl(value){
return !!privateBase && typeof value==='string' && value.startsWith(privateBase+'weathernext/charts/');
}

function privateRows(){
return Object.entries(privateRuns).flatMap(([cycle,leads])=>Object.entries(leads).flatMap(([lead,charts])=>charts.map(chart=>{
const named=PRIVATE_IMAGE.exec(chart);
if(named && (Number(named[3])!==Number(lead) || named[4]!==cycle)) return null;
const [,product,domain]=PRIVATE_CHART.exec(named ? `${named[2]}_${named[1]}` : chart) || [];
return product && {model:PRIVATE_MODEL,cycle,hour:Number(lead),domain,product,
url:`${privateBase}weathernext/charts/${cycle}/${named ? chart : String(lead).padStart(3,'0')+'_'+chart}.webp`};
}).filter(Boolean)));
}

// 로그인이 확인되기 전에는 'off' 그대로라 화면에 이 모델이 나오지 않는다. 전에 확인된 브라우저만 다시 로그인하라고 알린다.
async function loadPrivate(){
if(!privateBase || Date.now()-privateReadAt<PRIVATE_POLL_MS) return false;
privateReadAt=Date.now();
let state,runs=privateRuns,times=privateTimes;
try{
const {cycles,times:listed}=await access.request('charts/index.json',{timeout:5000});
runs=Object.fromEntries(Object.entries(cycles || {}).filter(([cycle])=>parseCycle(cycle)));
times=listed || {};
state='ready';
}catch(error){
// 한 번 읽은 목록은 잠깐 못 읽어도 그대로 쓴다.
if(!error.login && privateState==='ready') return false;
if(error.login) runs=times={};
state=!access.isMember()?'off':error.login?'login':'failed';
}
const stateChanged=state!==privateState;
privateState=state;
privateRuns=runs;
privateTimes=times;
const changed=replaceManifest(lastManifest);
if(stateChanged && !changed) notifyChange();
return changed;
}

function replaceManifest(manifest){
lastManifest=manifest;
const next=new Map();
const nextHires=new Map();
const conflicts=new Set();
const published=manifest?.models;
const nextLeads=new Map();
for(const [run,leads] of Object.entries(manifest?.leads || {})){
if(R2_RUN.test(run) && Array.isArray(leads)) nextLeads.set(run,new Set(leads.filter(Number.isInteger)));
}
const own=privateRows();
for(const row of [...own,...(Array.isArray(manifest?.charts)?manifest.charts:[]).filter(item=>item?.model!==PRIVATE_MODEL)]){
const fine=row?.model===FINE_MODEL;
if(!row || !(SOURCE_MODEL_IDS.has(row.model) || fine) || row.model!==PRIVATE_MODEL && published?.[row.model]?.published!==true ||
!hourAllowed(row.model,row.hour,parseCycle(row.cycle),nextLeads) || !(ROW_PRODUCTS.has(row.product) || ISENTROPIC_PRODUCT.test(row.product)) ||
!['asia','hkor'].includes(row.domain) || !(validUrl(row.url) || isR2ImageUrl(row.url) || isPrivateImageUrl(row.url))) continue;
const run=parseCycle(row.cycle);
if(!run || !(['cmc',PRIVATE_MODEL].includes(row.model)?[0,12]:[0,6,12,18]).includes(run.getUTCHours())) continue;
if(fine && (row.domain!=='hkor' || ![6,18].includes(run.getUTCHours()) || !publicWindowCurrent('ecmwf',run))) continue;
const isentropic=ISENTROPIC_PRODUCT.test(row.product);
if(isentropic && (row.model!=='ecmwf' || row.domain!=='hkor' || ![0,12].includes(run.getUTCHours()) || row.cycle<ISENTROPIC_CUTOVER)) continue;
const hires=fine || !isentropic && (row.model==='ecmwf' && row.domain==='hkor' && koreaHiresLead(run,row.hour));
if(row.model==='ecmwf' && (!(usesSource(row.model,run,row.hour) || hires || isentropic) || row.cycle<'2026111606' || !publicWindowCurrent('ecmwf',run))) continue;
if(row.model==='icon' && row.cycle<'2026111612') continue;
if(row.model==='ukmo'){
if(!ukmoCurrent(run) || !supportsProduct('ukmo',{category:row.domain,id:row.product==='gph300'?'gph200':row.product.replace(/1$/,'')})) continue;
if(!ukmoFullCatalog(run,row.hour) && !supportsReplacement('ukmo',{category:row.domain,id:row.product.replace(/1$/,'')},run)) continue;
if([0,12].includes(run.getUTCHours()) && (!Number.isFinite(Date.parse(row.kma_confirmed_at)) ||
row.hour>144 && row.kma_reference_hour!==144)) continue;
}
if(row.domain==='asia' && ['acptot','acptot1','acrain','acrain1'].includes(row.product)) continue;
if(row.model==='aigfs' && row.cycle<AIGFS_WINTER_START_CYCLE && ['acptot1','acrain1'].includes(row.product)) continue;
if(row.hour===0 && ['acrain','acrain1'].includes(row.product) && !supportsZeroAccumulation(run)) continue;
const model=fine?'ecmwf':row.model;
const key=[model,row.cycle,row.hour,row.domain,row.product].join('/');
// 뷰어가 쓰는 필드만 남겨 Git과 R2 소스가 같은 스냅숏을 만들게 한다.
const entry={model,cycle:row.cycle,hour:row.hour,domain:row.domain,
product:row.product,url:row.url,...(validUrl(row.fallback) || isR2ImageUrl(row.fallback)?{fallback:row.fallback}:{})};
// 키가 충돌할 때 마지막에 나열된 업로드가 조용히 선택되면 안 된다.
const target=hires?nextHires:next;
if(target.has(key) && JSON.stringify(target.get(key))!==JSON.stringify(entry)) conflicts.add(key);
target.set(key,entry);
}
for(const key of conflicts){next.delete(key);nextHires.delete(key);}
leadsByRun=nextLeads;
const nextSignature=JSON.stringify([...next,...nextHires].sort(([a],[b])=>a.localeCompare(b)));
if(nextSignature===signature) return false;
signature=nextSignature;
entries=next;
hiresEntries=nextHires;
byRun=new Map();
for(const entry of entries.values()){
const key=entry.model+'/'+entry.cycle;
if(!byRun.has(key)) byRun.set(key,[]);
byRun.get(key).push(entry);
}
notifyChange();
return true;
}

function productIds({modelId,product,runUTC,forecastHour=0,variant='normal'}){
if(!supportsProduct(modelId,product) || !Number.isFinite(runUTC?.getTime?.())) return [];
const month=runUTC.getUTCMonth()+1;
if(product.id==='gph200') return [month>=11 || month<=4?'gph300':'gph200'];
if(product.id==='acrain' && forecastHour===0 && !supportsZeroAccumulation(runUTC)) return [];
// 겨울 강수 합성도는 300 hPa보다 한 달 이른 10월에 시작한다.
const winter=month>=10 || month<=4;
if(product.category==='hkor' && ['surfce','acptot'].includes(product.id)){
let verticalVariant=modelId!=='aigfs' || cycleFromDate(runUTC)>=AIGFS_WINTER_START_CYCLE;
return variant==='compare' && winter && verticalVariant
?['acptot1']:['acptot','surfce'];
}
if(product.id==='acrain' && variant==='compare' && winter &&
(modelId!=='aigfs' || cycleFromDate(runUTC)>=AIGFS_WINTER_START_CYCLE)) return ['acrain1'];
return [product.id];
}

// detail은 고른 온위면("280K")이다. 없으면 그 시각에 있는 아무 면이나 찾는다(그 런에 자료가 있는지 볼 때).
function resolveIsentropic({runUTC,forecastHour=0,detail}){
if(!publicWindowCurrent('ecmwf',runUTC)) return [];
const cycle=cycleFromDate(runUTC);
const levels=detail?[parseInt(detail,10)]:isentropicLevels(runUTC).map(level=>parseInt(level,10));
for(const level of levels){
const entry=entries.get(['ecmwf',cycle,forecastHour,'hkor','isen'+level].join('/'));
if(entry) return [entry.url];
}
return [];
}

// 이 런에 나온 온위면("280K"). 아직 하나도 없으면 가장 최근 런의 것, 그것도 없으면 빈 목록.
function isentropicLevels(runUTC){
const wanted=cycleFromDate(runUTC),found=new Map();
for(const row of entries.values()){
const level=ISENTROPIC_PRODUCT.exec(row.product)?.[1];
if(!level) continue;
if(!found.has(row.cycle)) found.set(row.cycle,new Set());
found.get(row.cycle).add(level+'K');
}
return [...(found.get(wanted) || found.get([...found.keys()].sort().pop()) || [])].sort();
}

function resolveUrls(selection){
const {modelId,product,runUTC,forecastHour=0}=selection;
if(modelId===ENSEMBLE_MODEL) return ensembleUrls(selection);
if(ownsProduct(modelId,product)) return resolveIsentropic(selection);
if((!usesSource(modelId,runUTC,forecastHour) && !supportsReplacement(modelId,product,runUTC)) || !hourAllowed(modelId,forecastHour,runUTC) ||
!publicWindowCurrent(modelId,runUTC)) return [];
const cycle=cycleFromDate(runUTC);
if(!parseCycle(cycle) || runUTC.getUTCMinutes() || runUTC.getUTCSeconds() || runUTC.getUTCMilliseconds()) return [];
return urlsFrom(entries,selection,cycle);
}

function urlsFrom(source,selection,cycle){
const {modelId,product,forecastHour=0}=selection;
for(const productId of productIds(selection)){
const entry=source.get([modelId,cycle,forecastHour,product.category,productId].join('/'));
if(entry) return [entry.url];
if(['acptot1','acrain1'].includes(productId) && cycle>=STACKABLE_CUTOVER){
const horizontal=source.get([modelId,cycle,forecastHour,product.category,productId.slice(0,-1)].join('/'));
if(horizontal && (isR2ImageUrl(horizontal.url) || isPrivateImageUrl(horizontal.url))) return [horizontal.url+STACKED_SUFFIX];
}
}
return [];
}

// 고해상도(0.1도) ECMWF 한반도 이미지. 'none': 만들지 않는 자리, 'expired': 48시간 지남, 'missing': 아직 없음, 'ready'.
function koreaHiresState(product,runUTC){
if(product?.category!=='hkor' || !supportsProduct('ecmwf',product) || !Number.isFinite(runUTC?.getTime?.())) return 'none';
const cycle=cycleFromDate(runUTC);
if(cycle<([0,12].includes(runUTC.getUTCHours())?KOREA_HIRES_CUTOVER:KOREA_FINE_CUTOVER)) return 'none';
if(!publicWindowCurrent('ecmwf',runUTC)) return 'expired';
const products=new Set([...productIds({modelId:'ecmwf',product,runUTC}),...productIds({modelId:'ecmwf',product,runUTC,forecastHour:3})]);
return [...hiresEntries.values()].some(row=>row.cycle===cycle && products.has(row.product))?'ready':'missing';
}

function resolveKoreaHires(selection){
const cycle=cycleFromDate(selection.runUTC);
if(selection.product?.category!=='hkor' || !publicWindowCurrent('ecmwf',selection.runUTC)) return [];
// 00/12Z 252~360 h는 처음부터 0.1도 하나뿐이다.
const extension=ecmwfExtension(selection.runUTC,selection.forecastHour || 0);
return urlsFrom(extension?entries:hiresEntries,{...selection,modelId:'ecmwf'},cycle);
}

function replacementFallbacks(value){
const stacked=typeof value==='string' && value.endsWith(STACKED_SUFFIX);
if(stacked) value=value.slice(0,-STACKED_SUFFIX.length);
let id;
try{id=new URL(value).searchParams.get('id');}catch(error){return [];}
const row=[...entries.values(),...hiresEntries.values()].find(row=>row.url===value) ||
(id ? [...entries.values()].find(row=>{try{return new URL(row.url).searchParams.get('id')===id;}catch(error){return false;}}) : null);
if(!row) return [];
const result=[];
// R2 사본(묶음에 든 것 포함)을 불러오지 못하면 따로 저장된 같은 이미지로 대체한다.
if(isR2ImageUrl(row.fallback)) result.push(row.fallback+(stacked?STACKED_SUFFIX:''));
else if(row.fallback) result.push(...(browserImageCandidates(row.fallback).length?browserImageCandidates(row.fallback):[row.fallback]));
if(row.model==='ukmo' && !ukmoFullCatalog(parseCycle(row.cycle),row.hour)){
const product=row.product.replace(/1$/,'');
result.push(`https://data.kma.go.kr/CHT/GDPS/${row.cycle.slice(0,6)}/${row.cycle.slice(6,8)}/ukum_erly_hkor_${product}_s${String(row.hour).padStart(3,'0')}_${row.cycle}.png`);
}
return result;
}

function readyHours(selection){
if(selection.modelId===ENSEMBLE_MODEL) return ensembleHours(selection);
const rows=byRun.get(selection.modelId+'/'+cycleFromDate(selection.runUTC)) || [];
return [...new Set(rows.map(row=>row.hour))].filter(hour=>
resolveUrls({...selection,forecastHour:hour}).length>0
).sort((a,b)=>a-b);
}

function readyCycles(modelId,product){
if(modelId===ENSEMBLE_MODEL) wantEnsemble();
const cycles=new Set(modelId===ENSEMBLE_MODEL?ensembleRuns.keys():[]);
for(const row of entries.values()){
if(row.model===modelId) cycles.add(row.cycle);
}
return [...cycles].filter(cycle=>!product || readyHours({modelId,product,runUTC:parseCycle(cycle)}).length)
.sort().reverse();
}

function hasPublishedCharts(modelId){
return readyCycles(modelId).length>0;
}

function withTimeout(ms,task){
const controller=typeof global.AbortController==='function'?new global.AbortController():null;
const timeout=controller?global.setTimeout(()=>controller.abort(),ms):null;
return task(controller?{signal:controller.signal}:{}).finally(()=>{
if(timeout!==null) global.clearTimeout(timeout);
});
}

async function fetchJson(url,options){
const response=await fetchImpl(url,{credentials:'omit',...options});
if(!response.ok) throw new Error('HTTP '+response.status);
return response.json();
}

function r2ImageUrl(model,cycle,name){
const match=R2_IMAGE.exec(typeof name==='string'?name:'');
if(!r2Origin || !match || !(R2_PREFIX_MODELS[match[1]] || [match[1]]).includes(model) || match[5]!==cycle) return '';
return `${r2Origin}charts/${model}/${cycle}/${name}`;
}

// 묶음에 든 그림의 주소. 다른 그림처럼 파일 이름으로 끝나는 이름표일 뿐, 이 주소의 파일은 서버에 없다.
// 실제로는 packedImage가 알려 주는 묶음의 한 구간을 읽는다(chart-utils.js).
function packedImageUrl(model,cycle,place,name){
return R2_PACK.test(typeof place==='string'?place:'') && r2ImageUrl(model,cycle,name) ? `${r2Origin}charts/pack/${place}/${name}` : '';
}

// 묶음에 든 그림이면 {url: 묶음 주소, offset, length}, 아니면 null.
function packedImage(value){
const base=r2Origin+'charts/pack/';
if(!r2Origin || typeof value!=='string' || !value.startsWith(base)) return null;
const parts=value.slice(base.length).split(/[?#]/)[0].split('/');
const place=R2_PACK.exec(parts.slice(0,3).join('/'));
return place && parts.length===4 && (R2_IMAGE.test(parts[3]) || ENSEMBLE_IMAGE.test(parts[3])) ?
{url:`${base}${place[1]}.bin`,offset:Number(place[2]),length:Number(place[3])} : null;
}

function isR2ImageUrl(value){
if(packedImage(value)) return true;
if(!r2Origin || typeof value!=='string' || !value.startsWith(r2Origin+'charts/')) return false;
const parts=value.slice(r2Origin.length+7).split('/');
return parts.length===3 && R2_RUN.test(parts[0]+'/'+parts[1]) && !!r2ImageUrl(parts[0],parts[1],parts[2]);
}

function fragmentRows(model,cycle,fragment){
return fragment.charts.map(item=>{
if(!Array.isArray(item) || item.length<4 || item.length>5 || !DRIVE_FILE_ID.test(String(item[3]))) return null;
// "r2_..."는 R2에만 저장된 이미지를 뜻한다: 대체할 Drive 파일이 없다.
const r2Only=String(item[3]).startsWith('r2_');
const row={model,cycle,hour:item[0],domain:item[1],product:item[2]};
let sources=r2Only?[]:[driveUrl(item[3])];
const extra=item[4];
if(extra && typeof extra==='object'){
for(const name of R2_EXTRA_FIELDS) if(name in extra) row[name]=extra[name];
// R2의 이미지는 사용자 도메인에서 불러온다: 묶음에 들었으면 묶음에서, 아니면 그림 한 장짜리 파일에서.
// 그다음 자리(한 장짜리 파일이나 Drive 사본)는 대체용으로 남는다.
sources=[packedImageUrl(model,cycle,extra.pack,extra.r2 || String(item[3]).slice(3)+'.webp'),
r2ImageUrl(model,cycle,extra.r2),...sources].filter(Boolean);
}
if(!sources.length) return null;
row.url=sources[0];
if(sources[1]) row.fallback=sources[1];
return row;
});
}

// 작은 색인을 확인하고 리비전이 바뀐 조각만 내려받는다. 읽지 못하거나
// 색인과 맞지 않는 조각은 그 런에만 영향을 준다: 그 런은 이미 불러온 사본을 유지하거나
// 다음 확인에서 읽힐 때까지 숨겨진다. 쓸 수 있는 런이 하나도 없을 때만 예외를 던지므로
// 호출하는 쪽은 이번 확인에서 마지막 스냅숏을 유지한다.
async function loadR2(options){
const index=await fetchJson(r2Origin+'manifest/index.json',{cache:'no-cache',...options});
if(index?.schema!==R2_SCHEMA || index.images!=='drive' || !index.runs || typeof index.runs!=='object' ||
Array.isArray(index.runs) || !index.models || typeof index.models!=='object') throw new Error('Unsupported R2 index');
const runs=Object.entries(index.runs).filter(([run,item])=>R2_RUN.test(run) &&
/^[a-f0-9]{16}$/.test(String(item?.rev)) && Number.isInteger(item?.count));
const fetched=new Map();
const missing=runs.filter(([run,item])=>fragments.get(run)?.rev!==item.rev);
for(let start=0;start<missing.length;start+=R2_FETCH_CONCURRENCY){
await Promise.all(missing.slice(start,start+R2_FETCH_CONCURRENCY).map(async([run,item])=>{
const [,model,cycle]=run.match(R2_RUN);
try{
const fragment=await fetchJson(`${r2Origin}manifest/runs/${model}/${cycle}.${item.rev}.json`,options);
if(fragment?.schema!==R2_SCHEMA || fragment.model!==model || fragment.cycle!==cycle ||
fragment.images!=='drive' || !Array.isArray(fragment.leads) || !Array.isArray(fragment.charts) ||
fragment.charts.length!==item.count) throw new Error('Invalid R2 fragment');
fetched.set(run,{rev:item.rev,rows:fragmentRows(model,cycle,fragment),leads:fragment.leads});
}catch(error){
// 이 런은 이전 사본이 있으면 유지하고, 다음 확인 때 다시 읽는다.
}
}));
}
if(runs.length && runs.every(([run])=>!fetched.has(run) && !fragments.has(run)))
throw new Error('No R2 fragment could be read');
calibrateClock(index.generated_at);
for(const [run,value] of fetched) fragments.set(run,value);
const live=new Set(runs.map(([run])=>run));
for(const run of [...fragments.keys()]) if(!live.has(run)) fragments.delete(run);
const usable=runs.filter(([run])=>fragments.has(run));
const key=JSON.stringify([index.models,usable.map(([run])=>[run,fragments.get(run).rev])]);
if(key===r2Key && source==='r2') return false;
r2Key=key;
const charts=[];
const leads={};
for(const [run] of usable){
const value=fragments.get(run);
charts.push(...value.rows.filter(Boolean));
leads[run]=value.leads;
}
return replaceManifest({models:index.models,charts,leads});
}

async function loadGit(){
return withTimeout(12000,async options=>{
try{
const baseUrl=manifestUrl(location);
const requestUrl=baseUrl===REMOTE_MANIFEST?`${baseUrl}?t=${Math.floor(Date.now()/15000)}`:baseUrl;
const response=await fetchImpl(requestUrl,{cache:'no-store',credentials:'omit',...options});
if(!response.ok){
return {ok:false,changed:response.status===404?replaceManifest(null):false,source:'git'};
}
let manifest;
try{ manifest=await response.json(); }
catch(error){ return {ok:false,changed:replaceManifest(null),source:'git'}; }
source='git';
r2Key='';
return {ok:true,changed:replaceManifest(manifest),source:'git'};
}catch(error){
return {ok:false,changed:false,source:'git'};
}
});
}

async function loadPublic(){
if(r2Origin){
try{
const changed=await withTimeout(30000,options=>loadR2(options));
source='r2';
return {ok:true,changed,source:'r2'};
}catch(error){
// 이미지는 R2에만 있고 Git 매니페스트는 더 이상 공개되지 않으므로, R2에 문제가 있으면
// 마지막 스냅숏을 유지하고 다음 확인 때 R2를 다시 시도한다.
return {ok:false,changed:false,source:'r2'};
}
}
// R2 주소가 없으면(로컬 개발) 함께 들어 있는 Git 매니페스트를 소스로 쓴다.
return loadGit();
}

async function load(){
const [result,ensemble]=await Promise.all([loadCharts(),loadEnsemble()]);
return ensemble ? {...result,changed:true} : result;
}

async function loadCharts(){
expireReplacements();
if(pending) return pending;
pending=(async()=>{
const [result,own]=await Promise.all([loadPublic(),loadPrivate()]);
return own ? {...result,changed:true} : result;
})();
try{
const result=await pending;
// 처음 불러오기에 실패하면(읽은 목록이 하나도 없으면) 버튼을 회색으로 바꾸도록 알린다.
// 한 번이라도 읽었으면 'ready'를 유지한다(이후 실패는 마지막 목록을 그대로 쓴다).
const next=result?.ok || entries.size || status==='ready' ? 'ready' : 'failed';
if(next!==status){
status=next;
if(!result?.changed) notifyChange();
}
return result;
}
finally{ pending=null; }
}

function stopPolling(){
if(timer!==null) global.clearInterval(timer);
timer=null;
}

function startPolling(onChange,{isActive=()=>false}={}){
if(typeof onChange==='function') listeners.add(onChange);
if(timer===null){
lastPollAt=Date.now();
timer=global.setInterval(()=>{
if(global.document?.visibilityState==='hidden') return;
if(!isActive() && Date.now()-lastPollAt<60000) return;
lastPollAt=Date.now();
return load();
},20000);
}
return load();
}

return {isModel,usesSource,usesForecastHour,ukmoFullCatalog,ukmoCurrent,publicWindowCurrent,publicWindowExpired,isReplacementProduct,supportsReplacement,supportsProduct,ownsProduct,isentropicLevels,supportsZeroAccumulation,hasPublishedCharts,resolveUrls,ecmwfExtension,koreaHiresState,resolveKoreaHires,replacementFallbacks,readyHours,readyCycles,
isPrivateImageUrl,packedImage,readEnsembleRuns,getPrivateState:()=>privateState,getPrivateTimes:()=>privateTimes,
getPrivateLoginUrl:back=>access.loginUrl(back),isTemporaryProduct,load,startPolling,stopPolling,getRevision:()=>revision,getStatus:modelId=>modelId===ENSEMBLE_MODEL ? (wantEnsemble(),ensembleStatus) : status,getSource:()=>source,getR2Base:()=>r2Origin};
}

global.CDSPublicCharts=Object.assign(createStore(),{createStore,manifestUrl,browserImageCandidates,clockNow});
})(typeof window!=='undefined'?window:globalThis);
