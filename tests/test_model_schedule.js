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
const find=(rows,model,cycle,leads,grid)=>rows.find(row=>row.model===model&&row.cycle===cycle&&row.leads===leads&&(!grid||row.grid===grid));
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
// Once KMA's run is done (19:15), the run is due 5 minutes after it.
states[0].state='done';states[0].showEnd=Date.UTC(2026,11,22,19,15);
states[1].state='late';states[1].showStart=states[1].startMs;states[1].showEnd=states[1].endMs;
schedule.followKma(states,Date.UTC(2026,11,22,19,16));
assert.equal(states[1].state,'live');
assert.equal(states[1].showEnd-states[1].showStart,5*MIN);
assert.equal(states[1].showStart,Date.UTC(2026,11,22,19,15));
// With nothing out it waits ten minutes from there, then it is late (12-24, user).
for(const [minute,state] of [[15,'due'],[25,'due'],[26,'late']]){
  Object.assign(states[1],{pending:true,state:'late',showStart:states[1].startMs,showEnd:states[1].endMs});
  schedule.followKma(states,Date.UTC(2026,11,22,19,minute));
  assert.equal(states[1].state,state);
}

// Three columns: the last cycle whose charts have begun is in the middle, the finished one before it on the left (12-24, user).
const hours=at=>Array.from(schedule.columnCycles(at),ms=>(ms-Date.UTC(2026,11,23))/3600000);
assert.deepEqual(hours(Date.UTC(2026,11,23,14,31)),[0,6,12]);     // 12Z has passed, but ICON 12Z is due at 14:45
assert.deepEqual(hours(Date.UTC(2026,11,23,14,46)),[6,12,18]);
assert.deepEqual(hours(Date.UTC(2026,11,23,20,30)),[6,12,18]);
assert.deepEqual(hours(Date.UTC(2026,11,23,20,46)),[12,18,24]);
assert.deepEqual(hours(Date.UTC(2026,11,24,1,0)),[12,18,24]);

// Every run of those cycles once, at its own day: ECMWF 18Z 0.1 degree ends the next day.
const at=Date.UTC(2026,11,23,15,50);
let runs=schedule.occurrences(at);
const fine=runs.filter(item=>item.grid==='0.1°');
assert.equal(fine.map(item=>item.leads).join(),'000~144,000~360,000~144');
assert.equal(fine[2].startMs,Date.UTC(2026,11,24,2,30));
assert.equal(new Set(runs.map(item=>[item.model,item.grid,item.cycleMs,item.leads].join())).size,runs.length);
// The producer's record of ECMWF 0.1 degree has its own name.
schedule.setMeasured({'ecmwf01|06|000~144|self':{start:'15:30',end:'15:35',samples:1}});
assert.equal(clock(find(schedule.windows(),'ECMWF',6,'000~144','0.1°').start),'15:30');
assert.equal(clock(find(schedule.windows(),'ECMWF',6,'000~144','0.25°').start),'12:30');
schedule.setMeasured(null);

// WeatherNext 3 is there only for a browser whose sign-in was confirmed.
const names=()=>Array.from(schedule.visibleRows(),entry=>entry.model);
for(const state of ['off','loading','login','failed']){
  context.CDSPublicCharts={getPrivateState:()=>state};
  assert.equal(names().includes('WN3'),false);
  assert.equal(schedule.occurrences(at).some(item=>item.model==='WN3'),false);
}
context.CDSPublicCharts={getPrivateState:()=>'ready'};
assert.equal(names().includes('WN3'),true);
assert.equal(schedule.occurrences(at).filter(item=>item.model==='WN3').length,1);      // 00/12Z only
delete context.CDSPublicCharts;

