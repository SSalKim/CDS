const HOURLY_MODEL_CYCLES=[
0,1,2,3,4,5,6,7,8,9,10,11,
12,13,14,15,16,17,18,19,20,21,22,23
];

const HALF_HOURLY_MODEL_CYCLES=[
0,0.5,1,1.5,2,2.5,3,3.5,4,4.5,5,5.5,
6,6.5,7,7.5,8,8.5,9,9.5,10,10.5,11,11.5,
12,12.5,13,13.5,14,14.5,15,15.5,16,16.5,17,17.5,
18,18.5,19,19.5,20,20.5,21,21.5,22,22.5,23,23.5
];

// AIFS·AIGFS 일기도가 84 h까지 3시간 간격이 되는 첫 사이클(생산 저장소의 policy.AI_3H_CUTOVER와 같아야 한다).
// public-charts.js의 AI_3H_CUTOVER도 함께 바꾼다.
const AI_3H_START="2026-12-29T06:00:00Z";
// WeatherNext 3은 이 사이클부터 6~84 h가 3시간 간격이다(생산의 policy.WN3_3H_CUTOVER, public-charts.js의 WN3_3H_CUTOVER와 같다).
const WN3_3H_START="2026-12-30T00:00:00Z";

const MODELS={

aifs:{
name:"ECMWF AIFS-Single (N320)",
timelineName:"AIFS",
source:"public_charts",
cycles:[0,6,12,18],
forecastRules:[{cycles:[0,6,12,18],from:AI_3H_START,max:360,stepSchemeKey:"0,6,12,18_3h"},{cycles:[0,6,12,18],from:"2026-11-22T12:00:00Z",max:360},{cycles:[0,6,12,18],max:240}],
stepSchemeByCycleGroup:{"0,6,12,18":[
{start:0,end:96,step:6},{start:108,end:360,step:12}
],"0,6,12,18_3h":[
{start:0,end:84,step:3},{start:90,end:96,step:6},{start:108,end:360,step:12}
]}
},

gfs:{
name:"NCEP GFS (C768 L127)",
timelineName:"GFS",
source:"public_charts",
cycles:[0,6,12,18],
forecastRules:[{cycles:[0,6,12,18],from:"2026-11-22T12:00:00Z",max:360},{cycles:[0,6,12,18],max:240}],
stepSchemeByCycleGroup:{"0,6,12,18":[
{start:0,end:84,step:3},{start:90,end:96,step:6},{start:108,end:360,step:12}
]}
},

aigfs:{
name:"NCEP AIGFS (0.25\u00b0)",
timelineName:"AIGFS",
source:"public_charts",
cycles:[0,6,12,18],
forecastRules:[{cycles:[0,6,12,18],from:AI_3H_START,max:360,stepSchemeKey:"0,6,12,18_3h"},{cycles:[0,6,12,18],from:"2026-11-22T12:00:00Z",max:360},{cycles:[0,6,12,18],max:240}],
stepSchemeByCycleGroup:{"0,6,12,18":[
{start:0,end:96,step:6},{start:108,end:360,step:12}
],"0,6,12,18_3h":[
{start:0,end:84,step:3},{start:90,end:96,step:6},{start:108,end:360,step:12}
]}
},

weathernext:{
name:"Google DeepMind (WeatherNext3 Mean)",
timelineName:"WN3",
source:"public_charts",
cycles:[0,12],
forecastRules:[{cycles:[0,12],from:WN3_3H_START,max:240,stepSchemeKey:"0,12_3h"},{cycles:[0,12],max:240}],
stepSchemeByCycleGroup:{"0,12":[
{start:6,end:96,step:6},{start:108,end:240,step:12}
],"0,12_3h":[
{start:6,end:84,step:3},{start:90,end:96,step:6},{start:108,end:240,step:12}
]}
},

cmc:{
name:"CMC GDPS (GEM 0.135\u02da L84)",
timelineName:"CMC",
source:"public_charts",
cycles:[0,12],
forecastRules:[{cycles:[0,12],max:240}],
stepSchemeByCycleGroup:{"0,12":[
{start:0,end:84,step:3},{start:90,end:96,step:6},{start:108,end:240,step:12}
]}
},

icon:{
name:"DWD ICON (R03B07 L120)",
timelineName:"ICON",
source:"public_charts",
cycles:[0,6,12,18],
forecastRules:[{cycles:[0,12],max:180},{cycles:[6,18],max:120}],
stepSchemeByCycleGroup:{
"0,12":[{start:0,end:84,step:3},{start:90,end:96,step:6},{start:108,end:180,step:12}],
"6,18":[{start:0,end:84,step:3},{start:90,end:96,step:6},{start:108,end:120,step:12}]
}
},

kim_gdps:{
name:"GDAPS_KIM",
folder:"KIMG",
archiveStart:"2020-09-28",
cycles:[0,6,12,18],
forecastRules:[
{cycles:[0,12],until:"2025-05-13",max:288},
{from:"2025-05-14",until:"2026-06-11",cycles:[0,12],max:360},
{from:"2026-06-12",cycles:[0,12],max:288},
{cycles:[6,18],max:84}
],
stepSchemeByCycleGroup:{
"0,12":[
{start:0,end:84,step:3},
{start:90,end:96,step:6},
{start:108,end:360,step:12}
],
"6,18":[
{start:0,end:84,step:3}
]
}
},

um_gdps:{
name:"GDAPS_UM",
folder:"GDPS",
archiveStart:"2005-12-02",
archiveEnd:"2026-04-01",
cycles:[0,6,12,18],
cycleAvailability:[
{until:"2011-05-22",cycles:[0,12]},
{from:"2011-05-23",cycles:[0,6,12,18]}
],
forecastRules:[
{until:"2010-05-13",cycles:[0,12],max:240},
{from:"2010-05-14",until:"2013-09-30",cycles:[0,12],max:252},
{from:"2013-10-01",cycles:[0,12],max:288},
{from:"2011-05-23",until:"2013-09-30",cycles:[6,18],max:72,stepSchemeKey:"6,18_legacy"},
{from:"2013-10-01",cycles:[6,18],max:84}
],
stepSchemeByCycleGroup:{
"0,12":[
{start:0,end:84,step:3},
{start:90,end:96,step:6},
{start:108,end:288,step:12}
],
"6,18":[
{start:0,end:84,step:3}
],
"6,18_legacy":[
{start:0,end:72,step:6}
]
}
},

ecmwf:{
name:"ECMWF IFS (TCo1279 L137)",
timelineName:"ECMWF",
folder:"ECMW",
archiveStart:"2013-01-28",
cycles:[0,6,12,18],
cycleAvailability:[
{until:"2026-11-15",cycles:[0,12]},
{from:"2026-11-16",cycles:[0,6,12,18]}
],
forecastRules:[
// 11-22 12Z부터 공개 차트가 KMA의 00/12Z 이미지(240 h까지)를 252-360 h로 이어 준다.
{cycles:[0,12],from:"2026-11-22T12:00:00Z",max:360},
{cycles:[0,12],max:240},
{from:"2026-11-16",cycles:[6,18],max:144}
],
stepSchemeByCycleGroup:{
"0,12":[
{start:0,end:84,step:3},
{start:90,end:96,step:6},
{start:108,end:360,step:12}
],
"6,18":[
{start:0,end:84,step:3},
{start:90,end:96,step:6},
{start:108,end:144,step:12}
]
}
},

ukmo:{
name:"UKMO (UM N1280 L70)",
timelineName:"UKUM",
folder:"GDPS",
archiveStart:"2025-11-30",
cycles:[0,12],
cycleAvailability:[
{until:"2026-11-17",cycles:[0,12]},
{from:"2026-11-18",cycles:[0,6,12,18]}
],
forecastRules:[
{cycles:[0,12],from:"2026-11-18",max:168},
{cycles:[6,18],from:"2026-11-18",max:69},
{cycles:[0,12],until:"2026-11-17",max:144}
],
stepSchemeByCycleGroup:{
"0,12":[
{start:0,end:84,step:3},
{start:90,end:96,step:6},
{start:108,end:168,step:12}
],
"6,18":[{start:0,end:69,step:3}]
}
},

kim_rdps:{
name:"RDAPS_KIM",
folder:"KIMR1",
archiveStart:"2022-05-12",
cycles:[0,6,12,18],
forecastRules:[
{from:"2024-06-27",cycles:[0,12],max:120},
{from:"2022-05-12",cycles:[0,6,12,18],max:72},
],
stepSchemeByCycleGroup:{
"0,6,12,18":[
{start:0,end:120,step:1}
]
}
},

um_rdps:{
name:"RDAPS_UM",
folder:"RDPS",
archiveStart:"2012-06-01",
archiveEnd:"2019-02-10",
cycles:[0,6,12,18],
forecastRules:[
{until:"2013-09-29",cycles:[0,6,12,18],max:72},
{from:"2013-09-30",cycles:[0,6,12,18],max:87},
],
stepSchemeByCycleGroup:{
"0,6,12,18":[
{start:0,end:87,step:3}
]
}
},

kwrf_rdps:{
name:"RDAPS_WRF",
folder:"KWRF",
archiveStart:"2012-06-01",
archiveEnd:"2015-01-08",
cycles:[0,6,12,18],
forecastRules:[
{cycles:[0,6,12,18],max:72}
],
stepSchemeByCycleGroup:{
"0,6,12,18":[
{start:0,end:72,step:3}
]
}
},

kim_ldps:{
name:"LDAPS_KIM",
folder:"KIML",
archiveStart:"2025-11-14",
cycles:[0,6,12,18],
forecastRules:[
{cycles:[0,6,12,18],max:48}
],
stepSchemeByCycleGroup:{
"0,6,12,18":[
{start:0,end:48,step:1}
]
}
},

um_ldps:{
name:"LDAPS_UM",
folder:"LDPS",
archiveStart:"2012-06-01",
archiveEnd:"2026-03-31",
cycles:[0,6,12,18],
forecastRules:[
{until:"2013-04-28",cycles:[0,6,12,18],max:24},
{from:"2013-04-29",until:"2019-05-27",cycles:[0,6,12,18],max:36},
{from:"2019-05-28",cycles:[0,6,12,18],max:48}
],
stepSchemeByCycleGroup:{
"0,6,12,18":[
{start:0,end:48,step:1}
]
}
},

kim_klfs:{
name:"KLAPS_KIM",
folder:"KLFS",
archiveStart:"2023-02-23",
cycles:[0,1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16,17,18,19,20,21,22,23],
forecastRules:[
{cycles:[0,1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16,17,18,19,20,21,22,23],max:12}
],
stepSchemeByCycleGroup:{
"0,1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16,17,18,19,20,21,22,23":[
{start:0,end:12,step:1}
]
}
},

um_klfs:{
name:"KLAPS_UM",
folder:"KLFS",
archiveStart:"2012-06-01",
archiveEnd:"2026-03-31",
cycles:[0,1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16,17,18,19,20,21,22,23],
forecastRules:[
{cycles:[0,1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16,17,18,19,20,21,22,23],max:12}
],
stepSchemeByCycleGroup:{
"0,1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16,17,18,19,20,21,22,23":[
{start:0,end:12,step:1}
]
}
},

um_vdps:{
name:"VDAPS_UM",
folder:"VDPS",
archiveStart:"2017-06-20",
archiveEnd:"2021-12-29",
cycles:[0,1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16,17,18,19,20,21,22,23],
forecastRules:[
{cycles:[0,1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16,17,18,19,20,21,22,23],max:12}
],
stepSchemeByCycleGroup:{
"0,1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16,17,18,19,20,21,22,23":[
{start:0,end:12,step:1}
]
}
},

kim_epsg:{
name:"EPSG_KIM",
folder:"KIME",
archiveStart:"2021-01-01",
cycles:[0,12],
forecastRules:[
{cycles:[0,12],until:"2025-05-13",max:288},
{from:"2025-05-14",until:"2026-06-11",cycles:[0,12],max:360},
{from:"2026-06-12",cycles:[0,12],max:288},
],
stepSchemeByCycleGroup:{
"0,12":[
{start:0,end:360,step:6},
]
}
},



aifs_ens:{
name:"ECMWF AIFS-ENS (N320 M51)",
timelineName:"AIFS_ENS",
source:"public_charts",
archiveStart:"2026-12-29",
cycles:[0,12],
forecastRules:[{cycles:[0,12],max:360}],
stepSchemeByCycleGroup:{"0,12":[
{start:0,end:360,step:6}
]}
},

ukmo_epsg:{
name:"EPSG_UKUM",
folder:"EPSG",
archiveStart:"2026-07-30",
cycles:[0,12],
cycleAvailability:[
{from:"2026-07-30",until:"2026-07-30",cycles:[12]},
{from:"2026-07-31",cycles:[0,12]}
],
forecastRules:[
{from:"2026-07-30",cycles:[0,12],max:240}
],
stepSchemeByCycleGroup:{
"0,12":[
{start:0,end:240,step:6}
]
}
},

um_epsg:{
name:"EPSG_UM",
folder:"EPSG",
archiveStart:"2012-06-01",
archiveEnd:"2026-04-01",
cycles:[0,12],
forecastRules:[
{from:"2012-06-01",until:"2013-09-30",cycles:[0,12],max:240},
{from:"2013-10-17",cycles:[0,12],max:288},
],
stepSchemeByCycleGroup:{
"0,12":[
{start:0,end:288,step:6},
]
}
},

kim_lens:{
name:"LENS_KIM",
folder:"KIME",
archiveStart:"2024-04-01",
cycles:[0,12],
forecastRules:[
{cycles:[0,12],max:120}
],
stepSchemeByCycleGroup:{
"0,12":[
{start:0,end:120,step:1},
]
}
},

um_lens:{
name:"LENS_UM",
folder:"EPSG",
archiveStart:"2015-10-28",
cycles:[0,12],
forecastRules:[
{cycles:[0,12],max:72}
],
stepSchemeByCycleGroup:{
"0,12":[
{start:0,end:72,step:1},
]
}
},

ecmwf_eps:{
name:"ECMWF_EPS",
folder:"ECMW",
archiveStart:"2013-04-07",
cycles:[0,12],
forecastRules:[
{cycles:[0,12],max:240}
],
stepSchemeByCycleGroup:{
"0,12":[
{start:0,end:240,step:6},
]
}
},


kim_anal:{
name:"ANAL_KIM",
folder:"KIMN",
archiveStart:"2020-09-28",
cycles:[0,6,12,18],
},

um_anal:{
name:"ANAL_UM",
folder:"ANAL",
archiveStart:"1982-01-01",
archiveEnd:"2026-03-31",
cycles:[0,6,12,18],
cycleAvailability:[
{until:"2011-05-22",cycles:[0,12]},
{from:"2011-05-23",cycles:[0,6,12,18]}
],
},

ecmwf_ra:{
name:"ECMWF_RA",
folder:"ANAL",
archiveStart:"1958-01-01",
archiveEnd:"2011-12-31",
cycles:[0,12],
},

kas:{
name:"KAS",
folder:"ANAL",
archiveStart:"2024-05-11",
cycles:[0,1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16,17,18,19,20,21,22,23],
},

kim_klps:{
name:"KLPS_KIM",
folder:"ANAL",
archiveStart:"2023-02-23",
cycles:HALF_HOURLY_MODEL_CYCLES,
},

um_klps:{
name:"KLPS_UM",
folder:"ANAL",
archiveStart:"2010-03-16",
archiveEnd:"2026-03-31",
cycles:HALF_HOURLY_MODEL_CYCLES,
cycleAvailability:[
{until:"2020-07-08",cycles:HOURLY_MODEL_CYCLES},
{from:"2020-07-09",cycles:HALF_HOURLY_MODEL_CYCLES}
],
},

obs_upper:{
name:"OBS_UPPER",
folder:"ANAL",
archiveStart:"1957-04-01",
cycles:[0,6,12,18]
},

sat_gk2a:{
name:"SAT_GK2A",
folder:"SAT",
archiveStart:"2022-06-15",
cycles:[0,1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16,17,18,19,20,21,22,23]
},

usst:{
name:"USST",
folder:"EXTJ",
archiveStart:"2004-02-12",
cycles:[0]
},

edit_chart:{
name:"MANUAL_CHART",
folder:"MAN",
archiveStart:"2004-02-12",
cycles:[0,6,12,18]
},

/* 모델 메타데이터 끝 */



};

