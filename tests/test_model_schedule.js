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
assert.equal(clock(find(rows,'ECMWF',0,'252~360').start),'07:40');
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
assert.equal(clock(find(rows,'AIFS',0,'000~360').start),'05:25');        // built-in kept
assert.equal(find(rows,'AIFS',0,'000~360').measured,false);
schedule.setMeasured(null);
assert.equal(clock(schedule.windows().find(row=>row.model==='ECMWF'&&row.cycle===0&&row.leads==='252~360').start),'07:40');
console.log('model schedule ok');