// A cell: KMA's leads, then ours; the reached lead of every state.
const dress=(item,extra)=>({...item,showStart:item.startMs,showEnd:item.endMs,state:'next',...extra});
const entry=schedule.SCHEDULE.find(item=>item.grid==='0.25°');
const noon=Date.UTC(2026,11,23,12);
const pair=extra=>schedule.cellRuns(runs.filter(item=>item.grid==='0.25°'&&item.cycleMs===noon).map(item=>dress(item,extra[item.source])),entry,noon);
let parts=pair({kma:{state:'live',progress:120},self:{state:'wait'}});
assert.deepEqual(Array.from(parts,part=>[part.from,part.to,part.fill].join()),['0,240,0.5','240,360,0']);
assert.deepEqual(Array.from(parts,schedule.leadText),['+120/240h','+000/360h']);
// Nothing out yet, waiting or late included, is +000; a run whose progress is unknown is not.
parts=pair({kma:{state:'late',pending:true},self:{state:'next'}});
assert.deepEqual(Array.from(parts,schedule.leadText),['+000/240h','+000/360h']);
parts=pair({kma:{state:'live'},self:{state:'wait'}});
assert.equal(schedule.leadText(parts[0]),'–/240h');
parts=pair({kma:{unchecked:true},self:{unchecked:true}});                               // just opened
assert.equal(schedule.leadText(parts[0]),'–/240h');
parts=pair({kma:{state:'done'},self:{state:'done'}});
assert.deepEqual(Array.from(parts,schedule.leadText),['+240/240h','+360/360h']);
// The clock above the model names: seconds, 24 hours, across midnight.
const late=Date.UTC(2026,11,23,15,2,6);
assert.deepEqual(['KST','UTC'].map(zone=>schedule.clockText(late,zone)),['00:02:06 KST','15:02:06 UTC']);
const cmc=schedule.SCHEDULE.find(item=>item.model==='CMC');
assert.equal(schedule.cellRuns(runs,cmc,Date.UTC(2026,11,23,6)).length,0);              // no run: the cell stays empty

// The time axis: up to now is real, the rest is ahead; a late run is not drawn past now.
const run=dress(find(runs,'ECMWF',12,'252~360'),{showStart:Date.UTC(2026,11,23,19,1),showEnd:Date.UTC(2026,11,23,19,45),realStart:true,state:'live',progress:276});
const spans=(item,moment)=>Array.from(schedule.axisSegments(item,moment),part=>[part.real,(part.to-part.from)/MIN].join());
assert.deepEqual(spans(run,Date.UTC(2026,11,23,19,12)),['true,11','false,33']);
assert.deepEqual(spans({...run,state:'next'},at),['false,44']);
assert.deepEqual(spans({...run,state:'late'},Date.UTC(2026,11,23,20,1)),['true,60']);
assert.deepEqual(spans({...run,state:'late',pending:true},Date.UTC(2026,11,23,20,1)),['false,60']);   // nothing out: never drawn as real

// The line below the timetable.
assert.match(schedule.runText(run,'KST'),/^ECMWF 0\.25° 12Z · \+252~360h · 자체생산 · 실제 04:01 시작 · \+276h까지 나옴 · 04:45 완료 예상 \(KST\)$/);
assert.match(schedule.runText({...run,state:'done',realEnd:true,progress:undefined},'UTC'),/실제 19:01 시작 → 19:45 완료 \(UTC\)$/);
assert.match(schedule.runText(dress(find(runs,'GFS',18,'000~360')),'KST'),/기본값 예상 06:40 → 08:15/);
assert.match(schedule.runText(dress(find(runs,'GFS',18,'000~360'),{state:'due',pending:true}),'KST'),/대기 · 아직 나온 것 없음 · 기본값 예상 06:40 → 08:15/);