function expandSteps(scheme,maxLead){
let out=[];
scheme.forEach(r=>{
let e=Math.min(r.end,maxLead);
for(let h=r.start;h<=e;h+=r.step){
out.push(h);
}
});
return [...new Set(out)];
}

function getCycleScheme(modelId,cycleHour,rule=null){
let groups=MODELS[modelId]?.stepSchemeByCycleGroup || {};

if(rule?.stepSchemeKey && groups[rule.stepSchemeKey]){
return groups[rule.stepSchemeKey];
}

for(let key in groups){
let members=key.split(',').map(Number);
if(members.some(member=>Number.isNaN(member))){
continue;
}
if(members.includes(cycleHour)){
return groups[key];
}
}

return [];

}

function getForecastHours(modelId,runDate,cycleHour){
let m=MODELS[modelId];
if(!m || !Array.isArray(m.forecastRules)){
return [0];
}
for(let rule of m.forecastRules){
if(!rule.cycles.includes(cycleHour)) continue;
// 호출하는 쪽은 실행 날짜를 00 UTC로 넘기므로, 날짜-시각 "from"은 사이클 자체와 비교한다.
let runTime=rule.from?.includes('T') ? new Date(runDate.getTime()+cycleHour*3600000) : runDate;
if(rule.from && runTime<new Date(rule.from)) continue;
if(rule.until && runDate>new Date(rule.until)) continue;
return expandSteps(
getCycleScheme(modelId,cycleHour,rule),
rule.max
);
}
return [0];
}

