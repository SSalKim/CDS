(function(){
'use strict';
const config=window.CDS_USAGE_CONFIG || {};
const queue=[];
let timer=null;
let sending=false;
let retryAfter=0;
let failures=0;
const CLIENT_KEY='cds.usage.client';
const SESSION_KEY='cds.usage.session';
const SESSION_IDLE_MS=30*60000;
// 전송에 실패한 묶음을 다시 보내기까지 기다리는 시간. 다 써도 안 되면 그 묶음은 버린다.
const RETRY_DELAYS_MS=[5000,15000,60000,180000,300000];
// 서버는 하루 지난 기록을 받지 않는다.
const MAX_AGE_MS=23*3600000;
const clean=(value,limit=100)=>typeof value==='string' ? value.trim().slice(0,limit) : '';

function isAllowed(){
try{
return localStorage.getItem('cds.analytics.optout')!=='1' && navigator.globalPrivacyControl!==true &&
navigator.doNotTrack!=='1' && window[`ga-disable-${config.measurementId}`]!==true;
}
catch(error){
return navigator.globalPrivacyControl!==true && navigator.doNotTrack!=='1' && window[`ga-disable-${config.measurementId}`]!==true;
}
}

function setEnabled(enabled){
try{
localStorage.setItem('cds.analytics.optout',enabled ? '0' : '1');
}
catch(error){}
window[`ga-disable-${config.measurementId}`]=!enabled;
if(!enabled){
queue.length=0;
try{localStorage.removeItem(CLIENT_KEY);localStorage.removeItem(SESSION_KEY);}
catch(error){}
if(timer) clearTimeout(timer);
timer=null;
}
}

function endpoint(){
if(!config.enabled || !config.endpoint) return null;
try{
const url=new URL(config.endpoint,location.href);
return (url.protocol==='https:' || (url.protocol==='http:' && ['localhost','127.0.0.1'].includes(url.hostname))) &&
url.pathname==='/collect' && !url.username && !url.password ? url.href : null;
}
catch(error){return null;}
}

function randomDigits(){
return String(crypto.getRandomValues(new Uint32Array(1))[0]);
}

function gaCookieClient(){
try{return /(?:^|;\s*)_ga=GA\d+\.\d+\.(\d{1,20}\.\d{1,20})(?:;|$)/.exec(document.cookie || '')?.[1] || '';}
catch(error){return '';}
}

// 브라우저 식별자는 이 브라우저에 저장한 익명 값이다. 처음 만들 때 Analytics 쿠키가 있으면 그 값을 이어받아
// 기존 방문자 기록과 이어지고, Analytics가 차단돼 있으면 무작위로 만든다. 세션은 30분 동안 전송이 없으면 새로 시작한다.
function getIdentity(){
try{
const now=Date.now();
let client=localStorage.getItem(CLIENT_KEY);
if(!/^\d{1,20}\.\d{1,20}$/.test(client || '')){
client=gaCookieClient() || `${randomDigits()}.${Math.floor(now/1000)}`;
localStorage.setItem(CLIENT_KEY,client);
if(localStorage.getItem(CLIENT_KEY)!==client) return null;
}
let session=null;
try{session=JSON.parse(localStorage.getItem(SESSION_KEY) || 'null');}
catch(error){}
let id=session && /^\d{1,20}$/.test(session.id) && now-Number(session.at)<SESSION_IDLE_MS ? session.id : randomDigits();
localStorage.setItem(SESSION_KEY,JSON.stringify({id,at:now}));
return {client_id:client,session_id:id};
}
catch(error){return null;}// 저장소를 못 쓰면 방문자를 구분할 수 없으므로 세지 않는다.
}

function deviceClass(){
const agent=navigator.userAgent||'';
if(/iPad|Tablet/i.test(agent) || (navigator.platform==='MacIntel' && navigator.maxTouchPoints>1))return 'tablet';
if(navigator.userAgentData?.mobile || /Mobi|iPhone|Android/i.test(agent))return /Android/i.test(agent)&&!/Mobi/i.test(agent)?'tablet':'mobile';
return 'desktop';
}

function schedule(){
if(!timer && queue.length){timer=setTimeout(()=>{timer=null;void flush();},Math.max(3000,retryAfter-Date.now()));}
}

async function flush(){
const target=endpoint();
if(sending || !queue.length || !target || !isAllowed()) return;
const oldest=Date.now()-MAX_AGE_MS;
for(let index=queue.length-1;index>=0;index--){
if(queue[index].occurred_at<oldest) queue.splice(index,1);
}
if(!queue.length) return;
const id=getIdentity();
if(!id){queue.length=0;return;}
sending=true;
const batch=queue.splice(0,12);
let retry=false;
try{
// sent_at으로 서버가 이 기기의 시계 오차를 보정한다.
const response=await fetch(target,{method:'POST',credentials:'omit',keepalive:true,
headers:{'Content-Type':'application/json'},body:JSON.stringify({version:1,...id,sent_at:Date.now(),events:batch})});
if(response.status===429){
retryAfter=Date.now()+60000;
retry=true;
}
else if(response.status>=500) retry=true;
else failures=0;
}
catch(error){
/* 통계 전송이 차트 표시를 방해하면 안 되며, 오프라인 열람 기록은 남기지 않는다. */
retry=navigator.onLine!==false;
}
finally{
if(retry && isAllowed()){
if(failures<RETRY_DELAYS_MS.length){
retryAfter=Math.max(retryAfter,Date.now()+RETRY_DELAYS_MS[failures++]);
queue.unshift(...batch);
queue.splice(100);
}
else failures=0;
}
sending=false;
schedule();
}
}

// 화면의 보기 방식. 예측경향은 슬라이더·달력을 하나로, 그 밖의 단일 화면 변형(nmsc 등)은 기본으로 본다.
function viewMode(context){
if(context==='compare' || context==='overview') return context;
return String(context || '').startsWith('trend') ? 'trend' : 'single';
}

const slug=value=>String(value ?? '').replace(/[^a-z0-9_-]+/gi,'_').replace(/^_+|_+$/g,'').slice(0,60);

function stampToUtc(value){
const match=/^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})?$/.exec(String(value || ''));
return match ? `${match[1]}-${match[2]}-${match[3]}T${match[4]}:${match[5] || '00'}:00.000Z` : '';
}