// Against a store: what is out, what runs, and WeatherNext 3 with and without the times of its private list.
(async()=>{
  const uploads={gfs:[...Array(29).keys()].map(index=>index*3),icon:[0,180],weathernext:[6,240]};
  context.CDSPublicCharts={getPrivateState:()=>'ready',getSource:()=>'r2',getR2Base:()=>'https://r2/',load:async()=>({ok:true}),
    readyHours:({modelId,runUTC})=>runUTC.getTime()===noon&&uploads[modelId]||[],
    resolveKoreaHires:({runUTC,forecastHour})=>runUTC.getUTCHours()===6&&forecastHour<=144?['https://r2/fine/'+forecastHour]:[],
    resolveUrls:({modelId,forecastHour})=>[(modelId==='weathernext'?'https://private/':'https://r2/')+modelId+'/'+forecastHour]};
  context.fetch=async(url,{method}={})=>method==='HEAD'?{ok:true,headers:{get:()=>new Date(url.endsWith('/0')?Date.UTC(2026,11,23,15,34):Date.UTC(2026,11,23,15,49)).toUTCString()}}:{ok:false};
  Object.assign(context,{setTimeout,clearTimeout,AbortController});
  let last=null;
  const {cycles,states:found}=await schedule.resolveStates(at,(done,total)=>{last=[done,total];});
  assert.equal(last[0],last[1]);
  assert.deepEqual(Array.from(cycles,ms=>new Date(ms).getUTCHours()),[6,12,18]);
  const state=(model,cycle,grid)=>found.find(item=>item.model===model&&item.cycle===cycle&&(!grid||item.grid===grid));
  assert.deepEqual([state('GFS',12).state,state('GFS',12).progress,state('GFS',12).realStart],['live',84,true]);
  assert.deepEqual([state('ICON',12).state,state('ICON',12).realEnd],['done',true]);
  assert.deepEqual([state('ECMWF',6,'0.1°').state,state('ECMWF',6,'0.1°').realStart],['done',true]);
  assert.equal(state('ECMWF',6,'0.25°').state,'late');                                 // due 12:50, nothing there
  assert.equal(state('WN3',12).state,'done');                                           // out hours before its estimate: shown all the same (12-29)
  // AIGFS 12Z has nothing: due from its expected start, late after ten minutes.
  const aigfs=find(schedule.windows(),'AIGFS',12,'000~360').start*MIN+Date.UTC(2026,11,23);
  for(const [minute,expected] of [[-1,'next'],[0,'due'],[10,'due'],[11,'late']]){
    const run=(await schedule.resolveStates(aigfs+minute*MIN)).states.find(item=>item.model==='AIGFS'&&item.cycleMs===noon);
    assert.equal(run.state,expected,'AIGFS '+minute);
  }
  const later=(await schedule.resolveStates(Date.UTC(2026,11,23,20,20))).states.find(item=>item.model==='WN3');
  assert.deepEqual([later.state,later.realEnd],['done',false]);                        // drawn before the list had times
  const times={'2026122312':{first:'2026-12-23T20:07:10+00:00',last:'2026-12-23T20:13:40+00:00'}};
  context.CDSPublicCharts.getPrivateTimes=()=>times;
  const wn3=async()=>(await schedule.resolveStates(Date.UTC(2026,11,23,20,20))).states.find(item=>item.model==='WN3');
  const timed=await wn3();
  assert.match(schedule.runText(timed,'KST'),/^WN3 12Z .* 실제 05:07 시작 → 05:13 완료 \(KST\)$/);
  delete times['2026122312'].last;                                                      // still drawing: only the start is known
  const drawing=await wn3();
  assert.deepEqual([drawing.realStart,drawing.realEnd],[true,false]);

  // Its estimate is the median of the last two days, rounded up to five minutes; older and unfinished runs do not count.
  context.CDSPublicCharts.clockNow=()=>Date.UTC(2026,11,25,3);
  const window=()=>{const row=find(schedule.windows(),'WN3',12,'006~240');return [clock(row.start),clock(row.end),row.measured].join();};
  assert.equal(window(),'20:05,20:15,false');
  Object.assign(times,{'2026122212':{first:'2026-12-22T23:00:00Z',last:'2026-12-22T23:30:00Z'},
    '2026122312':{first:'2026-12-23T20:07:10Z',last:'2026-12-23T20:13:40Z'},'2026122412':{first:'2026-12-24T20:31:00Z',last:'2026-12-24T20:37:00Z'}});
  assert.equal(window(),'20:20,20:25,true');

  // 12-29 03:12 KST: ECMWF 0.1 degree 12Z came on time (18:09Z) after two days of 21:40Z. What is out
  // shows although the start is hours away, and the end follows from the real start.
  delete context.CDSPublicCharts.clockNow;
  schedule.setMeasured(null);
  const early=Date.UTC(2026,11,28,12);
  let fineLeads=[0,3,6];
  context.CDSPublicCharts.resolveKoreaHires=({runUTC,forecastHour})=>runUTC.getTime()===early&&fineLeads.includes(forecastHour)?['https://r2/early/'+forecastHour]:[];
  context.CDSPublicCharts.readyHours=()=>[];
  context.fetch=async(url,{method}={})=>method==='HEAD'?{ok:true,headers:{get:()=>new Date(Date.UTC(2026,11,28,18,9)).toUTCString()}}:
    url.endsWith('schedule.json')?{ok:true,json:async()=>({schema:1,generated_at:'2026-12-28T18:00:00Z',windows:{'ecmwf01|12|000~360|self':{start:'21:40',end:'21:40',samples:1}}})}:{ok:false};
  const fineRun=async()=>(await schedule.resolveStates(Date.UTC(2026,11,28,18,16))).states.find(item=>item.grid==='0.1°'&&item.cycleMs===early);
  let shown=await fineRun();
  assert.deepEqual([shown.state,shown.progress,shown.realStart],['live',6,true]);
  assert.equal(shown.showEnd,Date.UTC(2026,11,28,19,39));                                // 18:09 + the built-in 90 minutes
  fineLeads=[];
  shown=await fineRun();
  assert.deepEqual([shown.state,schedule.leadText({run:shown,reached:null,to:360})],['next','+000/360h']);
  schedule.setMeasured(null);

  // 12-29 (user): the browser asks KMA itself, because some production runs cannot reach it and their record stands still.
  // One question at a time, whether a chart is there (dmdw, HEAD), and the upload time of the first and last lead only (data.kma.go.kr).
  const leadsOut=async(count,known)=>{let asked=0;const found=await schedule.furthestLead([...Array(40).keys()],known,async lead=>{asked++;return lead<=count;});return [found,asked];};
  assert.deepEqual(await leadsOut(5,5),[5,1]);                                           // nothing new: one question
  assert.deepEqual(await leadsOut(6,5),[6,3]);
  for(let count=0;count<40;count++) assert.equal((await leadsOut(count,0))[0],count);
  let at29=Date.UTC(2026,11,28,18,35),record,reach={ecmw:144,ukum:15},down=false,open=0,most=0;
  const asks=[];
  context.CDSPublicCharts={getPrivateState:()=>'off',getSource:()=>'r2',getR2Base:()=>'https://r2/',load:async()=>({ok:true}),clockNow:()=>at29,
    readyHours:()=>[],resolveKoreaHires:()=>[],resolveUrls:()=>[]};
  context.fetch=async(url,{method='GET',headers}={})=>{
    if(url.endsWith('releases.json')) return record?{ok:true,json:async()=>({schema:1,generated_at:new Date(at29).toISOString(),runs:record})}:{ok:false};
    if(!url.includes('kma.go.kr')) return {ok:false};
    asks.push(url);most=Math.max(most,++open);
    await new Promise(resolve=>setTimeout(resolve,0));
    open--;
    if(down) throw new Error('timeout');
    const [,name,lead,run]=url.match(/\/(ecmw|ukum|kim_\w+?)_[^/]*_s(\d{3})_(\d{10})\.(?:gif|png)$/);
    const ok=run==='2026122812'&&Number(lead)<=(reach[name]??-1);
    if(url.startsWith('https://dmdw.kma.go.kr/')) assert.equal(method,'HEAD');
    else assert.deepEqual([method,headers.Range,url.startsWith('https://data.kma.go.kr/CHT/')],['GET','bytes=0-63',true]);
    return {ok,status:ok?200:404,headers:{get:()=>lead==='000'?'Mon, 28 Dec 2026 18:02:06 GMT':'Mon, 28 Dec 2026 19:05:00 GMT'}};
  };
  const finished=leads=>({first:'2026-12-28T15:20:00Z',last:'2026-12-28T17:50:00Z',leads});
  const base={'kim_gdps/2026122812':finished([0,288]),'kim_rdps/2026122812':finished([0,120]),'kim_ldps/2026122812':finished([0,48])};
  for(const stream of ['kim_gdps','kim_rdps','kim_ldps']) base[stream+'/2026122806']=finished([0,stream==='kim_gdps'?84:stream==='kim_rdps'?72:48]);
  // The record of 12-29 03:35 KST: ECMWF stood at +84 h and UKUM had no start.
  record={...base,'ecmwf/2026122812':{first:'2026-12-28T17:51:15Z',latest:84,latest_at:'2026-12-28T18:20:45Z',leads:[0,240]}};
  const kma=async()=>{
    const before=await schedule.resolveStates(at29);
    const count=asks.length,asked=await schedule.checkKma(at29,before.ctx.releases);
    const {states:after}=await schedule.resolveStates(at29,()=>{},before.ctx);
    const pick=(list,model)=>list.find(item=>item.model===model&&item.source==='kma'&&item.cycle===12);
    return {asked,urls:asks.slice(count),before:model=>pick(before.states,model),now:model=>pick(after,model)};
  };
  let look=await kma();
  assert.deepEqual([look.before('ECMWF').progress,look.now('ECMWF').progress],[84,144]);
  assert.equal(look.now('ECMWF').showStart,Date.UTC(2026,11,28,17,51,15));               // the record's own time is kept
  assert.deepEqual([look.before('UKUM').state,look.now('UKUM').state,look.now('UKUM').progress,look.now('UKUM').realStart],['late','live',15,true]);
  assert.equal(look.now('UKUM').showStart,Date.UTC(2026,11,28,18,2,6));
  assert.deepEqual(look.urls.filter(url=>url.includes('data.kma')).length,1);            // the one start the record lacks
  assert.ok(!look.urls.some(url=>url.includes('kim_')),'finished runs are not asked');
  assert.equal(most,1,'one question at a time');
  // Not again within a minute; then one question per run while nothing is new.
  at29+=20000;
  assert.deepEqual([(await kma()).asked,asks.length],[false,look.urls.length]);
  at29+=MIN;
  look=await kma();
  assert.equal(look.urls.length,2);
  // KMA finishes: the end is its upload time.
  at29=Date.UTC(2026,11,28,19,10);reach={ecmw:240,ukum:144};
  look=await kma();
  assert.deepEqual([look.now('UKUM').state,look.now('UKUM').showEnd,look.now('UKUM').realEnd],['done',Date.UTC(2026,11,28,19,5),true]);
  assert.equal(look.now('ECMWF').state,'done');
  at29+=2*MIN;
  assert.equal((await kma()).urls.length,0,'a finished run is not asked again');
  // No record at all and no answer: nothing is concluded, and KMA is left alone for five minutes.
  record=null;down=true;at29=Date.UTC(2026,11,29,3,30);
  look=await kma();
  assert.equal(look.urls.length,1);
  assert.notEqual(schedule.resolveStates&&(await schedule.resolveStates(at29)).states.find(item=>item.model==='KIM_RDAPS'&&item.cycleMs===Date.UTC(2026,11,29)).state,'late');
  at29+=2*MIN;
  assert.equal((await kma()).asked,false);
  at29+=4*MIN;down=false;
  look=await kma();
  assert.ok(look.urls.length>0);

  // AIFS-ENS has a list of its own, right below WN3: start = the pack of its first map, end = when the list says complete.
  const order=Array.from(schedule.SCHEDULE,item=>item.model);
  assert.equal(order[order.indexOf('WN3')+1],'AIFS-ENS');
  assert.equal(names().includes('AIFS-ENS'),true);                                      // no sign-in needed
  let listed=null,maps=[];
  const at30=Date.UTC(2026,11,29);
  context.CDSPublicCharts={getPrivateState:()=>'off',getSource:()=>'r2',getR2Base:()=>'https://r2/',load:async()=>({ok:true}),resolveKoreaHires:()=>[],
    readEnsembleRuns:async()=>listed&&JSON.parse(JSON.stringify(listed)),
    readyHours:({modelId,product,runUTC})=>modelId==='aifs_ens'&&product.category==='stdv'&&product.id==='h500'&&listed?.['2026122900']&&runUTC.getTime()===at30?maps:[],
    resolveUrls:({modelId,runUTC,forecastHour})=>modelId==='aifs_ens'?['https://r2/ens/'+runUTC.toISOString().slice(0,13)+'/'+forecastHour]:[],
    packedImage:url=>({url:url+'.bin'})};
  const heads=[],uploaded={'https://r2/ens/2026-12-29T00/0.bin':'Tue, 29 Dec 2026 07:07:14 GMT','https://r2/ens/2026-12-28T00/0.bin':'Mon, 28 Dec 2026 06:51:00 GMT'};
  context.fetch=async(url,{method}={})=>{if(method==='HEAD') heads.push(url);return uploaded[url]?{ok:true,headers:{get:()=>uploaded[url]}}:{ok:false};};
  const ens=async(hour,minute)=>(await schedule.resolveStates(at30+(hour*60+minute)*MIN)).states.find(item=>item.model==='AIFS-ENS'&&item.cycleMs===at30);
  assert.equal((await ens(8,0)).state,'done');                                          // the list cannot be read: only the estimate, never 'late'
  listed={};
  assert.deepEqual([(await ens(6,49)).state,(await ens(6,55)).state,(await ens(7,1)).state],['next','due','late']);
  const listAt=(complete,at)=>({'2026122900':{complete,updatedAt:at}});
  listed=listAt(false,'2026-12-29T07:10:18+00:00');maps=[0,6,12,120];
  let ensemble=await ens(7,11);
  assert.deepEqual([ensemble.state,ensemble.progress,ensemble.showStart],['live',120,Date.UTC(2026,11,29,7,7,14)]);
  listed=listAt(false,'2026-12-29T07:16:19+00:00');maps=[0,360];                        // every map, not yet the stations
  ensemble=await ens(7,23);
  assert.deepEqual([ensemble.state,ensemble.progress,ensemble.realEnd],['live',360,false]);
  assert.equal((await ens(7,30)).state,'late');                                         // nothing new for ten minutes
  listed=listAt(true,'2026-12-29T07:18:07+00:00');
  assert.match(schedule.runText(await ens(7,30),'KST'),/^AIFS-ENS 00Z · \+000~360h · 자체생산 · 실제 16:07 시작 → 16:18 완료 \(KST\)$/);
  assert.deepEqual([...new Set(heads)].length,heads.length,'an upload time is asked once');
  // Its estimate: the median of its own last two days.
  context.CDSPublicCharts.clockNow=()=>at30+8*60*MIN;
  Object.assign(listed,{'2026122800':{complete:true,updatedAt:'2026-12-28T07:01:00+00:00'}});
  await ens(8,0);
  const own=find(schedule.windows(),'AIFS-ENS',0,'000~360');
  assert.deepEqual([clock(own.start),clock(own.end),own.measured],['07:00','07:10',true]);
  assert.equal(find(schedule.windows(),'AIFS-ENS',12,'000~360').measured,false);
  console.log('model schedule ok');
})().catch(error=>{console.error(error);process.exit(1);});
