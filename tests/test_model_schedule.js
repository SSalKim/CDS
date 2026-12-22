const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');

const root=path.join(__dirname,'..');
const context={console,Date,Map,Set,Promise};
context.window=context;
vm.createContext(context);
vm.runInContext(fs.readFileSync(path.join(root,'model-schedule.js'),'utf8'),context);
const schedule=context.CDSModelSchedule;
const find=(rows,model,cycle,leads)=>rows.find(row=>row.model===model&&row.cycle===cycle&&row.leads===leads);
const clock=value=>String(Math.floor(value/60)%24).padStart(2,'0')+':'+String(value%60).padStart(2,'0');

// Without measured windows the built-in table is used.
let rows=schedule.windows();
assert.equal(clock(find(rows,'ECMWF',0,'252~360').start),'07:00');
assert.equal(find(rows,'ECMWF',0,'252~360').measured,false);
assert.equal(schedule.measuredActive(),false);

// Measured windows from status/schedule.json replace the built-in ones, by source and lead range.
schedule.setMeasured({
  'ecmwf|00|252~360|self':{start:'08:05',end:'08:20',samples:3},
  'ecmwf|00|000~240|kma':{start:'06:00',end:'07:00',samples:4},
  'ukmo|00|156~168|self':{start:'07:25',end:'07:30',samples:2},
  'gfs|12|000~360|self':{start:'15:40',end:'00:10',samples:4},
  'aifs|00|000~360|self':{start:'05:10',end:'05:40',samples:0}   // no samples: ignored
});
rows=schedule.windows();
assert.equal(schedule.measuredActive(),true);
const ecmwf=find(rows,'ECMWF',0,'252~360');
assert.deepEqual([clock(ecmwf.start),clock(ecmwf.end),ecmwf.measured],['08:05','08:20',true]);
assert.deepEqual([clock(find(rows,'ECMWF',0,'000~240').start),clock(find(rows,'ECMWF',0,'000~240').end)],['06:00','07:00']);
assert.equal(clock(find(rows,'UKUM',0,'156~168').start),'07:25');
const gfs=find(rows,'GFS',12,'000~360');
assert.equal(gfs.end-gfs.start,8*60+30);                                // crosses midnight in order
assert.equal(clock(find(rows,'AIFS',0,'000~360').start),'05:35');        // built-in kept
assert.equal(find(rows,'AIFS',0,'000~360').measured,false);
schedule.setMeasured(null);
assert.equal(clock(schedule.windows().find(row=>row.model==='ECMWF'&&row.cycle===0&&row.leads==='252~360').start),'07:00');

// A run shown only after KMA's (UKUM 156-168 h, ECMWF 252-360 h) follows KMA's window ...
schedule.setMeasured({'ukmo|12|000~144|kma':{start:'18:05',end:'19:10',samples:2},
  'ukmo|12|156~168|self':{start:'18:50',end:'18:55',samples:1}});
const after=find(schedule.windows(),'UKUM',12,'156~168');
assert.deepEqual([clock(after.start),clock(after.end)],['19:10','19:15']);
schedule.setMeasured(null);

// ... and waits, not late, while KMA's run is unfinished (12-23 04:12 KST: KMA UKUM 12Z at +120 h).
const MIN=60000;
const now=Date.UTC(2026,11,22,19,12);
const cycle=Date.UTC(2026,11,22,12);
const states=[
  {model:'UKUM',cycle:12,leads:'000~144',source:'kma',cycleMs:cycle,startMs:Date.UTC(2026,11,22,18,5),endMs:Date.UTC(2026,11,22,19,0),
   showStart:Date.UTC(2026,11,22,18,2),showEnd:Date.UTC(2026,11,22,19,0),realStart:true,state:'late',progress:120},
  {model:'UKUM',cycle:12,leads:'156~168',source:'self',after:'ukmo',cycleMs:cycle,startMs:Date.UTC(2026,11,22,19,0),endMs:Date.UTC(2026,11,22,19,5),
   showStart:Date.UTC(2026,11,22,19,0),showEnd:Date.UTC(2026,11,22,19,5),realStart:false,state:'late'},
];
schedule.followKma(states,now);
assert.equal(states[1].state,'wait');
assert.equal(schedule.boardRows(states,{model:null,cycle:null},now)[0].leads,'000~144');   // KMA's row shows
// Once KMA's run is done (19:15), the run is due 5 minutes after it.
states[0].state='done';states[0].showEnd=Date.UTC(2026,11,22,19,15);
states[1].state='late';states[1].showStart=states[1].startMs;states[1].showEnd=states[1].endMs;
schedule.followKma(states,Date.UTC(2026,11,22,19,16));
assert.equal(states[1].state,'live');
assert.equal(states[1].showEnd-states[1].showStart,5*MIN);
assert.equal(states[1].showStart,Date.UTC(2026,11,22,19,15));

// The 24-hour bars: started runs at their real times, the rest estimated.
const ecmwf252=find(schedule.windows(),'ECMWF',12,'252~360');
const run={model:'ECMWF',cycle:12,leads:'252~360',source:'self',startMs:Date.UTC(2026,11,22,19,0),
  showStart:Date.UTC(2026,11,22,19,1),showEnd:Date.UTC(2026,11,22,19,45),realStart:true,state:'live'};
let plan=schedule.barPlan(ecmwf252,now,[run]);
assert.equal(plan.kind,'live');
assert.equal(JSON.stringify(plan.segments.map(item=>[item.kind,(item.to-item.from)/MIN])),JSON.stringify([['real',11],['default',33]]));
assert.match(schedule.planText(plan,'KST'),/실제 04:01 시작 → 04:45 완료 예상/);
run.state='done';run.showEnd=Date.UTC(2026,11,22,19,38);
plan=schedule.barPlan(ecmwf252,now,[run]);
assert.equal(plan.kind,'real');
assert.match(schedule.planText(plan,'KST'),/실제 04:01 시작 → 04:38 완료/);
plan=schedule.barPlan(find(schedule.windows(),'GFS',18,'000~360'),now,[]);
assert.equal(plan.kind,'default');
assert.match(schedule.planText(plan,'KST'),/기본값 예상/);
console.log('model schedule ok');