// 일기도 조회는 그대로, 레이더·태풍 모델예측·주간예보가이던스·수치모델종합검증은 일기도와 같은 모양의 기록으로 바꾼다. 그 밖의 이벤트는 세지 않는다.
function usageView(name,params){
if(name==='cds_product_view') return ['view',params];
if(name==='cds_product_missing') return ['missing',params];
if(name==='radar_view'){
const ids=String(params.radar_key || '').split('|');
return ['view',{menu:'radar',category:slug(ids[0]),product_id:slug(ids.join('_')),product_label:params.radar_label,
model_id:'kma_radar',model_name:'레이더',run_utc:params.frame_utc,valid_utc:params.frame_utc,image_source:params.image_source}];
}
if(name==='vtg_storm_view' || name==='vtg_image_load_failed'){
const time=stampToUtc(params.data_time);
return [name==='vtg_storm_view' ? 'view' : 'missing',{menu:'typhoon',category:slug(params.storm_stage) || 'TYP',
product_id:slug([params.storm_year,params.storm_stage,params.storm_number,params.storm_name].join('_')),product_label:params.storm_label,
model_id:'vtg',model_name:'VTG',run_utc:time,valid_utc:time,detail_token:String(params.fcst_hours || ''),
detail_label:params.forecast_range,image_source:params.image_source}];
}
// 가이던스는 한 지점·한 기준 사이클이 한 장이다. 이미지가 아니라서 로딩 시간은 넣지 않고(평균 로딩은 이미지 기준),
// 직접 넣은 위경도는 개인 위치일 수 있어 「사용자 지점」이라는 것만 남긴다.
if(name==='guidance_view'){
const station=Boolean(params.station_id);
return ['view',{menu:'guidance',category:station ? 'station' : 'point',product_id:'meteogram',product_label:'Forecast Meteogram',
model_id:'guidance',model_name:'가이던스',run_utc:params.run_utc,valid_utc:params.run_utc,
detail_token:station ? slug(params.station_id) : '',detail_label:station ? params.station_label : '',image_source:'r2_data'}];
}
// 종합검증은 구분(지상/고층)과 지점이 한 장이고, 초기시각 자리에는 순위가 나온 가장 최근 초기일이 들어간다.
if(name==='verify_view'){
return ['view',{menu:'verify',category:params.group==='upper' ? 'upper' : 'surface',product_id:'verification',product_label:'Forecast Verification',
model_id:'verify',model_name:'종합검증',run_utc:params.run_utc,valid_utc:params.run_utc,
detail_token:slug(params.station_id),detail_label:params.station_id ? params.station_label : '',image_source:'r2_data'}];
}
return null;
}

function isBot(){
return /bot\b|crawler|spider|lighthouse/i.test(navigator.userAgent || '');
}

function record(name,raw){
const view=usageView(name,raw || {});
if(!view || !endpoint() || !isAllowed() || isBot()) return;
if(document.visibilityState==='hidden' || queue.length>=100 || !window.crypto?.randomUUID) return;
const [outcome,params]=view;
const lead=Number(params.forecast_hour);
const event={event_id:crypto.randomUUID(),occurred_at:Date.now(),outcome,
menu:clean(params.menu,30),region:clean(params.category,40),product_id:clean(params.product_id,60),
product_label:clean(params.product_label || params.product_name),model_id:clean(params.model_id,50),
model_label:clean(params.model_name,80),run_utc:clean(params.run_utc,30),valid_utc:clean(params.valid_utc,30),
forecast_hour:params.forecast_hour!==undefined && Number.isFinite(lead) ? lead : null,
detail_token:clean(params.detail_token,60),detail_label:clean(params.detail_label,80),view_context:params.view_context==='compare' ? 'compare' : 'single',
view_mode:viewMode(params.view_context),screen_category:clean(params.screen_category,40),
image_source:clean(params.image_source,60),loaded_count:Number(params.loaded_count || 0),
expected_count:Number(params.url_count || 0),load_ms:Number.isFinite(params.load_ms) ? params.load_ms : null,
device_class:deviceClass()};
if(!event.model_id || !event.product_id || !event.region || !event.run_utc) return;
queue.push(event);
schedule();
}

window.addEventListener('pagehide',()=>{void flush();});
document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='hidden') void flush();});
window.CDSUsage={record,flush,isAllowed,setEnabled};
})();
