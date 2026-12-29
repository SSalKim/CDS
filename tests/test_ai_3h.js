// AIFS·AIGFS 일기도가 기준 사이클부터 84 h까지 3시간 간격이 되고, 그 전 사이클은 그대로 6시간 간격이다.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const root=path.join(__dirname,'..');
const read=file=>fs.readFileSync(path.join(root,file),'utf8');
const stamp=read('public-charts.js').match(/const AI_3H_CUTOVER='(\d{10})'/)[1];
const start=read('models.js').match(/const AI_3H_START="([^"]+)"/)[1];
assert.equal(start.replace(/[-T:]/g,'').slice(0,10),stamp,'The two files name one cutover cycle');

function open(cutover,day){
  const now=Date.UTC(2027,0,3);
  const context={console,URL,URLSearchParams,Date:class extends Date{static now(){return now;}},setTimeout,clearTimeout,setInterval,clearInterval,
    location:{hostname:'localhost'},fetch:async()=>({ok:true,json:async()=>({models:{},charts:[]})}),window:null};
  context.window=context;vm.createContext(context);
  vm.runInContext(read('models.js').replace(start,day),context);
  vm.runInContext(read('public-charts.js').replace(`AI_3H_CUTOVER='${stamp}'`,`AI_3H_CUTOVER='${cutover}'`)
    .replace(/^function validHour/m,'window.validHourForTest=(...values)=>validHour(...values);\nfunction validHour'),context);
  return context;
}
const context=open('2027010112','2027-01-01T12:00:00Z');
const hours=(model,date,cycle)=>Array.from(context.getForecastHours(model,new Date(date+'T00:00:00Z'),cycle));
const valid=(model,date,cycle)=>{
  const run=new Date(new Date(date+'T00:00:00Z').getTime()+cycle*3600000),found=[];
  for(let hour=0;hour<=400;hour++) if(context.validHourForTest(model,hour,run)) found.push(hour);
  return found;
};
for(const model of ['aifs','aigfs']){
  assert.deepEqual(hours(model,'2027-01-01',6).slice(0,4),[0,6,12,18],model+' 06Z is still 6-hourly');
  assert.deepEqual(hours(model,'2027-01-01',12),hours('gfs','2027-01-01',12),model+' 12Z has the leads of GFS');
  for(const cycle of [6,12]) assert.deepEqual(valid(model,'2027-01-01',cycle),hours(model,'2027-01-01',cycle),model+' both files agree');
}
// WeatherNext 3은 자기 사이클부터 6~84 h가 3시간 간격이다. 0·3 h는 없다.
const wn3=read('public-charts.js').match(/const WN3_3H_CUTOVER='(\d{10})'/)[1];
assert.equal(read('models.js').match(/const WN3_3H_START="([^"]+)"/)[1].replace(/[-T:]/g,'').slice(0,10),wn3,'The two files name one WN3 cutover');
assert.deepEqual(hours('weathernext','2026-12-29',0).slice(0,3),[6,12,18],'WN3 before its cutover');
assert.deepEqual(hours('weathernext','2026-12-29',12),[6,...hours('gfs','2026-12-29',12).filter(hour=>hour>6 && hour<=240)],'WN3 from its cutover');
const wn3Valid=(day,cycle)=>valid('weathernext',day,cycle).filter(hour=>hour>=6);
for(const [day,cycle] of [['2026-12-29',0],['2026-12-29',12]]) assert.deepEqual(wn3Valid(day,cycle),hours('weathernext',day,cycle),'WN3 both files agree');
const shipped=open(stamp,start);
const first=(day,cycle)=>Array.from(shipped.getForecastHours('aifs',new Date(day+'T00:00:00Z'),cycle)).slice(0,3);
assert.deepEqual([first('2026-12-29',0),first('2026-12-29',6)],[[0,6,12],[0,3,6]],'3-hourly from 2026122906');
console.log('AI 3-hourly leads OK');