// KMA 이미지는 UKMO +144 h, ECMWF +240 h에서 끝난다. 그 뒤 리드는 공개 차트 산출물에만 있고,
// 사이클이 48시간 공개 기간 안에 있을 때만 있다.
function getKmaOnlyLeadLimit(modelId,product,runUTC){
if(!['ukmo','ecmwf'].includes(modelId)) return Infinity;
if(typeof CDSPublicCharts!=='undefined' && CDSPublicCharts.supportsProduct(modelId,product) &&
!(runUTC && CDSPublicCharts.publicWindowExpired(modelId,runUTC))) return Infinity;
return modelId==='ukmo' ? 144 : 240;
}

function getAvailableCycles(modelId,date){
let m=MODELS[modelId];
if(!m.cycleAvailability) return m.cycles;
for(let r of m.cycleAvailability){
if(r.from && date<new Date(r.from)) continue;
if(r.until && date>new Date(r.until)) continue;
return r.cycles;
}
return [];
}

function getModelStatus(modelId,date){

let m=MODELS[modelId];

if(m.archiveEnd && date>new Date(m.archiveEnd)){

return {
available:false,
message:
`운영 종료된 모델입니다.\n자료 보유기간: ${m.archiveStart} ~ ${m.archiveEnd}`
};

}

return {
available:true,
message:""
};

}
