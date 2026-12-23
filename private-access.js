/* 로그인한 사람에게만 보이는 WeatherNext 3(12-23 사용자: 나머지에게는 있는 줄도 모르게).
   자료는 생산 저장소의 cloudflare/private.js가 로그인을 확인하고 내준다. 로그인 주소(…/login)가 끝나면 wn3=1을 붙여 뷰어로 돌려보내고,
   그 표시가 있는 브라우저만 비공개 서버에 묻는다. 로그인이 확인되기 전에는 어느 화면에도 아무것도 나오지 않는다.
   한 번 확인된 브라우저(member)에서는 로그인이 끝났을 때 다시 로그인하라고 알린다. wn3=0은 표시를 지운다. */
(function(global){
'use strict';

const BASE='https://wn.uzo1o1.party/';
const STORE='cdsMeteogramWn3';
const MEMBER='member';

function stored(){
try{return global.localStorage.getItem(STORE);}
catch(error){return null;}
}

function readAddress(){
try{
const address=new URLSearchParams(global.location?.search || '');
const wanted=address.get('wn3');
if(wanted==='0') global.localStorage.removeItem(STORE);
if(wanted==='1' && stored()!==MEMBER) global.localStorage.setItem(STORE,'1');
// 주소를 그대로 공유해도 드러나지 않게 지운다. 샘플 화면은 이 값을 직접 읽는다.
if(wanted!==null && address.get('sample')!=='1'){
address.delete('wn3');
const rest=address.toString();
global.history?.replaceState(null,'',global.location.pathname+(rest?'?'+rest:'')+global.location.hash);
}
}
catch(error){}
}

/* 물어볼 서버 주소. 묻지 않을 브라우저면 ''. */
function base(){
if(typeof global.CDS_PRIVATE_BASE==='string') return global.CDS_PRIVATE_BASE;
if(['localhost','127.0.0.1','[::1]'].includes(global.location?.hostname)) return '';
return ['1',MEMBER].includes(stored())?BASE:'';
}

function isMember(){
return stored()===MEMBER;
}

/* 로그인하지 않았으면 Access가 로그인 화면으로 돌리므로 그 응답을 login 오류로 알린다. */
async function request(path,{range,timeout=15000,read='json'}={}){
const control=new AbortController();
const timer=setTimeout(()=>control.abort(),timeout);
try{
const response=await global.fetch(`${base()}weathernext/${path}`,{signal:control.signal,credentials:'include',redirect:'manual',cache:'no-store',
headers:range?{Range:`bytes=${range[0]}-${range[1]}`}:{}});
if(response.type==='opaqueredirect' || response.status===401 || response.status===403) throw Object.assign(new Error('로그인 필요'),{login:true});
if(!response.ok) throw new Error(`HTTP ${response.status}`);
const value=await response[read]();
try{global.localStorage.setItem(STORE,MEMBER);}
catch(error){}
return value;
}
finally{clearTimeout(timer);}
}

function loginUrl(back){
return `${base()}login?back=${encodeURIComponent(back)}`;
}

readAddress();
global.CDSPrivate={base,isMember,request,loginUrl};
})(typeof window!=='undefined'?window:globalThis);
